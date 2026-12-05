---
name: renovate
description: 'Use when creating or modifying Renovate configuration for automated dependency management. Covers renovate.json and optional standalone GitHub Actions workflows with GitHub App or PAT authentication.'
author: hugobatista
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
---

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Target repository | `git rev-parse --is-inside-work-tree` | Run inside the repository |
| GitHub repository | `git remote get-url origin` contains `github.com` | This skill targets GitHub repositories only |
| Optional defaults (`renovate_timezone`; `renovate_git_author` for PAT mode) | Read `config.toml` from `~/.config/opencode/skills-config/renovate/` when that directory exists, otherwise the skill directory | Ask the user and write the file |

## When to use Renovate

Use Renovate for supply-chain hardened dependency management on GitHub — action SHA pinning, Docker digest pinning, minimum release age, and OSV vulnerability alerts.

## Choose the run mode

Ask the user:

> Do you want Renovate to run only through an existing central runner (config only), or should this repository include its own GitHub Actions workflow (standalone)?

- **Config only** — create `renovate.json` and labels only. Do not create a workflow, `RENOVATE_TOKEN`, or `gitAuthor`; the central runner owns the bot identity.
- **Standalone** — also create `.github/workflows/renovate.yml`. Ask the authentication mode:
  - **GitHub App (default)** — create a GitHub App, install it on the repository, store `APP_CLIENT_ID` as a variable and `APP_PRIVATE_KEY` as a secret. The workflow mints a token and uses the App bot identity; commits are verified; no `gitAuthor`.
  - **PAT (fallback)** — store `RENOVATE_TOKEN` as a fine-grained PAT; add `gitAuthor` with a verified email because the commits are made on behalf of that identity.

Do not assume a central runner exists. Do not mention any specific orchestrator name.

## Config template

Read `assets/renovate.json.tmpl`, replace `<timezone>` with your IANA timezone (e.g. `"Europe/Lisbon"`), and write it to the project root as `renovate.json`.

Read `config.toml` from the skill's config directory (`~/.config/opencode/skills-config/renovate/` if it exists, otherwise the skill directory). If it exists, use `renovate_timezone` as the default. If not, ask the user for their timezone and write it to `config.toml` (one-time setup).

