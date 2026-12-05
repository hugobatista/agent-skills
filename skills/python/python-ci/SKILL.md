---
name: python-ci
description: >-
  ALWAYS load alongside the python-project skill for any new or existing Python project.
  Creates GitHub Actions CI workflows for linting (ruff) and testing (pytest + coverage).
  Do not skip — CI is a standard part of Python project setup.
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

If `.python-version` is missing, create it with the minor version from `requires-python` (e.g. `>=3.12` → `3.12`) before writing the workflows. `uv` and the workflow templates rely on it.

Substitute `<owner>`, `<repo>`, `<package>`, and `<base>` in all workflow files and badges using the values gathered above.

### Workflow files

- `.github/workflows/lint.yml` — always
- `.github/workflows/test.yml` — always
- `.github/workflows/pypi.yml` — only if the user opts in (ask first)
- `.github/workflows/create_draft_release.yml` — only if the user opts in (ask first)
- `renovate.json` — only if the user opted in to Renovate

### Workflow guardrails

Every generated workflow must keep these guardrails:

- **Every job has `timeout-minutes`.** This stops a hung job from running for the 360-minute default and consuming a private repository's included compute. Use lint 10, test 15, publish 15, release 10.
- **`lint.yml` and `test.yml` have workflow-level `concurrency`** with `cancel-in-progress: true`, so a new push cancels the superseded run:

  ```yaml
  concurrency:
    group: ${{ github.workflow }}-${{ github.ref }}
    cancel-in-progress: true
  ```

- Do not remove these lines from the templates. Public repositories are free today, but they may become private; the guardrails must already be in place.

- **Python version comes from `.python-version`.** The templates use `setup-uv` without `python-version`; `uv` reads the file. If a workflow needs `actions/setup-python`, use `python-version-file: .python-version`. Never hardcode a `python-version:` input.

### Runner selection

Prefer `ubuntu-slim` for lightweight jobs. It costs one third of the standard Linux runner and runs in an unprivileged container.

- `lint.yml`, `test.yml`, `create_draft_release.yml` — `ubuntu-slim`
- `pypi.yml` — `ubuntu-latest` (`pypa/gh-action-pypi-publish` is a Docker action)

`ubuntu-slim` has 1 vCPU and a hard 15-minute job limit. Switch a job to `ubuntu-latest` when it needs Docker, privileged networking, more CPU, or more than 15 minutes. Public repositories do not save money with `ubuntu-slim`; use `ubuntu-latest` if speed matters more than footprint.

### Badges

After creating workflow files, add corresponding badges to the top of `README.md` in a single row. The GitHub Tag badge is always added.

| Badge | Condition | Markdown |
|-------|-----------|----------|
| GitHub Tag | always | `[![GitHub Tag](https://img.shields.io/github/v/tag/<owner>/<repo>?logo=github&label=latest)](<base>/<repo>/releases)` |
| Lint | always | `[![Lint](https://img.shields.io/github/actions/workflow/status/<owner>/<repo>/lint.yml?label=Lint)](<base>/<repo>/actions/workflows/lint.yml)` |
| Test | always | `[![Test](https://img.shields.io/github/actions/workflow/status/<owner>/<repo>/test.yml?label=Test)](<base>/<repo>/actions/workflows/test.yml)` |
| PyPI | if opted in | `[![PyPI - Version](https://img.shields.io/pypi/v/<package>.svg)](https://pypi.org/project/<package>)` |
| Renovate | if opted in | `[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)` |

### Templates

Each template file lives in `assets/`. Read the `.yml.tmpl` with the Read tool, substitute placeholders, then write the result to `.github/workflows/<name>.yml`:

- **`assets/lint.yml.tmpl`** → `lint.yml` (no substitutions)
- **`assets/test.yml.tmpl`** → `test.yml` (no substitutions)
- **`assets/pypi.yml.tmpl`** → `pypi.yml` (only if user opted in)
- **`assets/create_draft_release.yml.tmpl`** → `create_draft_release.yml` (only if user opted in)

Create the directory before writing:
```
mkdir -p .github/workflows
```

### Action pinning policy

All workflow actions (`uses:` lines) are pinned to full commit SHAs with a version comment. The pinned version is the latest stable release available for > 30 days, ensuring a vetting window before automated updates are proposed. Renovate's update policy uses `minimumReleaseAge` (5 days globally, 10 days for devDependencies). To update a pin, find the desired tag's commit SHA via the GitHub API (`/repos/{owner}/{repo}/git/ref/tags/{tag}`) or the action's release page. Consider setting up Renovate (step 5) to automate these updates.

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
    act -P ubuntu-latest=catthehacker/ubuntu:act-latest -W .github/workflows/lint.yml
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
