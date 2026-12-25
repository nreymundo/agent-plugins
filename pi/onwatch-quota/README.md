# @nreymundo/pi-onwatch-quota

Pi coding agent extension that displays OnWatch quota usage in the footer status bar and a
dismissible `/usage` details overlay with gauges and reset countdowns.

It is the Pi equivalent of `@nreymundo/opencode-onwatch-quota` and reuses the same quota
normalization and formatting logic.

## Features

- Footer status bar via `ctx.ui.setStatus`, so the stock Pi footer stays intact. Each account
  window shows its remaining percent (color-coded) or remaining USD, joined with `·`.
- `/usage` opens a floating overlay (`ctx.ui.custom` with `overlay: true`) listing every account
  window with a gauge bar, remaining percent or USD, and reset countdown. Scroll with
  arrow keys, PageUp/PageDown, Home/End when rows overflow; press `r` to refresh and
  `esc` or `q` to close. The overlay adapts to the terminal width and height.
- Polls the quota endpoint immediately at session start and every 60 seconds with an 8 second
  timeout. Polling only runs in UI-capable modes and stops cleanly on session shutdown.

## Install (npm)

Install the latest public release from npm; no registry credentials are required:

```sh
pi install npm:@nreymundo/pi-onwatch-quota@latest
```

## Install (local)

Install the package from this repository into Pi:

```sh
pi install ./pi/onwatch-quota
```

Or copy the directory into Pi's global extensions directory:

```sh
cp -r pi/onwatch-quota ~/.pi/agent/extensions/onwatch-quota
```

Pi discovers the extension through the `pi.extensions` field in `package.json`. Extensions are
loaded with jiti, so the TypeScript sources run without a build step. The
`@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` imports are provided by Pi itself;
they are declared as peer dependencies and are not bundled.

## Configuration

Set the quota endpoint URL (required):

```sh
export ONWATCH_QUOTA_URL="https://example.org/quota"
```

Optionally set a bearer token:

```sh
export ONWATCH_TOKEN="secret-token"
```

The endpoint must return JSON shaped like:

```json
{
  "version": 1,
  "accounts": [
    {
      "id": "openai-main",
      "windows": [
        { "id": "five_hour", "usedPercent": 30, "resetsAt": "2025-06-15T14:00:00Z" },
        { "id": "seven_day", "usedPercent": 20, "remainingUsd": 12.5 }
      ]
    }
  ]
}
```

Without `ONWATCH_QUOTA_URL` the extension loads as a no-op. The token is only sent as an
`Authorization: Bearer` header on requests to the configured URL and is never logged or
displayed.

## Development

From the repository root:

```sh
npm run typecheck
npm run test
npm run ci
```

`quota.ts` is a local copy of `opencode/onwatch-quota/quota.ts` so the package packs standalone;
`quota.test.ts` asserts parity between the two copies and covers the view helpers in `view.ts`.
