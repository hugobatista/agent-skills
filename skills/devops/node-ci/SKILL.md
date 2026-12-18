---
name: node-ci
description: >-
  Creates GitHub Actions CI workflows for Node.js/Bun projects:
  typecheck (tsc), tests (bun test), draft releases, and npm publish
  with OIDC trusted publishing. Also offers optional default-branch
  protection with the generated checks.
author: hugobatista
---

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Target project is Node.js or Bun | `package.json` exists | Skip this skill |
| GitHub hosting is intended | Ask the user | Skip all workflow creation |
| Optional defaults (`github_owner`, `github_url_base`) | Read `config.toml` from `~/.config/opencode/skills-config/node-ci/` when that directory exists, otherwise the skill directory | Ask the user and write the file |
| `gh` (optional, to create or inspect the repository) | `gh --version` | Write the files manually; the workflows still run on push |

## GitHub Actions workflows

When scaffolding a new Node.js/Bun project, or when adding CI to an existing one:

### Setup

0. Ask the user: *"Will this project be hosted on GitHub?"* If no, skip all CI workflow creation entirely.
1. Read the repo name from `package.json` `name` field (the name with hyphens is the repo name).
2. Read `config.toml` from the skill's config directory (`~/.config/opencode/skills-config/node-ci/` if it exists, otherwise the skill directory). If it exists, extract `github_owner` and `github_url_base` for defaults. If not, ask the user for these values and write them to `config.toml` (one-time setup).
3. Ask the user for the **GitHub owner** (default: `<github_owner from config>`)
4. Ask the user for the **URL base** for badge links:
   - `go.<owner>.com/gh` (default, e.g. `https://<github_url_base from config>`)
   - `github.com/<owner>` (e.g. `https://github.com/<github_owner from config>`)
   - Custom — user provides their own
5. Ask the user: *"Do you want to set up Renovate for automated dependency updates?"*
   If yes, ask the user to invoke the `renovate` skill (it is manual-only).
   The skill asks whether to create only `renovate.json` or also a standalone
   `.github/workflows/renovate.yml`, and which authentication mode to use.
6. Ask the user which CI mode they want:
   - **lint only** → `.github/workflows/lint.yml`
   - **test only** → `.github/workflows/test.yml`
   - **both** → `.github/workflows/ci.yml` with `lint` and `test` jobs
7. Ask the user: *"Should the default branch be protected?"*
   If yes, run **Branch protection → Applying the rule** after the workflows
   are pushed. Ask also when adding CI to an existing unprotected repository.
   If the repository does not exist yet, give the user the command to run after
   the first push.

Substitute `<owner>`, `<repo>`, and `<base>` in all workflow files and badges using the values gathered above.

### Workflow files

- `.github/workflows/lint.yml` — only in **lint only** mode (typecheck via `tsc --noEmit`)
- `.github/workflows/test.yml` — only in **test only** mode (`bun test`)
- `.github/workflows/ci.yml` — only in **both** mode; contains `lint` and `test`
- `.github/workflows/create_draft_release.yml` — only if the user opts in (ask first)
- `.github/workflows/npm.yml` — only if the user opts in (ask first)
- `renovate.json` — only if the user opted in to Renovate

Do not create both `ci.yml` and the standalone `lint.yml`/`test.yml` for the same mode.

### Workflow guardrails

Every generated workflow must keep these guardrails:

- **Every job has `timeout-minutes`.** This stops a hung job from running for the 360-minute default and consuming a private repository's included compute. Use lint 10, test 15, npm 15, release 15.
- **Every generated CI workflow has workflow-level `concurrency`** with `cancel-in-progress: true`, so a new push cancels the superseded run:

  ```yaml
  concurrency:
    group: ${{ github.workflow }}-${{ github.ref }}
    cancel-in-progress: true
  ```

- Do not remove these lines from the templates. Public repositories are free today, but they may become private; the guardrails must already be in place.

### Runner selection

Use `ubuntu-latest` by default. It has 4 vCPU on public repositories and 2 vCPU on private repositories, no 15-minute cap, and supports Docker.

- `lint.yml`, `test.yml`, `ci.yml` — `ubuntu-latest`
- `create_draft_release.yml`, `npm.yml` — `ubuntu-latest`

`ubuntu-slim` is optional only for **private repositories** with short jobs and no Docker. It has 1 vCPU, 5 GB RAM, and a hard 15-minute job limit. On public repositories it is also free, so it saves no money and is slower; keep `ubuntu-latest`.

### Branch protection

Required checks are exact job names:

- **both** mode: `lint`, `test`
- **lint only**: `lint`
- **test only**: `test`

When renaming an existing required check, do not merge the rename while the old name is still required. Either keep a temporary alias job with the old display name that `needs` the new jobs, or use an admin window: remove the old required check, merge the new workflow, then add the new checks. Document which approach was used.

Private repositories on GitHub Free cannot enable branch protection or rulesets. CI still runs, but merges are not blocked. Do not promise required checks there unless the repository is public or the account has GitHub Pro.

#### Applying the rule

Ask before changing repository settings:

> Should the default branch be protected? This requires the CI checks to pass
> before merging, requires signed commits, and blocks force pushes and deletions.
> Direct pushes stay allowed.

