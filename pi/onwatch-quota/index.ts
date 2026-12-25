import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, Focusable, TUI } from "@earendil-works/pi-tui";
import { matchesKey, truncateToWidth } from "@earendil-works/pi-tui";
import { normalizeQuota, type QuotaItem, type QuotaPayload } from "./quota.ts";
import {
  buildDetailRows,
  formatErrorMessage,
  type QuotaDetailRow,
  QuotaHttpError,
  statusSegments,
  summaryText,
} from "./view.ts";

const POLL_INTERVAL_MS = 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const STATUS_KEY = "onwatch-quota";
const MAX_OVERLAY_WIDTH = 72;
const MIN_OVERLAY_WIDTH = 24;
const GAUGE_WIDTH = 10;
const CHROME_ROWS = 6;

type QuotaState = {
  items: QuotaItem[];
  error: string | null;
  nowMs: number;
  loaded: boolean;
};

class QuotaOverlay implements Component, Focusable {
  focused = false;
  private scrollOffset = 0;
  private lastMaxVisible = 1;
  private readonly tui: TUI;
  private readonly theme: Theme;
  private readonly state: QuotaState;
  private readonly done: () => void;
  private readonly refresh: () => void;
  private readonly closed: (overlay: QuotaOverlay) => void;

  constructor(
    tui: TUI,
    theme: Theme,
    state: QuotaState,
    done: () => void,
    refresh: () => void,
    closed: (overlay: QuotaOverlay) => void,
  ) {
    this.tui = tui;
    this.theme = theme;
    this.state = state;
    this.done = done;
    this.refresh = refresh;
    this.closed = closed;
  }

  get width(): number {
    return Math.max(MIN_OVERLAY_WIDTH, Math.min(MAX_OVERLAY_WIDTH, this.tui.terminal.columns - 4));
  }

  close(): void {
    this.closed(this);
    this.done();
  }

  update(): void {
    this.tui.requestRender();
  }

  handleInput(data: string): void {
    if (matchesKey(data, "escape") || data === "q") {
      this.close();
      return;
    }
    if (data === "r") {
      this.refresh();
      return;
    }
    const rowCount = this.state.items.length;
    if (matchesKey(data, "up")) {
      this.scrollOffset -= 1;
    } else if (matchesKey(data, "down")) {
      this.scrollOffset += 1;
    } else if (matchesKey(data, "pageUp")) {
      this.scrollOffset -= this.lastMaxVisible;
    } else if (matchesKey(data, "pageDown")) {
      this.scrollOffset += this.lastMaxVisible;
    } else if (matchesKey(data, "home")) {
      this.scrollOffset = 0;
    } else if (matchesKey(data, "end")) {
      this.scrollOffset = rowCount;
    } else {
      return;
    }
    this.clampScroll(rowCount);
    this.tui.requestRender();
  }

  render(width: number): string[] {
    const theme = this.theme;
    const innerWidth = Math.max(1, width - 2);
    const rows = buildDetailRows(this.state.items, this.state.nowMs);
    const maxVisible = Math.max(1, Math.min(rows.length, this.tui.terminal.rows - 2 - CHROME_ROWS));
    this.lastMaxVisible = maxVisible;
    this.clampScroll(rows.length);
    const visible = rows.slice(this.scrollOffset, this.scrollOffset + maxVisible);
    const labelWidth = Math.min(16, Math.max(8, ...rows.map((row) => row.label.length)));

    const border = (left: string, right: string) =>
      theme.fg("border", `${left}${"─".repeat(innerWidth)}${right}`);
    const content = (text: string) =>
      `${theme.fg("border", "│")}${truncateToWidth(text, innerWidth, "", true)}${theme.fg("border", "│")}`;
    const rowLine = (row: QuotaDetailRow) => {
      const label = row.label.slice(0, labelWidth).padEnd(labelWidth, " ");
      const gauge = row.gauge
        ? `${theme.fg(row.valueColor, row.gauge.filled)}${theme.fg("muted", row.gauge.empty)}`
        : " ".repeat(GAUGE_WIDTH);
      const value = theme.fg(row.valueColor, row.valueText.padStart(8, " "));
      const reset = row.resetText ? ` ${theme.fg("muted", row.resetText)}` : "";
      return ` ${label} ${gauge} ${value}${reset}`;
    };

    const title = this.state.error
      ? `OnWatch Quotas (offline: ${this.state.error})`
      : "OnWatch Quotas";
    const position =
      rows.length > maxVisible
        ? ` ${this.scrollOffset + 1}-${Math.min(rows.length, this.scrollOffset + maxVisible)}/${rows.length}`
        : "";
    const hint = `↑↓ scroll · r refresh · esc close${position}`;
    const empty =
      this.state.error !== null
        ? `offline (${this.state.error})`
        : this.state.loaded
          ? "no quotas"
          : "loading...";

    const lines = [border("╭", "╮"), content(` ${theme.fg("accent", title)}`), content("")];
    if (visible.length > 0) {
      for (const row of visible) lines.push(content(rowLine(row)));
    } else {
      lines.push(content(` ${theme.fg("muted", empty)}`));
    }
    lines.push(content(""));
    lines.push(content(` ${theme.fg("dim", hint)}`));
    lines.push(border("╰", "╯"));
    return lines;
  }

