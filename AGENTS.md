# AGENTS.md

Instructions for AI coding agents working in this repository.

## Setup

Requires Node.js 26.4.0 or later.

```sh
npm ci
git config core.hooksPath .githooks
git config commit.gpgsign true
```

## Project layout

- `opencode/onwatch-quota/` — the `@nreymundo/opencode-onwatch-quota` OpenCode TUI plugin
  - `server.js` — server-side plugin entry (no-op placeholder)
  - `tui.tsx` — TUI plugin entry (sidebar + footer quota display)
  - `quota.ts` — pure functions for quota normalization and formatting
  - `quota.test.ts` — tests for `quota.ts`
- `scripts/check-no-comments.mjs` — enforces the no-code-comments rule
- `.githooks/` — versioned Git hooks (pre-commit, commit-msg, pre-push)
- `.github/workflows/ci.yml` — CI on push to master and pull requests; calls the release workflow on master pushes
- `.github/workflows/release.yml` — reusable release-please + public npm publishing workflow

## Code style

- **No code comments.** None in JS, TS, TSX, YAML, shell, or JSON. The pre-commit hook and CI both enforce this. If code needs explanation, improve naming or structure instead.
- Formatting and linting are handled by Biome. Run `npm run lint:fix` and `npm run format` before committing.
- TypeScript strict mode is enabled. Run `npm run typecheck` to verify.

## Git hooks

Enable with `git config core.hooksPath .githooks`. Three hooks are provided:

- **pre-commit** — checks that commit signing is enabled, runs Biome on a temporary checkout of the index (staged content, not the working tree), and scans staged blobs for code comments.
- **commit-msg** — lints the commit message with the locally installed commitlint (conventional commits).
- **pre-push** — runs `git verify-commit` on every new commit being pushed. For new branches, only commits not already on any remote ref are checked. Unsigned pushes are rejected. SSH signatures only verify when `gpg.ssh.allowedSignersFile` lists your own key (see below).

## Commit messages

Follow conventional commits: `<type>(<scope>): <description>`.

Allowed types: `feat`, `fix`, `docs`, `refactor`, `chore`, `ci`, `test`, `build`, `revert`.
Scope is free-form (release-please uses `master` as the scope for release PRs).

Examples:

- `feat(onwatch-quota): add daily quota window suffix`
- `fix(onwatch-quota): clamp negative remainingUsd to zero`
- `chore(deps): bump biome to 2.4.1`

All commits must be signed. The pre-push hook blocks unsigned commits; GitHub rulesets enforce verified signatures on all branches.

### SSH commit signing

To use SSH signing instead of GPG:

```sh
git config gpg.format ssh
git config user.signingkey ~/.ssh/id_ed25519.pub
git config commit.gpgsign true
git config gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers
```

`gpg.ssh.allowedSignersFile` is required, not optional: the pre-push hook verifies commits with `git verify-commit`, and SSH signature verification fails unless the allowed signers file lists your own key. The file maps principal emails to public keys, one per line:

```
user@example.com ssh-ed25519 AAAA...
```

On GitHub, add the same SSH key as a signing key so commits show as verified.

## Verification

Run the full CI suite locally before pushing:

```sh
npm run ci
```

This runs: typecheck, lint (Biome check includes formatting), no-comments check, tests, and `npm pack` build.

Individual steps:

```sh
npm run typecheck        # tsc --noEmit (root tsconfig.json)
npm run lint             # biome check (linter + formatter)
npm run format           # biome format --write
npm run check:comments   # no-code-comments scan (AST-based)
npm run test             # node --test
npm run build            # npm pack
```

## Release flow

Releases are fully automated via release-please and GitHub Actions.

1. Merge conventional commits to `master`. CI runs on every push.
2. After CI succeeds on `master`, the `release` job in `ci.yml` calls the reusable `release.yml` workflow.
3. The `release-please` job mints a GitHub App installation token with `actions/create-github-app-token` (scoped to this repository, `contents: write` and `pull-requests: write`). It opens or updates one release PR for all changed plugins so the shared manifest and lockfile are updated together. Each plugin keeps its own version and changelog.
4. A maintainer reviews and merges the release PR.
5. The merge triggers CI, which calls `release.yml` again. Release Please creates a GitHub release and tag for each updated plugin (`opencode-onwatch-quota-vX.Y.Z` or `pi-onwatch-quota-vX.Y.Z`) and outputs each release SHA.
6. The `publish` job (permissions: `id-token: write`, `contents: write`) checks out the released commit by SHA, verifies the tag, package version, and manifest all match, packs the tarball, attaches the tarball and its SHA256SUMS to the release, and finally publishes that exact `.tgz` to the public npm registry with provenance using `npm publish --access public --provenance --ignore-scripts`. The npm OIDC trusted publisher must be configured for `nreymundo/agent-plugins` with caller workflow `ci.yml`; the reusable workflow is `.github/workflows/release.yml`, and both the caller and publish job grant `id-token: write`. Registry publication is the final step so a failed asset upload can be retried by re-running the job without republishing the same version.

The manifest at `.release-please-manifest.json` tracks the current version.

Release PRs are created by the GitHub App installation token, which does trigger the `pull_request` workflow, so the full CI suite runs automatically on every release PR. A maintainer reviews the release PR and merges it once CI is green; `master` has no required status checks, so the merge remains a manual approval. A merge to `master` always runs the full CI suite again, and the `publish` job only runs after it passes. If a workflow run fails, re-run failed jobs only.

All GitHub Actions are pinned to full-length commit SHAs. Workflow linting uses the actionlint CLI (pinned via `go run`) rather than a third-party action.

## Installing the plugin

### From public npm

Install the latest public release anonymously; no registry credentials or npm configuration are required:

```sh
opencode plugin add @nreymundo/opencode-onwatch-quota@latest
```

Configure the plugin with the OnWatch quota URL:

```json
{
  "plugins": [
    {
      "package": "@nreymundo/opencode-onwatch-quota@latest",
      "options": { "url": "https://example.org/quota" }
    }
  ]
}
```

Or set the `ONWATCH_QUOTA_URL` environment variable. Optionally set `ONWATCH_TOKEN` for bearer auth.

## Secrets

Never commit secrets, tokens, or private URLs. The plugin reads its configuration from environment variables (`ONWATCH_QUOTA_URL`, `ONWATCH_TOKEN`) or plugin options at runtime. Release automation uses a private GitHub App installed only on this repository, granted Contents and Pull requests read/write permissions, with no webhooks configured. Its client ID lives in the `RELEASE_APP_CLIENT_ID` Actions variable and its private key in the `RELEASE_APP_PRIVATE_KEY` Actions secret; `ci.yml` passes that secret to the reusable release workflow, which mints an installation token via `actions/create-github-app-token` for release-please. `GITHUB_TOKEN` is still used by the publish jobs for GitHub release assets, and npm OIDC trusted publishing handles public npm. Consumers need no registry credentials, and publishing requires no npm token.
