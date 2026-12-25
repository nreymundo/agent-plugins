import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  Theme,
} from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import * as opencode from "../../opencode/onwatch-quota/quota.ts";
import extension from "./index.ts";
import * as local from "./quota.ts";
import {
  buildDetailRows,
  buildStatusText,
  formatErrorMessage,
  percentColorToken,
  QuotaHttpError,
  statusSegments,
  summaryText,
} from "./view.ts";

const payloads: local.QuotaPayload[] = [
  {},
  { accounts: [] },
  { accounts: [{ id: "x", windows: [] }] },
  { accounts: [{ id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30 }] }] },
  {
    accounts: [
      {
        id: "openai-main",
        windows: [
          { id: "five_hour", usedPercent: 10 },
          { id: "seven_day", usedPercent: 20 },
        ],
      },
    ],
  },
  {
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
  },
  { accounts: [{ id: "zai-main", windows: [{ id: "mcp_calls", usedPercent: 10 }] }] },
  {
    accounts: [
      {
        id: "mistral-main",
        windows: [
          { id: "api_included", usedPercent: 40 },
          { id: "vibe_included", usedPercent: 60 },
        ],
      },
    ],
  },
  {
    accounts: [
      {
        id: "x",
        windows: [
          { id: "a", usedPercent: 150 },
          { id: "b", usedPercent: -20 },
          { id: "c", remainingUsd: -5 },
          { id: "d", usedPercent: Number.NaN, remainingUsd: Number.POSITIVE_INFINITY },
          { id: "e", usedPercent: 30, remainingUsd: 12.5 },
        ],
      },
    ],
  },
  {
    accounts: [
      {
        id: "custom",
        label: "MyVeryLongProviderName (prod)",
        windows: [{ id: "a", usedPercent: 0, resetsAt: "2025-01-01T00:00:00Z" }],
      },
    ],
  },
  {
    version: 1,
    accounts: [{ id: "anthropic-main", windows: [{ id: "w", kind: "weekly", usedPercent: 75 }] }],
  },
  { accounts: [{ id: "openrouter-main", windows: [{ id: "w", kind: "daily", usedPercent: 5 }] }] },
];

const accounts: local.QuotaAccount[] = [
  { id: "codex-production" },
  { id: "zai-main" },
  { id: "ollama-local" },
  { id: "openrouter-main" },
  { id: "openai-api" },
  { id: "anthropic-main" },
  { id: "claude-pro" },
  { id: "custom", label: "MyVeryLongProviderName (prod)" },
  { id: "unknown-provider" },
  { id: "" },
];

const windows: local.QuotaWindow[] = [
  { id: "five_hour_tokens" },
  { id: "5h_limit" },
  { id: "tokens" },
  { id: "seven_day_tokens" },
  { id: "other", kind: "weekly" },
  { id: "x", kind: "monthly" },
  { id: "x", kind: "daily" },
  { id: "unknown" },
  { id: "" },
];

const resetCases: Array<[string | undefined, number]> = [
  [undefined, 0],
  ["not-a-date", 0],
  ["2025-06-15T12:00:30Z", Date.parse("2025-06-15T12:00:00Z")],
  ["2025-06-15T12:30:00Z", Date.parse("2025-06-15T12:00:00Z")],
  ["2025-06-15T14:30:00Z", Date.parse("2025-06-15T12:00:00Z")],
  ["2025-06-17T14:00:00Z", Date.parse("2025-06-15T12:00:00Z")],
  ["2025-06-25T12:00:00Z", Date.parse("2025-06-15T12:00:00Z")],
  ["2025-06-14T12:00:00Z", Date.parse("2025-06-15T12:00:00Z")],
];

const percents = [-10, 0, 1, 5, 10, 11, 29, 30, 31, 50, 99, 100, 200, Number.NaN];

