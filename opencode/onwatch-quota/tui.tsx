import { createSignal, For, Show } from "solid-js";
import { Plugin } from "@opencode/plugin/tui";

const DEFAULT_INTERVAL_MS = 60_000;
const BAR_WIDTH = 10;

type QuotaWindow = {
  id: string;
  kind?: string;
  label?: string;
  usedPercent?: number;
  remainingUsd?: number;
  resetsAt?: string;
};

type QuotaAccount = {
  id: string;
  label?: string;
  windows?: QuotaWindow[];
};

type QuotaPayload = {
  version?: number;
  accounts?: QuotaAccount[];
};

type QuotaItem = {
  key: string;
  sidebarLabel: string;
  footerLabel: string;
  percent?: number;
  remainingUsd?: number;
  resetsAt?: string;
};

function shortAccountNames(account: QuotaAccount): { sidebar: string; footer: string } {
  const id = (account.id || "").toLowerCase();
  if (id.startsWith("codex")) return { sidebar: "Codex", footer: "Codex" };
  if (id.startsWith("zai")) return { sidebar: "Z.ai", footer: "Z.ai" };
  if (id.startsWith("ollama")) return { sidebar: "Ollama", footer: "Ollama" };
  if (id.startsWith("openrouter")) return { sidebar: "OpenRtr", footer: "OR" };
  if (id.startsWith("openai")) return { sidebar: "OpenAI", footer: "OAI" };
  if (id.startsWith("anthropic") || id.startsWith("claude")) return { sidebar: "Claude", footer: "Claude" };
  const raw = (account.label || account.id || "Quota").split("(")[0].trim();
  return {
    sidebar: raw.slice(0, 8),
    footer: raw.slice(0, 6),
  };
}

function windowSuffix(win: QuotaWindow): string {
  const id = (win.id || "").toLowerCase();
  const kind = (win.kind || "").toLowerCase();
  if (id.includes("five_hour") || id.includes("5h") || id === "tokens") return "5h";
  if (id.includes("seven_day") || kind === "weekly") return "7d";
  if (kind === "monthly") return "mo";
  if (kind === "daily") return "1d";
  return "";
}

function normalizeQuota(payload: QuotaPayload): QuotaItem[] {
  const accounts = Array.isArray(payload?.accounts) ? payload.accounts : [];
  const items: QuotaItem[] = [];

  for (const account of accounts) {
    const windows = Array.isArray(account.windows) ? account.windows : [];
    if (windows.length === 0) continue;

    const id = (account.id || "").toLowerCase();
    const names = shortAccountNames(account);

    let selected: QuotaWindow[];
    if (id.startsWith("zai")) {
      // Focus on the 5-hour token limit for Z.ai, skipping MCP/monthly tool call windows.
      const tok = windows.find((w) => (w.id || "").toLowerCase() === "tokens");
      selected = tok ? [tok] : [windows[0]];
    } else {
      selected = windows;
    }

    for (const win of selected) {
      const remainingUsd = typeof win.remainingUsd === "number" && Number.isFinite(win.remainingUsd)
        ? Math.max(0, win.remainingUsd)
        : undefined;
      const usedPct = typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)
        ? Math.max(0, Math.min(100, win.usedPercent))
        : 0;
      const pct = 100 - usedPct;
      const suffix = selected.length > 1 || id.startsWith("zai") ? windowSuffix(win) : "";
      let sidebarLabel = suffix ? `${names.sidebar} ${suffix}` : names.sidebar;
      let footerLabel = selected.length > 1 && suffix ? `${names.footer}(${suffix})` : names.footer;
      if (id.startsWith("mistral") && win.id === "api_included") {
        sidebarLabel = "Mis API";
        footerLabel = "Mistral API";
      } else if (id.startsWith("mistral") && win.id === "vibe_included") {
        sidebarLabel = "Mis Vibe";
        footerLabel = "Mistral Vibe";
      }

      items.push({
        key: `${account.id}:${win.id}`,
        sidebarLabel,
        footerLabel,
        percent: remainingUsd === undefined ? pct : undefined,
        remainingUsd,
        resetsAt: win.resetsAt,
      });
    }
  }

  return items;
}

function formatReset(resetsAt: string | undefined, nowMs: number): string {
  if (!resetsAt) return "";
  const target = Date.parse(resetsAt);
  if (!Number.isFinite(target)) return "";
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec < 60) return "now";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days >= 7) return `${days}d`;
  if (days >= 1) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  if (hours >= 1) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

function gaugeParts(percent: number): { filled: string; empty: string } {
  const clamped = Math.max(0, Math.min(100, percent));
  const filledCount = clamped > 0 && clamped < 100 / BAR_WIDTH
    ? 1
    : Math.round((clamped / 100) * BAR_WIDTH);
  const n = Math.max(0, Math.min(BAR_WIDTH, filledCount));
  return {
    filled: "█".repeat(n),
    empty: "░".repeat(BAR_WIDTH - n),
  };
}

function percentColor(theme: any, percent: number) {
  if (percent <= 10) return theme.text.feedback.error.base;
  if (percent <= 30) return theme.text.feedback.warning.base;
  return theme.text.feedback.success.base;
}