Run the helper after the workflows are on the default branch:

```bash
node <skill-dir>/scripts/protect-main.mjs \
  --repo <owner>/<repo> \
  --checks lint,test
```

- `<skill-dir>` is the installed skill directory, for example `~/.agents/skills/node-ci`.
- `--branch` defaults to the repository default branch.
- Use `--checks lint,test` for **both** mode, `--checks lint` for **lint only**, and `--checks test` for **test only**.
- `--dry-run` prints the rule without changing the repository.
- The helper refuses private repositories on GitHub Free, applies the rule, reads it back, and prints the result. It is safe to run again.
- If the repository does not exist yet, print the command and tell the user to run it after the first push.

The rule requires checks from the GitHub Actions app, requires signed commits, and blocks force pushes and deletions. Administrator bypass and direct pushes stay enabled.

The helper defaults are permissive: administrator bypass and direct pushes are allowed. `agent-skills` itself uses the same defaults: its default branch requires `lint`, requires signed commits, and allows administrator bypass. It does not currently require a pull request, so direct pushes are not formally blocked.

### Badges

After creating workflow files, add corresponding badges to the top of `README.md` in a single row. The GitHub Tag badge is always added.

| Badge | Condition | Markdown |
|-------|-----------|----------|
| GitHub Tag | always | `[![GitHub Tag](https://img.shields.io/github/v/tag/<owner>/<repo>?logo=github&label=latest)](<base>/<repo>/releases)` |
| CI | both mode | `[![CI](https://img.shields.io/github/actions/workflow/status/<owner>/<repo>/ci.yml?label=CI)](<base>/<repo>/actions/workflows/ci.yml)` |
| Lint | lint-only mode | `[![Lint](https://img.shields.io/github/actions/workflow/status/<owner>/<repo>/lint.yml?label=Lint)](<base>/<repo>/actions/workflows/lint.yml)` |
| Test | test-only mode | `[![Test](https://img.shields.io/github/actions/workflow/status/<owner>/<repo>/test.yml?label=Test)](<base>/<repo>/actions/workflows/test.yml)` |
| npm | if opted in | `[![npm](https://img.shields.io/npm/v/<repo>.svg)](https://www.npmjs.com/package/<repo>)` |
| Renovate | if opted in | `[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)` |

### Templates

Each template file lives in `assets/`. Read the `.yml.tmpl` with the Read tool, substitute placeholders, then write the result to `.github/workflows/<name>.yml`:

- **`assets/lint.yml.tmpl`** → `lint.yml` (lint-only mode; no substitutions)
- **`assets/test.yml.tmpl`** → `test.yml` (test-only mode; no substitutions)
- **`assets/ci.yml.tmpl`** → `ci.yml` (both mode; no substitutions)
- **`assets/create_draft_release.yml.tmpl`** → `create_draft_release.yml` (only if user opted in)
- **`assets/npm.yml.tmpl`** → `npm.yml` (only if user opted in)

Create the directory before writing:
```
mkdir -p .github/workflows
```

The `create_draft_release` template uploads only regular files from `dist/`; `gh release create` rejects directories, so archive nested outputs or adapt the asset list if the project publishes them. It also reuses an existing release branch and draft on rerun: use `gh release upload --clobber` for missing assets instead of failing on `gh release create`.

Never put `${{ inputs.* }}` or `${{ steps.* }}` inside a `run:` block. Pass the value through `env:` and use a quoted shell variable; validate it with a strict regex before use. The release templates already do this.

### Action pinning policy

All workflow actions (`uses:` lines) are pinned to full commit SHAs with a version comment. The pinned version is the latest stable release available for > 30 days, ensuring a vetting window before automated updates are proposed. Renovate's update policy uses `minimumReleaseAge` (5 days globally, 10 days for devDependencies). To update a pin, find the desired tag's commit SHA via the GitHub API (`/repos/{owner}/{repo}/git/ref/tags/{tag}`) or the action's release page. Consider setting up Renovate (step 5) to automate these updates.

Bun is installed via the official `curl -fsSL https://bun.sh/install | bash` script. No third-party action needed. To pin a specific version, pass it as an argument: `bash -s "bun-v1.2.0"`.

### npm Trusted Publishing

The `assets/npm.yml.tmpl` uses npm OIDC trusted publishing (GA since July 2025) instead of long-lived `NPM_TOKEN` secrets. Setup steps:

1. First publish must use a classic access token (create on npmjs.com → Account → Access Tokens → read and write).
2. After the first publish, go to the package on npmjs.com → Settings → Trusted Publisher.
3. Fill in GitHub owner, repo name, and the workflow filename (`npm.yml`).
4. Delete the classic access token from npm and the secret from GitHub.
5. Remove `always-auth` and `registry-url` from the workflow if present.

The workflow strips `_authToken` from `.npmrc` before publish to prevent `setup-node` from interfering with OIDC. It publishes with `--provenance` for supply chain attestation.

If the user prefers classic tokens over OIDC, they can set `NODE_AUTH_TOKEN` as a repository secret and the workflow falls back to token-based auth.

## README update

After creating workflow files, add the corresponding badges to `README.md` at the top, below the `# <title>` line. Badges go in a single row.