describe("quota.ts parity with opencode/onwatch-quota", () => {
  it("normalizeQuota matches the opencode implementation", () => {
    for (const payload of payloads) {
      assert.deepEqual(local.normalizeQuota(payload), opencode.normalizeQuota(payload));
    }
  });

  it("shortAccountNames matches the opencode implementation", () => {
    for (const account of accounts) {
      assert.deepEqual(local.shortAccountNames(account), opencode.shortAccountNames(account));
    }
  });

  it("windowSuffix matches the opencode implementation", () => {
    for (const win of windows) {
      assert.equal(local.windowSuffix(win), opencode.windowSuffix(win));
    }
  });

  it("formatReset matches the opencode implementation", () => {
    for (const [resetsAt, nowMs] of resetCases) {
      assert.equal(local.formatReset(resetsAt, nowMs), opencode.formatReset(resetsAt, nowMs));
    }
  });

  it("formatUsd matches the opencode implementation", () => {
    for (const value of [0, 12.5, 3.14, 1000, -1]) {
      assert.equal(local.formatUsd(value), opencode.formatUsd(value));
    }
  });

  it("gaugeParts matches the opencode implementation", () => {
    for (const percent of percents) {
      assert.deepEqual(local.gaugeParts(percent), opencode.gaugeParts(percent));
    }
  });
});

describe("percentColorToken", () => {
  it("maps low remaining percent to error, mid to warning, high to success", () => {
    assert.equal(percentColorToken(0), "error");
    assert.equal(percentColorToken(10), "error");
    assert.equal(percentColorToken(11), "warning");
    assert.equal(percentColorToken(30), "warning");
    assert.equal(percentColorToken(31), "success");
    assert.equal(percentColorToken(100), "success");
  });
});

describe("statusSegments", () => {
  it("formats percent items with color tokens", () => {
    const items = local.normalizeQuota({
      accounts: [{ id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30 }] }],
    });
    assert.deepEqual(statusSegments(items), [{ label: "OAI", value: "70%", color: "success" }]);
  });

  it("formats usd items as plain text", () => {
    const items = local.normalizeQuota({
      accounts: [
        { id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30, remainingUsd: 12.5 }] },
      ],
    });
    assert.deepEqual(statusSegments(items), [{ label: "OAI", value: "$12.50", color: "text" }]);
  });

  it("returns an empty array for no items", () => {
    assert.deepEqual(statusSegments([]), []);
  });
});

describe("buildStatusText", () => {
  it("joins segments with a middle dot separator", () => {
    const items = local.normalizeQuota({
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
    assert.equal(buildStatusText(items), "OAI(5h) 90% · OAI(7d) 80%");
  });

  it("returns an empty string for no items", () => {
    assert.equal(buildStatusText([]), "");
  });
});

describe("buildDetailRows", () => {
  const now = Date.parse("2025-06-15T12:00:00Z");

  it("includes gauges, values, and reset text for percent items", () => {
    const items = local.normalizeQuota({
      accounts: [
        {
          id: "openai-main",
          windows: [{ id: "five_hour", usedPercent: 25, resetsAt: "2025-06-15T14:00:00Z" }],
        },
      ],
    });
    const rows = buildDetailRows(items, now);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].label, "OpenAI");
    assert.deepEqual(rows[0].gauge, { filled: "█".repeat(8), empty: "░".repeat(2) });
    assert.equal(rows[0].valueText, "75%");
    assert.equal(rows[0].valueColor, "success");
    assert.equal(rows[0].resetText, "2h");
  });

  it("omits the gauge for usd items", () => {
    const items = local.normalizeQuota({
      accounts: [
        { id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30, remainingUsd: 12.5 }] },
      ],
    });
    const rows = buildDetailRows(items, now);
    assert.equal(rows[0].gauge, null);
    assert.equal(rows[0].valueText, "$12.50");
    assert.equal(rows[0].valueColor, "text");
    assert.equal(rows[0].resetText, "");
  });

  it("returns an empty array for no items", () => {
    assert.deepEqual(buildDetailRows([], now), []);
  });
});