export default Plugin.define({
  id: "onwatch.quota",
  setup(ctx) {
    const opts = (ctx.options ?? {}) as { url?: string; intervalMs?: number };
    const url = opts.url || process.env.ONWATCH_QUOTA_URL;
    if (!url || !url.trim()) return;

    const intervalMs = typeof opts.intervalMs === "number" && opts.intervalMs >= 10_000
      ? opts.intervalMs
      : DEFAULT_INTERVAL_MS;

    const [items, setItems] = createSignal<QuotaItem[]>([]);
    const [error, setError] = createSignal<string | null>(null);
    const [nowMs, setNowMs] = createSignal<number>(Date.now());

    let inflight: AbortController | null = null;

    async function refresh() {
      inflight?.abort();
      const ctrl = new AbortController();
      inflight = ctrl;
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      try {
        const headers: Record<string, string> = { Accept: "application/json" };
        if (process.env.ONWATCH_TOKEN) {
          headers["Authorization"] = `Bearer ${process.env.ONWATCH_TOKEN}`;
        }
        const res = await fetch(url, { headers, signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as QuotaPayload;
        setItems(normalizeQuota(data));
        setError(null);
        setNowMs(Date.now());
      } catch (err: any) {
        if (ctrl.signal.aborted) return;
        setError(err?.message ? String(err.message) : "unreachable");
      } finally {
        clearTimeout(timeout);
        if (inflight === ctrl) inflight = null;
      }
    }

    void refresh();
    const pollTimer = setInterval(() => void refresh(), intervalMs);

    ctx.ui.slot({
      append: "sidebar.content",
      render() {
        const [view, setView] = ctx.storage.store("view", { initial: { open: true } });

        return (
          <box>
            <box
              flexDirection="row"
              gap={1}
              onMouseDown={() => {
                setView((v) => {
                  v.open = !v.open;
                }).catch(() => {});
              }}
            >
              <text fg={ctx.theme.text.base}>{view.open ? "▼" : "▶"}</text>
              <text fg={ctx.theme.text.base}>
                <b>Quotas</b>
              </text>
              <text
                fg={ctx.theme.text.muted}
                onMouseDown={(ev: any) => {
                  ev?.stopPropagation?.();
                  void refresh();
                }}
              >
                ↻
              </text>
            </box>
            <Show when={view.open}>
              <Show
                when={items().length > 0}
                fallback={
                  <text fg={ctx.theme.text.muted}>
                    {error() ? `offline (${error()})` : "loading..."}
                  </text>
                }
              >
                <For each={items()}>
                  {(item) => {
                    const bar = gaugeParts(item.percent ?? 0);
                    const pctText = `${Math.round(item.percent ?? 0)}%`.padStart(4, " ");
                    const usdText = formatUsd(item.remainingUsd ?? 0).padStart(8, " ");
                    const nameText = item.sidebarLabel.slice(0, 8).padEnd(8, " ");
                    const reset = () => formatReset(item.resetsAt, nowMs());
                    const color = () => percentColor(ctx.theme, item.percent ?? 0);

                    return (
                      <box flexDirection="row" gap={1}>
                        <text fg={ctx.theme.text.base}>{nameText}</text>
                        <Show
                          when={item.remainingUsd !== undefined}
                          fallback={
                            <box flexDirection="row" gap={1}>
                              <box flexDirection="row" gap={0}>
                                <Show when={bar.filled.length > 0}>
                                  <text fg={color()}>{bar.filled}</text>
                                </Show>
                                <Show when={bar.empty.length > 0}>
                                  <text fg={ctx.theme.text.muted}>{bar.empty}</text>
                                </Show>
                              </box>
                              <text fg={color()}>{pctText}</text>
                            </box>
                          }
                        >
                          <text fg={ctx.theme.text.base}>{usdText}</text>
                        </Show>
                        <Show when={reset().length > 0}>
                          <text fg={ctx.theme.text.muted}>{reset()}</text>
                        </Show>
                      </box>
                    );
                  }}
                </For>
              </Show>
            </Show>
          </box>
        );
      },
    });

    function QuotaStrip(props: { paddingBottom?: number }) {
      return (
        <Show when={items().length > 0}>
          <box
            width="100%"
            flexDirection="row"
            justifyContent="center"
            paddingBottom={props.paddingBottom ?? 0}
            flexShrink={0}
          >
            <For each={items()}>
              {(item, idx) => (
                <box flexDirection="row" gap={0} flexShrink={0}>
                  <Show when={idx() > 0}>
                    <text fg={ctx.theme.text.muted}> · </text>
                  </Show>
                  <text fg={ctx.theme.text.muted}>{item.footerLabel} </text>
                  <Show
                    when={item.remainingUsd !== undefined}
                    fallback={
                      <text fg={percentColor(ctx.theme, item.percent ?? 0)}>
                        {Math.round(item.percent ?? 0)}%
                      </text>
                    }
                  >
                    <text fg={ctx.theme.text.base}>{formatUsd(item.remainingUsd ?? 0)}</text>
                  </Show>
                </box>
              )}
            </For>
          </box>
        </Show>
      );
    }

    ctx.ui.slot({
      prepend: "home.footer",
      render: () => <QuotaStrip paddingBottom={0} />,
    });

    return () => {
      clearInterval(pollTimer);
      inflight?.abort();
    };
  },
});
