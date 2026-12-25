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
- `.github/workflows/release.yml` — reusable release-please + GitHub Packages publishing workflow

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
3. The `release-please` job (permissions: `contents: write`, `pull-requests: write`) opens or updates a release PR bumping the version in `opencode/onwatch-quota/package.json` and the root `package-lock.json`, and updating the changelog.
4. A maintainer reviews and merges the release PR.
5. The merge triggers CI, which calls `release.yml` again. This time release-please creates the GitHub release and tag (`opencode-onwatch-quota-vX.Y.Z`) and outputs the release SHA.
6. The `publish` job (permissions: `packages: write`, `contents: write`) checks out the released commit by SHA, verifies the tag, package version, and manifest all match, packs the tarball, attaches the tarball and its SHA256SUMS to the release, and finally publishes that exact `.tgz` to GitHub Packages (npm registry at `https://npm.pkg.github.com`). Registry publication is the final step so a failed asset upload can be retried by re-running the job without republishing the same version.
7. The `update-latest-branch` job (permissions: `contents: write` only) fast-forwards the public `latest` branch to the release SHA via the GitHub API (`PATCH /git/refs/heads/latest` with `force=false`). It runs only after a successful, non-prerelease publish, so it can be retried independently without republishing. The `latest` branch is seeded once by a maintainer to the already-published v1.0.1 commit; subsequent releases update it automatically. Users install from `github:nreymundo/agent-plugins#latest::path:opencode/onwatch-quota` to always get the latest stable release without registry credentials.

The existing tag `opencode-onwatch-quota-v1.0.0` is preserved as the bootstrap version. The manifest at `.release-please-manifest.json` tracks the current version.

Release PRs are created by `GITHUB_TOKEN`, which does not trigger the `pull_request` workflow, and `master` has no required status checks — verify release PRs manually (run `npm run ci` locally) before merging. A merge to `master` always runs the full CI suite, and the `publish` job only runs after it passes. If a workflow run fails, re-run failed jobs only.

All GitHub Actions are pinned to full-length commit SHAs. Workflow linting uses the actionlint CLI (pinned via `go run`) rather than a third-party action.

## Installing the plugin

### From Git (no registry auth needed)

The `latest` branch always points to the most recent stable release and is updated automatically by the release workflow. Install from it to get auto-updates without registry credentials:

```sh
opencode plugin add "github:nreymundo/agent-plugins#latest::path:opencode/onwatch-quota"
```

Or add to your opencode config:

```json
{
  "plugins": [
    {
      "package": "github:nreymundo/agent-plugins#latest::path:opencode/onwatch-quota",
      "options": { "url": "https://example.org/quota" }
    }
  ]
}
```

### From GitHub Packages npm registry

Requires a GitHub personal access token with `read:packages` scope. Add the following to your `~/.npmrc`:

```ini
@nreymundo:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Then install the plugin:

```sh
opencode plugin add @nreymundo/opencode-onwatch-quota
```

Configure the plugin with the OnWatch quota URL:

```json
{
  "plugins": [
    {
      "package": "@nreymundo/opencode-onwatch-quota",
      "options": { "url": "https://example.org/quota" }
    }
  ]
}
```

Or set the `ONWATCH_QUOTA_URL` environment variable. Optionally set `ONWATCH_TOKEN` for bearer auth.

## Secrets

Never commit secrets, tokens, or private URLs. The plugin reads its configuration from environment variables (`ONWATCH_QUOTA_URL`, `ONWATCH_TOKEN`) or plugin options at runtime. CI uses `GITHUB_TOKEN` (automatically provided by GitHub Actions) for publishing; no additional secrets are required.