describe("display labels", () => {
  it("strips control characters from footer and detail labels", () => {
    const items: local.QuotaItem[] = [
      {
        key: "x",
        sidebarLabel: "Bad\n\x1b[31m",
        footerLabel: "Bad\r\u0007",
        percent: 50,
      },
    ];
    assert.equal(statusSegments(items)[0].label, "Bad");
    assert.equal(buildDetailRows(items, 0)[0].label, "Bad[31m");
    assert.equal(buildStatusText(items), "Bad 50%");
  });
});

describe("formatErrorMessage", () => {
  it("keeps HTTP statuses from the extension error type", () => {
    assert.equal(formatErrorMessage(new QuotaHttpError(500)), "HTTP 500");
  });

  it("does not echo error messages or strings", () => {
    assert.equal(formatErrorMessage(new Error("https://private.invalid token")), "request failed");
    assert.equal(formatErrorMessage("boom"), "request failed");
  });

  it("uses a fixed message for other values", () => {
    assert.equal(formatErrorMessage(undefined), "request failed");
    assert.equal(formatErrorMessage(null), "request failed");
    assert.equal(formatErrorMessage(42), "request failed");
    assert.equal(formatErrorMessage(new Error("")), "request failed");
  });
});

describe("summaryText", () => {
  it("marks cached items offline when an error exists", () => {
    const items = local.normalizeQuota({
      accounts: [{ id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30 }] }],
    });
    assert.equal(summaryText(items, "HTTP 500"), "OAI 70% · quota offline (HTTP 500)");
  });

  it("reports offline when only an error exists", () => {
    assert.equal(summaryText([], "HTTP 500"), "quota offline (HTTP 500)");
  });

  it("distinguishes loading from a loaded empty result", () => {
    assert.equal(summaryText([], null), "quota: no data yet");
    assert.equal(summaryText([], null, true), "no quotas");
  });
});

type ExtensionHandler = (event: unknown, ctx: ExtensionContext) => Promise<void> | void;
type UsageHandler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;

type Harness = {
  start: () => Promise<void>;
  shutdown: () => Promise<void>;
  usage: () => Promise<void>;
  status: () => string | undefined;
  overlay: () => Component | undefined;
};

function createHarness(): Harness {
  const handlers = new Map<string, ExtensionHandler>();
  const statuses: Array<string | undefined> = [];
  let usageHandler: UsageHandler | undefined;
  let overlay: Component | undefined;
  const theme = { fg: (_color: string, text: string) => text } as unknown as Theme;
  const tui = {
    terminal: { columns: 80, rows: 24 },
    requestRender: () => {},
  } as unknown as TUI;
  const ctx = {
    hasUI: true,
    mode: "tui",
    ui: {
      theme,
      setStatus: (_key: string, text: string | undefined) => {
        statuses.push(text);
      },
      notify: () => {},
      custom: async (
        factory: (
          tui: TUI,
          theme: Theme,
          keybindings: unknown,
          done: () => void,
        ) => Component | Promise<Component>,
      ) => {
        overlay = await factory(tui, theme, {}, () => {});
      },
    },
  } as unknown as ExtensionContext;
  const pi = {
    on: (event: string, handler: ExtensionHandler) => {
      handlers.set(event, handler);
      return () => {};
    },
    registerCommand: (_name: string, options: { handler: UsageHandler }) => {
      usageHandler = options.handler;
    },
  } as unknown as ExtensionAPI;
  extension(pi);
  return {
    start: async () => {
      await handlers.get("session_start")?.({}, ctx);
    },
    shutdown: async () => {
      await handlers.get("session_shutdown")?.({}, ctx);
    },
    usage: async () => {
      await usageHandler?.("", ctx as ExtensionCommandContext);
    },
    status: () => statuses.at(-1),
    overlay: () => overlay,
  };
}

