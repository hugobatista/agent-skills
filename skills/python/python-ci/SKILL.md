---
name: python-ci
description: >-
  ALWAYS load alongside the python-project skill for any new or existing Python project.
  Creates GitHub Actions CI workflows for linting (ruff) and testing (pytest + coverage).
  Do not skip — CI is a standard part of Python project setup.
  Also offers optional default-branch protection with the generated checks.
author: hugobatista
---

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Python project with `pyproject.toml` | Read the file | Create the project first with `python-project` |
| `.python-version` | Read the file | Create it with `python-project` |
| GitHub hosting is intended | Ask the user | Skip workflow creation |
| Optional defaults (`github_owner`, `github_url_base`) | Read `config.toml` from `~/.config/opencode/skills-config/python-ci/` when that directory exists, otherwise the skill directory | Ask the user and write the file |
| `act` (optional, for local runs) | `act --version` | Omit the local CI section from the README |

## GitHub Actions workflows

When scaffolding a new Python project, or when adding CI to an existing one:

### Setup

0. Ask the user: *"Will this project be hosted on GitHub?"* If no, skip all CI workflow creation entirely.
1. Read the repo name from `pyproject.toml` `[project].name` (the name with hyphens is the repo name)
2. Read `config.toml` from the skill's config directory (`~/.config/opencode/skills-config/python-ci/` if it exists, otherwise the skill directory). If it exists, extract `github_owner` and `github_url_base` for defaults. If not, ask the user for these values and write them to `config.toml` (one-time setup).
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

If `.python-version` is missing, create it with the newest supported Python minor. If `requires-python` has an upper bound, use the highest minor below it (for example `>=3.12,<3.15` → `3.14`); otherwise use the lower bound (for example `>=3.12` → `3.12`). `uv` and the workflow templates rely on it.

Substitute `<owner>`, `<repo>`, `<package>`, and `<base>` in all workflow files and badges using the values gathered above.

### Workflow files

- `.github/workflows/lint.yml` — only in **lint only** mode
- `.github/workflows/test.yml` — only in **test only** mode
- `.github/workflows/ci.yml` — only in **both** mode; contains `lint` and `test`
- `.github/workflows/pypi.yml` — only if the user opts in (ask first)
- `.github/workflows/create_draft_release.yml` — only if the user opts in (ask first)
- `renovate.json` — only if the user opted in to Renovate

Do not create both `ci.yml` and the standalone `lint.yml`/`test.yml` for the same mode.

### Workflow guardrails

Every generated workflow must keep these guardrails:

- **Every job has `timeout-minutes`.** This stops a hung job from running for the 360-minute default and consuming a private repository's included compute. Use lint 10, test 15, publish 15, release 10.
- **Every generated CI workflow has workflow-level `concurrency`** with `cancel-in-progress: true`, so a new push cancels the superseded run:

  ```yaml
  concurrency:
    group: ${{ github.workflow }}-${{ github.ref }}
    cancel-in-progress: true
  ```

- Do not remove these lines from the templates. Public repositories are free today, but they may become private; the guardrails must already be in place.

- **The release workflow is rerunnable.** `create_draft_release.yml` updates an existing `release/v<version>` branch and reuses a draft release for the same version instead of failing on a second attempt. Do not delete the draft to recover from a failed run.

- **Runtime comes from `.python-version`; the floor comes from `requires-python`.** The templates call the shared `hugobatista/github-actions/resolve-python` action, which reads the `>=X.Y` lower bound and the runtime, exports `PYTHON_FLOOR`/`PYTHON_RUNTIME`, and never hardcodes versions in YAML. The test job runs the floor first and then the runtime only when the two differ. If you prefer not to use the action, replace the step with an inline parser.
- **Maximum supported Python lives in `requires-python`.** Use a range such as `requires-python = ">=3.12,<3.15"` when the project cannot support newer Pythons. The upper bound is enforced by `uv`/pip. Renovate may still propose a newer `.python-version`; that PR is expected to fail until the upper bound is raised.
- **No `PYTHON_FLOOR` repository variable.** The action reads the values from `pyproject.toml`/`.python-version` and sets `PYTHON_FLOOR`/`PYTHON_RUNTIME`. If a workflow needs `actions/setup-python`, use `python-version-file: .python-version` for the runtime.
- **`version-file: pyproject.toml` requires `[tool.uv] required-version`.** If the project does not declare it, `setup-uv` fails with “Could not determine uv version from file”. Add `[tool.uv] required-version = ">=0.11.18"` or omit `version-file`.

### Runner selection

