export type QuotaWindow = {
  id: string;
  kind?: string;
  label?: string;
  usedPercent?: number;
  remainingUsd?: number;
  resetsAt?: string;
};

export type QuotaAccount = {
  id: string;
  label?: string;
  windows?: QuotaWindow[];
};

export type QuotaPayload = {
  version?: number;
  accounts?: QuotaAccount[];
};

export type QuotaItem = {
  key: string;
  sidebarLabel: string;
  footerLabel: string;
  percent?: number;
  remainingUsd?: number;
  resetsAt?: string;
};

const BAR_WIDTH = 10;

export function shortAccountNames(account: QuotaAccount): { sidebar: string; footer: string } {
  const id = (account.id || "").toLowerCase();
  if (id.startsWith("codex")) return { sidebar: "Codex", footer: "Codex" };
  if (id.startsWith("zai")) return { sidebar: "Z.ai", footer: "Z.ai" };
  if (id.startsWith("ollama")) return { sidebar: "Ollama", footer: "Ollama" };
  if (id.startsWith("openrouter")) return { sidebar: "OpenRtr", footer: "OR" };
  if (id.startsWith("openai")) return { sidebar: "OpenAI", footer: "OAI" };
  if (id.startsWith("anthropic") || id.startsWith("claude"))
    return { sidebar: "Claude", footer: "Claude" };
  const raw = (account.label || account.id || "Quota").split("(")[0].trim();
  return {
    sidebar: raw.slice(0, 8),
    footer: raw.slice(0, 6),
  };
}

export function windowSuffix(win: QuotaWindow): string {
  const id = (win.id || "").toLowerCase();
  const kind = (win.kind || "").toLowerCase();
  if (id.includes("five_hour") || id.includes("5h") || id === "tokens") return "5h";
  if (id.includes("seven_day") || kind === "weekly") return "7d";
  if (kind === "monthly") return "mo";
  if (kind === "daily") return "1d";
  return "";
}

export function normalizeQuota(payload: QuotaPayload): QuotaItem[] {
  const accounts = Array.isArray(payload?.accounts) ? payload.accounts : [];
  const items: QuotaItem[] = [];

  for (const account of accounts) {
    const windows = Array.isArray(account.windows) ? account.windows : [];
    if (windows.length === 0) continue;

    const id = (account.id || "").toLowerCase();
    const names = shortAccountNames(account);

    let selected: QuotaWindow[];
    if (id.startsWith("zai")) {
      const tok = windows.find((w) => (w.id || "").toLowerCase() === "tokens");
      selected = tok ? [tok] : [windows[0]];
    } else {
      selected = windows;
    }

    for (const win of selected) {
      const remainingUsd =
        typeof win.remainingUsd === "number" && Number.isFinite(win.remainingUsd)
          ? Math.max(0, win.remainingUsd)
          : undefined;
      const usedPct =
        typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)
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

export function formatReset(resetsAt: string | undefined, nowMs: number): string {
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

export function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function gaugeParts(percent: number): { filled: string; empty: string } {
  const clamped = Math.max(0, Math.min(100, percent));
  const filledCount =
    clamped > 0 && clamped < 100 / BAR_WIDTH ? 1 : Math.round((clamped / 100) * BAR_WIDTH);
  const n = Math.max(0, Math.min(BAR_WIDTH, filledCount));
  return {
    filled: "█".repeat(n),
    empty: "░".repeat(BAR_WIDTH - n),
  };
}
