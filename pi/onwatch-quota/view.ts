import { formatReset, formatUsd, gaugeParts, type QuotaItem } from "./quota.ts";

export type QuotaColorToken = "error" | "warning" | "success" | "text" | "muted";

export type QuotaStatusSegment = {
  label: string;
  value: string;
  color: QuotaColorToken;
};

export type QuotaDetailRow = {
  key: string;
  label: string;
  gauge: { filled: string; empty: string } | null;
  valueText: string;
  valueColor: QuotaColorToken;
  resetText: string;
};

export class QuotaHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "QuotaHttpError";
    this.status = status;
  }
}

function displayLabel(label: string): string {
  return label.replace(/\p{Cc}/gu, "");
}

export function percentColorToken(percent: number): QuotaColorToken {
  if (percent <= 10) return "error";
  if (percent <= 30) return "warning";
  return "success";
}

export function statusSegments(items: QuotaItem[]): QuotaStatusSegment[] {
  return items.map((item) => {
    if (item.remainingUsd !== undefined) {
      return {
        label: displayLabel(item.footerLabel),
        value: formatUsd(item.remainingUsd),
        color: "text",
      };
    }
    const percent = item.percent ?? 0;
    return {
      label: displayLabel(item.footerLabel),
      value: `${Math.round(percent)}%`,
      color: percentColorToken(percent),
    };
  });
}

export function buildStatusText(items: QuotaItem[]): string {
  return statusSegments(items)
    .map((segment) => `${segment.label} ${segment.value}`)
    .join(" · ");
}

export function buildDetailRows(items: QuotaItem[], nowMs: number): QuotaDetailRow[] {
  return items.map((item) => {
    const percent = item.percent ?? 0;
    const hasUsd = item.remainingUsd !== undefined;
    return {
      key: item.key,
      label: displayLabel(item.sidebarLabel),
      gauge: hasUsd ? null : gaugeParts(percent),
      valueText: hasUsd ? formatUsd(item.remainingUsd ?? 0) : `${Math.round(percent)}%`,
      valueColor: hasUsd ? "text" : percentColorToken(percent),
      resetText: formatReset(item.resetsAt, nowMs),
    };
  });
}

export function formatErrorMessage(err: unknown): string {
  if (err instanceof QuotaHttpError) return `HTTP ${err.status}`;
  return "request failed";
}

export function summaryText(items: QuotaItem[], error: string | null, loaded = false): string {
  const status = buildStatusText(items);
  if (error) return status ? `${status} · quota offline (${error})` : `quota offline (${error})`;
  if (status) return status;
  return loaded ? "no quotas" : "quota: no data yet";
}