Use `ubuntu-latest` by default. It has 4 vCPU on public repositories and 2 vCPU on private repositories, no 15-minute cap, and supports Docker.

- `lint.yml`, `test.yml`, `ci.yml` — `ubuntu-latest`
- `pypi.yml` — `ubuntu-latest` (`pypa/gh-action-pypi-publish` is a Docker action)
- `create_draft_release.yml` — `ubuntu-latest`

`ubuntu-slim` is optional only for **private repositories** with short jobs, no Docker, no service containers, and no native builds. It has 1 vCPU, 5 GB RAM, and a hard 15-minute job limit. On public repositories it is also free, so it saves no money and is slower; keep `ubuntu-latest`.

### Branch protection

Required checks are exact job names:

- **both** mode: `lint`, `test`
- **lint only**: `lint`
- **test only**: `test`

When renaming an existing required check (for example `validate` or a long display name), do not merge the rename while the old name is still required. Either keep a temporary alias job with the old display name that `needs` the new jobs, or use an admin window: remove the old required check, merge the new workflow, then add the new checks. Document which approach was used.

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

- `<skill-dir>` is the installed skill directory, for example `~/.agents/skills/python-ci`.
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
| PyPI | if opted in | `[![PyPI - Version](https://img.shields.io/pypi/v/<package>.svg)](https://pypi.org/project/<package>)` |
| Renovate | if opted in | `[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)` |

### Templates

Each template file lives in `assets/`. Read the `.yml.tmpl` with the Read tool, substitute placeholders, then write the result to `.github/workflows/<name>.yml`:

- **`assets/lint.yml.tmpl`** → `lint.yml` (lint-only mode; no substitutions)
- **`assets/test.yml.tmpl`** → `test.yml` (test-only mode; no substitutions)
- **`assets/ci.yml.tmpl`** → `ci.yml` (both mode; no substitutions)
- **`assets/pypi.yml.tmpl`** → `pypi.yml` (only if user opted in)
- **`assets/create_draft_release.yml.tmpl`** → `create_draft_release.yml` (only if user opted in)

For monorepos, set `defaults.run.working-directory`, set the action's `pyproject-path`/`python-version-file` inputs to the subdirectory paths, and add the subdirectory paths to the workflow filters. Do not add a separate `test-latest` job: the `test` job already covers the runtime conditionally.

Never put `${{ inputs.* }}` or `${{ steps.* }}` inside a `run:` block. Pass the value through `env:` and use a quoted shell variable; validate it with a strict regex before use. The release templates already do this.

The PyPI template builds in the `pypi` job and publishes in a separate `publish` job, so the build backend never sees the OIDC token.

Create the directory before writing:
```
mkdir -p .github/workflows
```

### Action pinning policy

All workflow actions (`uses:` lines) are pinned to full commit SHAs with a version comment. The pinned version is the latest stable release available for > 5 days, matching Renovate's global `minimumReleaseAge`. The shared `resolve-python` action is pinned the same way; Renovate opens a PR when a new release is available. See `renovate.json` for the update policy. To update a pin manually, find the desired tag's commit SHA via the GitHub API (`/repos/{owner}/{repo}/git/ref/tags/{tag}`) or the action's release page. Consider setting up Renovate (step 5) to automate these updates.

## README update

After creating workflow files, add the following section to `README.md` so contributors can run CI workflows locally with `act`.

    ### Local CI with act

    Requires [act](https://github.com/nektos/act) and a modern runner image:

    ```bash
    # One-time setup
    act -P ubuntu-latest=catthehacker/ubuntu:act-latest
    ```

    ```bash
    # Lint and tests (triggered on push)
    # Both mode:
    act -P ubuntu-latest=catthehacker/ubuntu:act-latest -W .github/workflows/ci.yml
    # Lint-only mode:
    act -P ubuntu-latest=catthehacker/ubuntu:act-latest -W .github/workflows/lint.yml
    # Test-only mode:
    act -P ubuntu-latest=catthehacker/ubuntu:act-latest -W .github/workflows/test.yml

    # PyPI publish (workflow_dispatch — needs GITHUB_TOKEN)
    act workflow_dispatch -P ubuntu-latest=catthehacker/ubuntu:act-latest \
      -W .github/workflows/pypi.yml -s GITHUB_TOKEN=<token>

    # Create draft release (workflow_dispatch — needs GITHUB_TOKEN)
    act workflow_dispatch -W .github/workflows/create_draft_release.yml \
      -s GITHUB_TOKEN=<token>
    ```

    Replace `<token>` with a GitHub classic PAT with `repo` scope.

(The block above is 4-space indented. Strip the leading 4 spaces from each line and write the result to README.)
