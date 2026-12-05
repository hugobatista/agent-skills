---
name: renovate
description: 'Use when creating or modifying Renovate configuration for automated dependency management. Covers renovate.json config and a GitHub Actions workflow template for supply-chain hardened dependency updates.'
author: hugobatista
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
---

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Target repository | `git rev-parse --is-inside-work-tree` | Run inside the repository |
| GitHub repository | `git remote get-url origin` contains `github.com` | This skill only ships a GitHub Actions workflow |
| Optional defaults (`renovate_git_author`, `renovate_timezone`) | Read `config.toml` from `~/.config/opencode/skills-config/renovate/` when that directory exists, otherwise the skill directory | Ask the user and write the file |

## When to use Renovate

Use Renovate for supply-chain hardened dependency management on GitHub — action SHA pinning, Docker digest pinning, minimum release age, and OSV vulnerability alerts.

## Config template

Read `assets/renovate.json.tmpl`, replace `<timezone>` with your IANA timezone (e.g. `"Europe/Lisbon"`), and write it to the project root as `renovate.json`.

Read `config.toml` from the skill's config directory (`~/.config/opencode/skills-config/renovate/` if it exists, otherwise the skill directory). If it exists, extract `renovate_git_author` and `renovate_timezone` for defaults. If not, ask the user for their git author identity and timezone, and write both values to `config.toml` (one-time setup).

Before creating the config, ask the user for the **git author identity** for Renovate commits. Default: `<renovate_git_author from config>`. This email must be verified on the user's GitHub account to avoid "Unverified" commit badges. Replace `<git-author>` with the chosen value (e.g. `"Renovate Bot <bot@example.com>"`).

Key settings:

- `pinDigests: true` — converts `@v4` → `@<sha> # v4` for actions and `image:tag` → `image:tag@sha256:digest` for Docker. Keeps digests pinned and auto-updated.
- `minimumReleaseAge: "5 days"` — prevents brand-new releases from being proposed until a vetting window passes. The template also sets `prCreation: "not-pending"`, `internalChecksFilter: "strict"`, and `internalChecksAsSuccess: true` so no PR is created until the age check is green.
- `osvVulnerabilityAlerts: true` — monitors OSV.dev for known CVEs in direct dependencies.
- `vulnerabilityAlerts` — reads GitHub Dependabot alerts, including transitive dependencies, and raises fix PRs. Requires Dependabot alerts to be enabled and the GitHub App to have `Dependabot alerts: read`. Set `prConcurrentLimit` inside it to cap the number of fix PRs; the default `0` means no limit. Do not put `prPriority` inside `vulnerabilityAlerts` — it is only valid in `packageRules`.
- `dependencyDashboard: { enabled: true }` — creates a visibility issue tracking all pending, blocked, and ignored updates. Renovate 45 migrated this option from a boolean.
- `lockFileMaintenance.enabled: true` with `schedule: ["at any time"]` — refreshes transitive dependencies on every workflow run. Do **not** add a narrow schedule; removing the schedule uses Renovate's default `before 4am on monday`, which can miss the workflow run.
- `packageRules` — major updates get a `major-update` label, security updates get priority and bypass the age gate, and digest/pinDigest updates keep the 5-day gate.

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

## Workflow template

### GitHub (self-hosted)

Read `assets/renovate.yml.github.tmpl` and write it to `.github/workflows/renovate.yml` (no substitutions — pinned defaults for `actions/checkout` and `renovatebot/renovate`). Check for newer versions > 5 days old and update if needed.

The template includes `timeout-minutes: 15` and a workflow-level `concurrency` group with `cancel-in-progress: false`. Keep both: Renovate runs must not overlap, and a stuck run must not consume the default 360-minute job timeout.

Keep `runs-on: ubuntu-latest`: the template runs a Docker container action, and `ubuntu-slim` has no Docker daemon.

The template pins `renovatebot/renovate` to `45.15.1` and `actions/checkout` to `v7.0.1`. Renovate will update its own image and the checkout action once it runs, subject to `minimumReleaseAge`.

The workflow separates env-var setup into dedicated steps so that `act --env VAR=value` overrides pass through for local testing.

Requires `RENOVATE_TOKEN` as a repository secret. Create a **fine-grained PAT** at:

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

`Workflows` is required if Renovate should update files under `.github/workflows/`. Without it, action updates fail.

For organisation-owned repositories, also grant `Members: Read-only` at the organisation level.

A classic PAT with `repo` and `workflow` scopes also works but grants broader access.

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

### Security updates

Strict filtering also suppresses security updates to versions younger than 5 days. Bypass the age gate for security updates by adding this to the security package rule:

```json
"minimumReleaseAge": null
```

Security PRs are then created immediately and remain gated by review.

#### GitHub vulnerability alerts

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

### Keep a package in its own group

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

Run a local dry-run with `act`:

```bash
act workflow_dispatch -W .github/workflows/renovate.yml \
  --env RENOVATE_DRY_RUN=full \
  --env RENOVATE_REPOSITORIES=owner/repo \
  --env LOG_LEVEL=info \
  -s RENOVATE_TOKEN=<token>
```

Replace `owner/repo` with your repository path and `<token>` with a GitHub classic PAT with `repo` and `workflow` scopes.

## README update

After creating the workflow file, add the Renovate badge near the other badges:

```markdown
[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)
```

Then add a short "Dependency updates" section so contributors can run Renovate locally:

```bash
act workflow_dispatch -W .github/workflows/renovate.yml \
  --env RENOVATE_DRY_RUN=full \
  --env RENOVATE_REPOSITORIES=owner/repo \
  --env LOG_LEVEL=info \
  -s RENOVATE_TOKEN=<token>
```

Replace `owner/repo` with your repository path and `<token>` with a PAT that has repository write access, including the `workflow` scope.

## Troubleshooting

- **Dependency Dashboard shows "Awaiting Schedule" forever:** the Renovate schedule does not overlap with the workflow run time. Set `lockFileMaintenance.schedule: ["at any time"]` (or widen the window); removing the schedule reverts to the default `before 4am on monday`.
- **No PR for a recent update:** expected with `internalChecksFilter: "strict"`. The update stays in the Dependency Dashboard until it passes `minimumReleaseAge`.
- **PR creation stalls with `prCreation: "not-pending"`:** add `internalChecksAsSuccess: true` when CI only runs on `pull_request`.
- **Security update is not proposed:** strict filtering is holding it for 5 days. Add `minimumReleaseAge: null` to the security package rule.
- **One package blocks a whole group:** give that package its own `groupName`, after the global grouping rule.
- **No PR for a GHCR digest/version update:** GHCR has no release timestamp. Use `minimumReleaseAge: null` for that package; `minimumReleaseAgeBehaviour: "timestamp-optional"` only silences the block and still logs a warning.
- **Renovate cannot update workflow files:** the PAT is missing `Workflows: Read and write`.
- **Renovate fails to add labels:** create the labels in the repository first.
- **Docker build fails after a uv image bump:** `required-version` is still exact. Use a range or update both files together.
