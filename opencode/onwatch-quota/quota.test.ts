import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatReset,
  formatUsd,
  gaugeParts,
  normalizeQuota,
  shortAccountNames,
  windowSuffix,
} from "./quota.ts";

describe("shortAccountNames", () => {
  it("maps known provider ids to short labels", () => {
    assert.deepEqual(shortAccountNames({ id: "codex-production" }), {
      sidebar: "Codex",
      footer: "Codex",
    });
    assert.deepEqual(shortAccountNames({ id: "zai-main" }), { sidebar: "Z.ai", footer: "Z.ai" });
    assert.deepEqual(shortAccountNames({ id: "ollama-local" }), {
      sidebar: "Ollama",
      footer: "Ollama",
    });
    assert.deepEqual(shortAccountNames({ id: "openrouter-main" }), {
      sidebar: "OpenRtr",
      footer: "OR",
    });
    assert.deepEqual(shortAccountNames({ id: "openai-api" }), { sidebar: "OpenAI", footer: "OAI" });
    assert.deepEqual(shortAccountNames({ id: "anthropic-main" }), {
      sidebar: "Claude",
      footer: "Claude",
    });
    assert.deepEqual(shortAccountNames({ id: "claude-pro" }), {
      sidebar: "Claude",
      footer: "Claude",
    });
  });

  it("truncates unknown labels to sidebar and footer widths", () => {
    const result = shortAccountNames({ id: "custom", label: "MyVeryLongProviderName (prod)" });
    assert.equal(result.sidebar, "MyVeryLo");
    assert.equal(result.footer, "MyVery");
  });

  it("falls back to id when label is absent", () => {
    const result = shortAccountNames({ id: "unknown-provider" });
    assert.equal(result.sidebar, "unknown-");
    assert.equal(result.footer, "unknow");
  });
});

describe("windowSuffix", () => {
  it("returns 5h for five-hour and token windows", () => {
    assert.equal(windowSuffix({ id: "five_hour_tokens" }), "5h");
    assert.equal(windowSuffix({ id: "5h_limit" }), "5h");
    assert.equal(windowSuffix({ id: "tokens" }), "5h");
  });

  it("returns 7d for seven-day and weekly windows", () => {
    assert.equal(windowSuffix({ id: "seven_day_tokens" }), "7d");
    assert.equal(windowSuffix({ id: "other", kind: "weekly" }), "7d");
  });

  it("returns mo for monthly and 1d for daily", () => {
    assert.equal(windowSuffix({ id: "x", kind: "monthly" }), "mo");
    assert.equal(windowSuffix({ id: "x", kind: "daily" }), "1d");
  });

  it("returns empty string for unrecognized windows", () => {
    assert.equal(windowSuffix({ id: "unknown" }), "");
  });
});