function response(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function withExtension(
  fetchImpl: typeof fetch,
  run: (harness: Harness) => Promise<void>,
): Promise<void> {
  const previousUrl = process.env.ONWATCH_QUOTA_URL;
  const previousToken = process.env.ONWATCH_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.ONWATCH_QUOTA_URL = "https://private.invalid/quota";
  process.env.ONWATCH_TOKEN = "private-token";
  globalThis.fetch = fetchImpl;
  const harness = createHarness();
  try {
    await run(harness);
  } finally {
    await harness.shutdown();
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.ONWATCH_QUOTA_URL;
    else process.env.ONWATCH_QUOTA_URL = previousUrl;
    if (previousToken === undefined) delete process.env.ONWATCH_TOKEN;
    else process.env.ONWATCH_TOKEN = previousToken;
  }
}

describe("extension lifecycle", () => {
  it("keeps cached items visible with a safe HTTP status", async () => {
    const replies = [
      response({
        accounts: [{ id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30 }] }],
      }),
      response({ error: "private-token" }, 503),
    ];
    let call = 0;
    const fetchStub = () => Promise.resolve(replies[call++]);
    await withExtension(fetchStub as unknown as typeof fetch, async (harness) => {
      await harness.start();
      await flush();
      assert.equal(harness.status(), "OAI 70%");
      await harness.start();
      await flush();
      assert.equal(harness.status(), "OAI 70% · offline (HTTP 503)");
      assert.doesNotMatch(harness.status() ?? "", /private\.invalid|private-token/);
    });
  });

  it("does not echo network or malformed response errors", async () => {
    let call = 0;
    const fetchStub = () => {
      call += 1;
      if (call === 1) {
        return Promise.resolve(
          response({
            accounts: [{ id: "openai-main", windows: [{ id: "five_hour", usedPercent: 30 }] }],
          }),
        );
      }
      if (call === 2) {
        return Promise.reject(new TypeError("https://private.invalid/quota private-token"));
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.reject(new SyntaxError("private-token https://private.invalid/quota")),
      } as unknown as Response);
    };
    await withExtension(fetchStub as unknown as typeof fetch, async (harness) => {
      await harness.start();
      await flush();
      await harness.start();
      await flush();
      assert.equal(harness.status(), "OAI 70% · offline (request failed)");
      assert.doesNotMatch(harness.status() ?? "", /private\.invalid|private-token/);
      await harness.start();
      await flush();
      assert.equal(harness.status(), "OAI 70% · offline (request failed)");
      assert.doesNotMatch(harness.status() ?? "", /private\.invalid|private-token/);
    });
  });

  it("reports timeouts instead of ignoring them", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const pending = deferred<Response>();
    const fetchStub = (...args: unknown[]) => {
      const signal = (args[1] as RequestInit).signal;
      if (signal) {
        signal.addEventListener("abort", () => pending.reject(signal.reason), { once: true });
      }
      return pending.promise;
    };
    await withExtension(fetchStub as unknown as typeof fetch, async (harness) => {
      await harness.start();
      t.mock.timers.tick(8_000);
      await flush();
      assert.equal(harness.status(), "quota offline (timeout)");
    });
  });

  it("ignores intentional aborts during shutdown", async () => {
    const pending = deferred<Response>();
    const fetchStub = (...args: unknown[]) => {
      const signal = (args[1] as RequestInit).signal;
      if (signal) {
        signal.addEventListener("abort", () => pending.reject(new Error("private-token")), {
          once: true,
        });
      }
      return pending.promise;
    };
    await withExtension(fetchStub as unknown as typeof fetch, async (harness) => {
      await harness.start();
      await harness.shutdown();
      await flush();
      assert.equal(harness.status(), undefined);
    });
  });

  it("shows no quotas after an empty successful response", async () => {
    const fetchStub = () => Promise.resolve(response({ accounts: [] }));
    await withExtension(fetchStub as unknown as typeof fetch, async (harness) => {
      await harness.start();
      await flush();
      assert.equal(harness.status(), "no quotas");
      await harness.usage();
      await flush();
      const rendered = harness.overlay()?.render(72).join("\n") ?? "";
      assert.match(rendered, /no quotas/);
      assert.doesNotMatch(rendered, /loading/);
    });
  });
});