Do not add `gitAuthor` in the default config. Only the standalone PAT mode needs it; see [Standalone workflow](#standalone-workflow-optional). The GitHub App and central-runner modes use their own bot identity.

Key settings:

- `pinDigests: true` — converts `@v4` → `@<sha> # v4` for actions and `image:tag` → `image:tag@sha256:digest` for Docker. Keeps digests pinned and auto-updated.
- `minimumReleaseAge: "5 days"` — prevents brand-new releases from being proposed until a vetting window passes. The template also sets `prCreation: "not-pending"`, `internalChecksFilter: "strict"`, and `internalChecksAsSuccess: true` so no PR is created until the age check is green.
- `osvVulnerabilityAlerts: true` — monitors OSV.dev for known CVEs in direct dependencies.
- `vulnerabilityAlerts` — reads GitHub Dependabot alerts, including transitive dependencies, and raises fix PRs. Requires Dependabot alerts to be enabled and the GitHub App to have `Dependabot alerts: read`. Set `prConcurrentLimit` inside it to cap the number of fix PRs; the default `0` means no limit. Do not put `prPriority` inside `vulnerabilityAlerts` — it is only valid in `packageRules`.
- `dependencyDashboard: { enabled: true }` — creates a visibility issue tracking all pending, blocked, and ignored updates. Renovate 45 migrated this option from a boolean.
- `lockFileMaintenance.enabled: true` with `schedule: ["at any time"]` — refreshes transitive dependencies on every workflow run. Do **not** add a narrow schedule; removing the schedule uses Renovate's default `before 4am on monday`, which can miss the workflow run.
- `packageRules` — major updates get a `major-update` label, security updates get priority and bypass the age gate, digest updates keep the 5-day gate, and `pin`/`pinDigest` updates are immediate. Auto-merge is opt-in; see [Auto-merge](#auto-merge).

### Labels

The template assumes these labels exist in the repository:

- `dependencies`
- `major-update`
- `security`

Create them before the first Renovate run, or remove the corresponding `labels` entries.

### Platform-specific additions to renovate.json

No special `hostRules` are needed for GitHub.

### Docker compose support

Add the following if the project uses docker-compose:

```json
"docker-compose": {
  "enabled": true,
  "managerFilePatterns": [
    "/(^|/)(?:compose|docker-compose)[^/]*\\.ya?ml(?:[^/]*\\.example)?$/"
  ]
}
```

This captures both `docker-compose.yml` and example files like `docker-compose.yml.example` or `docker-compose.yml.secrets.example`.

The old `fileMatch` key is deprecated; use `managerFilePatterns`.

#### Python runtime

If the repository pins Python in `.python-version` (and optionally a Dockerfile), add both rules:

```json
{
  "description": "Python runtime: atomic runtime + requires-python update; no age gate because the datasources have different timestamps; never automerged",
  "matchDatasources": ["docker"],
  "matchPackageNames": ["python"],
  "matchUpdateTypes": ["major", "minor"],
  "groupName": "Python runtime",
  "minimumReleaseAge": null,
  "automerge": false,
  "labels": ["dependencies", "python-runtime"]
},
{
  "description": "Bump requires-python with the runtime; same atomic group and no age gate; never automerged",
  "matchDatasources": ["python-version"],
  "matchDepTypes": ["requires-python"],
  "rangeStrategy": "bump",
  "groupName": "Python runtime",
  "minimumReleaseAge": null,
  "automerge": false,
  "labels": ["dependencies", "python-runtime"]
}
```

`pyenv` extracts `.python-version` as a `docker` dependency named `python`, so the first rule covers it as well as Dockerfile tags. `pep621` extracts `requires-python` with `pep440` versioning. The default `rangeStrategy: auto` leaves the `>=` lower bound unchanged; `rangeStrategy: "bump"` updates it. Do not combine `matchUpdateTypes` with `rangeStrategy` in the same package rule — Renovate rejects it. Because `matchUpdateTypes` cannot be set on that rule, it also applies to patch releases, so the floor may move to the latest patch.

`minimumReleaseAge: null` is required on both rules. Docker tags and Python releases have independent timestamps; with the age gate active, Renovate can consider the runtime update pending while the `requires-python` update is old enough. `generateBranchConfig()` then removes the pending runtime update from the group, leaving a floor-only PR whose `requires-python` cannot be satisfied by `.python-version`; `uv lock` fails. Disabling the age gate keeps the branch atomic. The group is never automerged, so a human still reviews it after the release has aged. Create the `python-runtime` label before the first run.

Do not set `[tool.ruff] target-version` (Ruff infers from `requires-python`) or `[tool.mypy] python_version` (mypy uses the interpreter selected by `.python-version`).

### Custom managers

Custom regex managers can handle edge cases not covered by built-in managers. See https://docs.renovatebot.com/configuration-options/#custommanagers.

#### Own Docker image

If the project publishes its own image and references it in compose examples with a floating tag, exempt it from digest pinning:

```json
{
  "matchPackageNames": ["ghcr.io/owner/project"],
  "pinDigests": false
}
```

Otherwise Renovate replaces `:latest` in the examples with an immutable digest, which defeats the purpose of the example.

## Standalone workflow (optional)

Only use this section if the user chose **standalone**.

### GitHub App (default)

Read `assets/renovate.yml.github-app.tmpl` and write it to `.github/workflows/renovate.yml` (no substitutions). Check for newer pinned versions (> 5 days old) and update if needed. The template:

- mints a short-lived token with `actions/create-github-app-token`;
- checks out the repository with that token;
- runs Renovate with `RENOVATE_TOKEN` set to the App token and `RENOVATE_PLATFORM_COMMIT=enabled`;
- sets `RENOVATE_AUTODISCOVER=false`, `RENOVATE_REPOSITORIES=${{ github.repository }}`, `RENOVATE_REQUIRE_CONFIG=required`, and `RENOVATE_ONBOARDING=false`.

Create a GitHub App (no webhook), install it on the repository, and set:

- `APP_CLIENT_ID` — repository variable;
- `APP_PRIVATE_KEY` — repository secret (the App private key).

The App needs these repository permissions:

| Permission | Access |
|---|---|
| Checks | Read and write |
| Commit statuses | Read and write |
| Contents | Read and write |
| Dependabot alerts | Read-only |
| Issues | Read and write |
| Metadata | Read-only |
| Pull requests | Read and write |
| Workflows | Read and write |

`Workflows: Read and write` is required to update files under `.github/workflows/`. The App bot identity is used for commits; do not add `gitAuthor`.

The template includes `timeout-minutes: 15` and a workflow-level `concurrency` group with `cancel-in-progress: false`. Keep both: Renovate runs must not overlap, and a stuck run must not consume the default 360-minute job timeout. Keep `runs-on: ubuntu-latest`: the template runs a Docker container action, and `ubuntu-slim` has no Docker daemon.

### PAT (fallback)

Read `assets/renovate.yml.pat.tmpl` and write it to `.github/workflows/renovate.yml`. Store `RENOVATE_TOKEN` as a repository secret with a **fine-grained PAT**:

```
https://github.com/settings/personal-access-tokens/new
```

| Permission | Level |
|---|---|
| Commit statuses | Read and write |
| Contents | Read and write |
| Dependabot alerts | Read-only |
| Issues | Read and write |
| Metadata | Read-only |
| Pull requests | Read and write |
| Workflows | Read and write |

For organisation-owned repositories, also grant `Members: Read-only` at the organisation level. A classic PAT with `repo` and `workflow` scopes also works but grants broader access.

Add `gitAuthor` to `renovate.json` with the user's verified email, for example `"Renovate Bot <bot@example.com>"`. Without a verified email, commits can show as unverified. The PAT mode does not set `RENOVATE_PLATFORM_COMMIT`.

## Docker digests and release timestamps

`minimumReleaseAge` is only enforceable when the registry exposes a release timestamp.

- Docker Hub exposes `tag_last_pushed`, so digest and version updates for `python`, `node`, etc. are aged correctly.
- GHCR, Quay, and ECR do not expose release timestamps. With the default `minimumReleaseAgeBehaviour=timestamp-required`, updates for those images are held indefinitely; `timestamp-optional` only silences the block and still logs a warning.

For images without timestamps, either raise them without an age check:

```json
{
  "matchDatasources": ["docker"],
  "matchPackageNames": ["ghcr.io/your-org/your-image"],
  "matchUpdateTypes": ["digest"],
  "minimumReleaseAge": null
}
```

Or require manual approval through the Dependency Dashboard:

```json
{
  "matchDatasources": ["docker"],
  "matchPackageNames": ["ghcr.io/your-org/your-image"],
  "matchUpdateTypes": ["major", "minor", "patch"],
  "minimumReleaseAge": null,
  "dependencyDashboardApproval": true
}
```

The second form detects the update and creates a PR only after you approve it in the dashboard. `minimumReleaseAge: null` is required for GHCR/Quay/ECR: `timestamp-optional` only stops the block and still produces the "no releaseTimestamp" warning. Use this for build tools where you want a human gate but no brittle date-based schedule.

## Lockfile maintenance scheduling

`lockFileMaintenance.schedule` is evaluated in the Renovate `timezone` when the workflow runs. GitHub Actions scheduled workflows are often delayed by minutes or hours, so a narrow window can never match.

Bad combination:

```yaml
# workflow
schedule:
  - cron: '0 4 * * *'
```

```json
"lockFileMaintenance": {
  "enabled": true,
  "schedule": ["before 4am on monday"]
}
```

The job starts at 04:00 UTC or later, while the Renovate window ends at 04:00. The dashboard shows "Awaiting Schedule" forever.

Prefer:

```json
"lockFileMaintenance": {
  "enabled": true,
  "schedule": ["at any time"]
}
```

`schedule: ["at any time"]` is important: removing the schedule reverts to Renovate's default `before 4am on monday`, which can miss a workflow that runs later. The workflow cadence then controls frequency: daily workflow means daily lockfile check, weekly workflow means weekly. Renovate only opens a PR when the lockfile actually changes. If you need a weekly cadence, change the workflow cron (e.g. `0 4 * * 1`) instead of adding a narrow Renovate schedule.

## Enforcing minimumReleaseAge before PR creation

By default Renovate creates the PR immediately and adds a **pending** `renovate/stability-days` check when a release is younger than `minimumReleaseAge`. If that check is not required by branch protection, the PR can be merged before the vetting window ends.

Do **not** make `renovate/stability-days` a required status check: it only exists on Renovate PRs, so human PRs would be blocked forever.

Use the Renovate-side gate instead:

```json
"prCreation": "not-pending",
"internalChecksFilter": "strict",
"internalChecksAsSuccess": true
```

| Option | Effect |
|---|---|
| `internalChecksFilter: "strict"` | Pending releases are filtered out; no PR is proposed until a non-pending version exists |
| `prCreation: "not-pending"` | The PR is only created once the internal checks are no longer pending |
| `internalChecksAsSuccess: true` | A green internal check counts as success, so PR creation does not stall when bare Renovate branches have no external checks |

`internalChecksAsSuccess` is important when `lint`/`test` only run on `pull_request`: branches pushed by Renovate have no external checks, and `not-pending` would otherwise fall back to `prNotPendingHours` (25 hours) or stall after every rebase.

With this gate, recent updates stay in the Dependency Dashboard without a PR. When the release passes `minimumReleaseAge`, Renovate creates the PR on a later run.

## Auto-merge

The base template does not enable auto-merge. Enable it only after CI checks and branch protection are in place.

| Category | Release age | Auto-merge | Platform automerge |
|---|---|---|---|
| `devDependencies` + `dependency-groups` (including security) | 10 days; security bypasses the age gate | yes | `false` |
| GitHub Actions minor/patch/pin/digest (including security) | 5 days; security bypasses the age gate | yes | `false` |
| Docker digest | 5 days (Docker Hub) / null (GHCR) | yes | `false` |
| `pin` / `pinDigest` | none | yes | `true` |
| `lockFileMaintenance` | none | yes | `true` |
| runtime deps, majors, and security updates outside devDependencies/actions | — | no | — |

Use `automergeStrategy: "merge-commit"`. The allowed values are `auto`, `fast-forward`, `merge-commit`, `rebase`, `rebase-merge`, `squash`; `"merge"` is invalid. Avoid rebase/rebase-merge for Renovate PRs: they rewrite commits and can lose verified signatures.

```json
"platformAutomerge": true,
"automergeStrategy": "merge-commit",
"packageRules": [
  {
    "matchDepTypes": ["devDependencies", "dependency-groups"],
    "matchUpdateTypes": ["minor", "patch"],
    "groupName": "dev dependencies",
    "minimumReleaseAge": "10 days",
    "internalChecksFilter": "flexible",
    "prCreation": "immediate",
    "automerge": true,
    "platformAutomerge": false
  },
  {
    "matchManagers": ["github-actions"],
    "matchUpdateTypes": ["minor", "patch", "pin", "pinDigest", "digest"],
    "groupName": "GitHub Actions",
    "automerge": true,
    "platformAutomerge": false
  },
  {
    "matchDatasources": ["docker"],
    "matchUpdateTypes": ["digest", "pinDigest"],
    "groupName": "Docker images",
    "automerge": true,
    "platformAutomerge": false
  },
  {
    "matchUpdateTypes": ["pin", "pinDigest"],
    "automerge": true,
    "platformAutomerge": true
  }
]
```

Important interactions:

- Place these rules after the global non-major group so the more specific `groupName` overrides it.
- `prNotPendingHours` is disabled when `minimumReleaseAge` is non-zero. You cannot create a PR at 5 days and auto-merge at 30 days with a single `minimumReleaseAge`.
- `automerge` + `minimumReleaseAge` creates the PR early and holds auto-merge until `renovate/stability-days` passes. With `platformAutomerge: false`, Renovate merges on the next run after the age; with a weekly workflow, expect 10–16 days.
- Do **not** make `renovate/stability-days` a required check: it only exists on Renovate PRs and would block human PRs.
- `internalChecksFilter: "flexible"` is needed to create an early PR for a pending version; it can cause flapping. Test it in a pilot.
- Python dependency groups use `depType: "dependency-groups"`, not `devDependencies`.
- In repositories without CI, do not enable full auto-merge. If the user accepts the risk, use `platformAutomerge: false` and do not create a required-check illusion.
- The security rule sets `minimumReleaseAge: null`, labels, priority, and `groupName`, but **not** `automerge`. Security updates therefore inherit the `automerge`/`platformAutomerge` settings from the matching devDependencies, actions, or pins rule. Runtime and major security updates remain manual.
- A grouped branch auto-merges only when every update in the group is auto-merge-eligible (`config.automerge = config.upgrades.every((upgrade) => upgrade.automerge)`). A security group that contains a runtime or major update stays manual.
- To make all security updates manual, add `"automerge": false` to the security rule. To make all of them automatic, add `"automerge": true` (not recommended: it includes runtime and major updates).

For lockfile maintenance, set `prCreation: "immediate"` and `automerge: true` inside the `lockFileMaintenance` object; it inherits `platformAutomerge: true`:

```json
"lockFileMaintenance": {
  "enabled": true,
  "schedule": ["at any time"],
  "prCreation": "immediate",
  "automerge": true
}
```

## Base branches

To process additional branches, set `baseBranchPatterns` in the **default branch** `renovate.json`. Exact names and regexes are supported:

```json
"baseBranchPatterns": ["main", "next"]
```

```json
"baseBranchPatterns": ["main", "/^dev\\/.*/"]
```

Use `/^dev(\\/.*)?$/` to match `dev` and `dev/*`. To limit auto-merge to the main branch, add `matchBaseBranches: ["main"]` to the auto-merge rules. Extra base branches run the same config; they do not read their own `renovate.json` unless `useBaseBranchConfig` is configured. More base branches increase the run time, so watch the workflow timeout.

## Security updates

Strict filtering also suppresses security updates to versions younger than 5 days. Bypass the age gate for security updates with `minimumReleaseAge: null` in the security package rule:

```json
{
  "matchCategories": ["security"],
  "labels": ["dependencies", "security"],
  "prPriority": 10,
  "groupName": "security updates",
  "minimumReleaseAge": null
}
```

Security PRs are created immediately. Auto-merge is **not** set by this rule: `packageRules` are merged, so security updates in `devDependencies`/`dependency-groups` and GitHub Actions inherit the `automerge`/`platformAutomerge` settings from their respective rules. Runtime dependencies and major security updates remain manual.

A grouped security PR only auto-merges if **every** update in the group is auto-merge-eligible; one runtime or major update keeps the whole group manual. Add `"automerge": false` to the security rule if you want all security updates reviewed manually.

### GitHub vulnerability alerts

`vulnerabilityAlerts` is separate from `osvVulnerabilityAlerts`:

- `osvVulnerabilityAlerts` queries OSV.dev for direct dependencies (and `pep621`/uv transitive dependencies).
- `vulnerabilityAlerts` reads GitHub Dependabot alerts and covers transitive dependencies too. It needs Dependabot alerts enabled and `Dependabot alerts: read` on the GitHub App.

Vulnerability PRs ignore `schedule`, `prHourlyLimit`, `prConcurrentLimit` and `commitHourlyLimit` by default. The only cap is `prConcurrentLimit` **inside** `vulnerabilityAlerts`:

```json
"vulnerabilityAlerts": {
  "enabled": true,
  "labels": ["dependencies", "security"],
  "minimumReleaseAge": null,
  "prConcurrentLimit": 5
}
```

Use a lower cap for repositories with many alerts. `minimumReleaseAge: null` is already the default for vulnerability alerts, but keeping it explicit documents the intent. Do **not** set `prPriority` inside `vulnerabilityAlerts`: it is rejected by the schema. Put `prPriority` in a `packageRules` entry instead.

If an alert has no usable fix (for example, an upstream package pins the vulnerable dependency exactly), add the dependency to `ignoreDeps` or disable it with a `packageRules` entry that sets `enabled: false`. Renovate logs `Dependency: <name>, is ignored` and creates no PR for it.

## Keep a package in its own group

If a package requires Dependency Dashboard approval (for example a GHCR image without release timestamps), give it its own `groupName`. Otherwise its approval blocks the whole non-major group:

```json
{
  "matchDatasources": ["docker"],
  "matchPackageNames": ["ghcr.io/your-org/your-image"],
  "matchUpdateTypes": ["major", "minor", "patch"],
  "minimumReleaseAge": null,
  "dependencyDashboardApproval": true,
  "groupName": "your-image"
}
```

Place this rule after the global `minor`/`patch` group rule; the later `groupName` overrides the group for that package.

## uv image and `required-version`

If the project pins `[tool.uv] required-version` to an exact version and the Dockerfile uses `ghcr.io/astral-sh/uv:<same>@sha256:...`, Renovate must not bump the image tag without also updating `pyproject.toml`. A bare version is treated as exact (`0.11.18` means `==0.11.18`), so the build fails with:

```text
error: Required uv version `==0.11.18` does not match the running version `0.13.7`.
```

Options:

1. **Range (recommended when automation is wanted):**
   ```toml
   required-version = ">=0.11.18"
   ```
   The Docker image can move to a newer uv while the old version still satisfies the range. Verify the lockfile is compatible with the new uv before merging (`uv lock --check`, `uv sync --frozen`, `uv export`).
2. **Exact pin + manual bumps:** keep the exact version, disable Renovate version updates for the uv image, and bump the Dockerfile, `required-version`, and `uv.lock` together.
3. **Exact pin + custom manager + post-upgrade task:** automate both files and run `uv lock`, but this requires `postUpgradeTasks` and is more fragile.

When using a range, `setup-uv` resolves it. Choose a resolution strategy:

```yaml
- name: Install uv
  uses: astral-sh/setup-uv@<sha> # vX.Y.Z
  with:
    resolution-strategy: lowest
```

- `lowest` keeps CI on the lower bound (the vetted version).
- `highest` (default) installs the latest uv and acts as a canary.

If CI uses `lowest`, bump the lower bound in the same PR as the Docker image so CI and the image test the same version.

## Validation

Validate the repository config locally:

```bash
npx --yes --package renovate -- renovate-config-validator
```

Run a local dry-run only for the standalone workflow. For the GitHub App template, `act` mints the token from the App credentials:

```bash
act workflow_dispatch -W .github/workflows/renovate.yml \
  --env RENOVATE_DRY_RUN=full \
  --env RENOVATE_REPOSITORIES=owner/repo \
  --env LOG_LEVEL=info \
  -s APP_PRIVATE_KEY="$(cat app.pem)" \
  --var APP_CLIENT_ID=<client-id>
```

For the PAT template:

```bash
act workflow_dispatch -W .github/workflows/renovate.yml \
  --env RENOVATE_DRY_RUN=full \
  --env RENOVATE_REPOSITORIES=owner/repo \
  --env LOG_LEVEL=info \
  -s RENOVATE_TOKEN=<token>
```

Config-only repositories do not have a workflow to run locally.

## README update

For config-only and standalone setups, add the Renovate badge near the other badges:

```markdown
[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)
```

Only for standalone, add a short "Dependency updates" section with the local `act` command for the chosen authentication mode (GitHub App or PAT).

## Troubleshooting

- **Dependency Dashboard shows "Awaiting Schedule" forever:** the Renovate schedule does not overlap with the workflow run time. Set `lockFileMaintenance.schedule: ["at any time"]` (or widen the window); removing the schedule reverts to the default `before 4am on monday`.
- **No PR for a recent update:** expected with `internalChecksFilter: "strict"`. The update stays in the Dependency Dashboard until it passes `minimumReleaseAge`.
- **PR creation stalls with `prCreation: "not-pending"`:** add `internalChecksAsSuccess: true` when CI only runs on `pull_request`.
- **Security update is not proposed:** strict filtering is holding it for 5 days. Add `minimumReleaseAge: null` to the security package rule.
- **One package blocks a whole group:** give that package its own `groupName`, after the global grouping rule.
- **No PR for a GHCR digest/version update:** GHCR has no release timestamp. Use `minimumReleaseAge: null` for that package; `minimumReleaseAgeBehaviour: "timestamp-optional"` only silences the block and still logs a warning.
- **Renovate cannot update workflow files:** the token or App is missing `Workflows: Read and write`.
- **Renovate fails to add labels:** create the labels in the repository first.
- **Docker build fails after a uv image bump:** `required-version` is still exact. Use a range or update both files together.
- **A PR says "Automerge: Disabled by config":** check the update type. Majors, runtime deps, and security updates outside devDependencies/actions are manual by design.
- **GitHub shows no auto-merge request but the PR was merged:** with `platformAutomerge: false`, Renovate merges directly and `autoMergeRequest` stays empty. The PR body and merge commit are the reliable signals.
- **Auto-merge does not happen:** check `automergeStrategy` (`merge-commit`), the per-rule `platformAutomerge`, and whether the release age or CI checks are still pending.
- **Security PRs auto-merge unexpectedly:** the security rule does not set `automerge`; it inherits from the devDependencies/actions rules. Add `"automerge": false` to the security rule to keep them manual.
- **Python devDependencies are not auto-merged:** match both `devDependencies` and `dependency-groups`.
- **Base branch is not processed:** `baseBranchPatterns` must be in the default branch config; regexes must start and end with `/`; use `matchBaseBranches` to scope auto-merge.
- **`automergeStrategy: "merge"` is rejected:** use `merge-commit`.
