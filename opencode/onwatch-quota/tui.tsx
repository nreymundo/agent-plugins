import { Plugin } from "@opencode/plugin/tui";
import { createSignal, For, Show } from "solid-js";
import {
  formatReset,
  formatUsd,
  gaugeParts,
  normalizeQuota,
  type QuotaItem,
  type QuotaPayload,
} from "./quota.ts";

const DEFAULT_INTERVAL_MS = 60_000;

function percentColor(theme: any, percent: number) {
  if (percent <= 10) return theme.text.feedback.error.base;
  if (percent <= 30) return theme.text.feedback.warning.base;
  return theme.text.feedback.success.base;
}

export default Plugin.define({
  id: "onwatch.quota",
  setup(ctx) {
    const opts = (ctx.options ?? {}) as { url?: string; intervalMs?: number };
    const rawUrl = opts.url || process.env.ONWATCH_QUOTA_URL;
    if (!rawUrl?.trim()) return;
    const url = rawUrl;

    const intervalMs =
      typeof opts.intervalMs === "number" && opts.intervalMs >= 10_000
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
          headers.Authorization = `Bearer ${process.env.ONWATCH_TOKEN}`;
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