describe("normalizeQuota", () => {
  it("returns empty array for empty or missing accounts", () => {
    assert.deepEqual(normalizeQuota({}), []);
    assert.deepEqual(normalizeQuota({ accounts: [] }), []);
    assert.deepEqual(normalizeQuota({ accounts: [{ id: "x", windows: [] }] }), []);
  });

  it("computes percent from usedPercent when remainingUsd is absent", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "openai-main",
          windows: [{ id: "five_hour", usedPercent: 30 }],
        },
      ],
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].percent, 70);
    assert.equal(items[0].remainingUsd, undefined);
    assert.equal(items[0].key, "openai-main:five_hour");
  });

  it("prefers remainingUsd over percent when both are present", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "openai-main",
          windows: [{ id: "five_hour", usedPercent: 30, remainingUsd: 12.5 }],
        },
      ],
    });
    assert.equal(items[0].percent, undefined);
    assert.equal(items[0].remainingUsd, 12.5);
  });

  it("clamps usedPercent to 0-100 and remainingUsd to >= 0", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "x",
          windows: [
            { id: "a", usedPercent: 150 },
            { id: "b", usedPercent: -20 },
            { id: "c", remainingUsd: -5 },
          ],
        },
      ],
    });
    assert.equal(items[0].percent, 0);
    assert.equal(items[1].percent, 100);
    assert.equal(items[2].remainingUsd, 0);
  });

  it("handles non-finite numeric values as absent", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "x",
          windows: [{ id: "a", usedPercent: Number.NaN, remainingUsd: Number.POSITIVE_INFINITY }],
        },
      ],
    });
    assert.equal(items[0].percent, 100);
    assert.equal(items[0].remainingUsd, undefined);
  });

  it("selects only the tokens window for zai accounts", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "zai-main",
          windows: [
            { id: "tokens", usedPercent: 50 },
            { id: "mcp_calls", usedPercent: 10 },
            { id: "monthly", kind: "monthly", usedPercent: 5 },
          ],
        },
      ],
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].key, "zai-main:tokens");
    assert.equal(items[0].sidebarLabel, "Z.ai 5h");
  });

  it("falls back to first window for zai when tokens window is absent", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "zai-main",
          windows: [{ id: "mcp_calls", usedPercent: 10 }],
        },
      ],
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].key, "zai-main:mcp_calls");
  });

  it("appends window suffix when multiple windows exist", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "openai-main",
          windows: [
            { id: "five_hour", usedPercent: 10 },
            { id: "seven_day", usedPercent: 20 },
          ],
        },
      ],
    });
    assert.equal(items.length, 2);
    assert.equal(items[0].sidebarLabel, "OpenAI 5h");
    assert.equal(items[0].footerLabel, "OAI(5h)");
    assert.equal(items[1].sidebarLabel, "OpenAI 7d");
    assert.equal(items[1].footerLabel, "OAI(7d)");
  });

  it("omits suffix for single-window non-zai accounts", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "openai-main",
          windows: [{ id: "five_hour", usedPercent: 10 }],
        },
      ],
    });
    assert.equal(items[0].sidebarLabel, "OpenAI");
    assert.equal(items[0].footerLabel, "OAI");
  });

  it("maps mistral api_included and vibe_included to special labels", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "mistral-main",
          windows: [
            { id: "api_included", usedPercent: 40 },
            { id: "vibe_included", usedPercent: 60 },
          ],
        },
      ],
    });
    assert.equal(items[0].sidebarLabel, "Mis API");
    assert.equal(items[0].footerLabel, "Mistral API");
    assert.equal(items[1].sidebarLabel, "Mis Vibe");
    assert.equal(items[1].footerLabel, "Mistral Vibe");
  });

  it("passes through resetsAt", () => {
    const items = normalizeQuota({
      accounts: [
        {
          id: "x",
          windows: [{ id: "a", usedPercent: 0, resetsAt: "2025-01-01T00:00:00Z" }],
        },
      ],
    });
    assert.equal(items[0].resetsAt, "2025-01-01T00:00:00Z");
  });
});

describe("formatReset", () => {
  const now = Date.parse("2025-06-15T12:00:00Z");

  it("returns empty string for missing or invalid input", () => {
    assert.equal(formatReset(undefined, now), "");
    assert.equal(formatReset("not-a-date", now), "");
  });

  it("returns now for less than 60 seconds", () => {
    assert.equal(formatReset("2025-06-15T12:00:30Z", now), "now");
  });

  it("returns minutes for under an hour", () => {
    assert.equal(formatReset("2025-06-15T12:30:00Z", now), "30m");
    assert.equal(formatReset("2025-06-15T12:01:00Z", now), "1m");
  });

  it("returns hours and minutes for under a day", () => {
    assert.equal(formatReset("2025-06-15T14:30:00Z", now), "2h30m");
    assert.equal(formatReset("2025-06-15T14:00:00Z", now), "2h");
  });

  it("returns days and hours for under a week", () => {
    assert.equal(formatReset("2025-06-17T14:00:00Z", now), "2d2h");
    assert.equal(formatReset("2025-06-17T12:00:00Z", now), "2d");
  });

  it("returns days only for a week or more", () => {
    assert.equal(formatReset("2025-06-25T12:00:00Z", now), "10d");
  });

  it("clamps past dates to now", () => {
    assert.equal(formatReset("2025-06-14T12:00:00Z", now), "now");
  });
});

describe("formatUsd", () => {
  it("formats values with two decimal places and a dollar sign", () => {
    assert.equal(formatUsd(0), "$0.00");
    assert.equal(formatUsd(12.5), "$12.50");
    assert.equal(formatUsd(3.14), "$3.14");
    assert.equal(formatUsd(1000), "$1000.00");
  });
});

describe("gaugeParts", () => {
  it("returns empty bar for 0 percent", () => {
    const { filled, empty } = gaugeParts(0);
    assert.equal(filled, "");
    assert.equal(empty, "░".repeat(10));
  });

  it("returns full bar for 100 percent", () => {
    const { filled, empty } = gaugeParts(100);
    assert.equal(filled, "█".repeat(10));
    assert.equal(empty, "");
  });

  it("returns half bar for 50 percent", () => {
    const { filled, empty } = gaugeParts(50);
    assert.equal(filled, "█".repeat(5));
    assert.equal(empty, "░".repeat(5));
  });

  it("shows at least one filled cell for tiny non-zero percentages", () => {
    const { filled } = gaugeParts(1);
    assert.equal(filled, "█");
  });

  it("clamps out-of-range percentages", () => {
    assert.equal(gaugeParts(-10).filled, "");
    assert.equal(gaugeParts(200).filled, "█".repeat(10));
  });
});