  invalidate(): void {}

  dispose(): void {}

  private clampScroll(rowCount: number): void {
    const maxOffset = Math.max(0, rowCount - this.lastMaxVisible);
    this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset));
  }
}

export default function (pi: ExtensionAPI) {
  const rawUrl = process.env.ONWATCH_QUOTA_URL?.trim();
  if (!rawUrl) return;
  const url: string = rawUrl;

  const state: QuotaState = { items: [], error: null, nowMs: Date.now(), loaded: false };
  const overlays = new Set<QuotaOverlay>();
  let inflight: AbortController | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let statusCtx: ExtensionContext | null = null;

  function statusLine(theme: Theme): string | undefined {
    const items = statusSegments(state.items)
      .map(
        (segment) =>
          `${theme.fg("muted", `${segment.label} `)}${theme.fg(segment.color, segment.value)}`,
      )
      .join(theme.fg("muted", " · "));
    if (state.error) {
      const offline = theme.fg("warning", `offline (${state.error})`);
      return items
        ? `${items}${theme.fg("muted", " · ")}${offline}`
        : theme.fg("warning", `quota ${offline}`);
    }
    if (items) return items;
    return state.loaded ? theme.fg("muted", "no quotas") : undefined;
  }

  function applyState(): void {
    if (statusCtx) {
      statusCtx.ui.setStatus(STATUS_KEY, statusLine(statusCtx.ui.theme));
    }
    for (const overlay of overlays) overlay.update();
  }

  async function refresh(): Promise<void> {
    inflight?.abort();
    const ctrl = new AbortController();
    inflight = ctrl;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, FETCH_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      const token = process.env.ONWATCH_TOKEN;
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (!res.ok) throw new QuotaHttpError(res.status);
      const data = (await res.json()) as QuotaPayload;
      state.items = normalizeQuota(data);
      state.error = null;
      state.nowMs = Date.now();
      state.loaded = true;
    } catch (err) {
      if (ctrl.signal.aborted && !timedOut) return;
      state.error = timedOut ? "timeout" : formatErrorMessage(err);
    } finally {
      clearTimeout(timeout);
      if (inflight === ctrl) inflight = null;
    }
    applyState();
  }

  function stopPolling(): void {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    inflight?.abort();
    inflight = null;
  }

  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    stopPolling();
    statusCtx = ctx;
    applyState();
    void refresh();
    pollTimer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    stopPolling();
    if (ctx.hasUI) ctx.ui.setStatus(STATUS_KEY, undefined);
    statusCtx = null;
    for (const overlay of overlays) overlay.close();
    overlays.clear();
  });

  pi.registerCommand("usage", {
    description: "Show OnWatch quota details",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) return;
      if (ctx.mode !== "tui") {
        ctx.ui.notify(summaryText(state.items, state.error, state.loaded), "info");
        return;
      }
      void refresh();
      await ctx.ui.custom<void>(
        (tui, theme, _keybindings, done) => {
          const overlay = new QuotaOverlay(
            tui,
            theme,
            state,
            done,
            () => void refresh(),
            (closed) => overlays.delete(closed),
          );
          overlays.add(overlay);
          return overlay;
        },
        { overlay: true },
      );
    },
  });
}
