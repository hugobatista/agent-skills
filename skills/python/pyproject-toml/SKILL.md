---
name: pyproject-toml
description: 'Use when creating or modifying pyproject.toml configuration for Python projects. Covers hatchling build, uv dependency management, and tool configuration for pytest, coverage, mypy, and ruff.'
author: hugobatista
---

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Python >= 3.12 for the target project | `python3 --version` (or `py --version` on Windows) | Install Python 3.12+ |
| `uv` (optional, to generate the lock file) | `uv --version` | Write `pyproject.toml`; the user installs uv before syncing |
| Optional defaults (`author`) | Read `config.toml` from `~/.config/opencode/skills-config/pyproject-toml/` when that directory exists, otherwise the skill directory | Ask the user and write the file |

## pyproject.toml (mandatory template)

Read `config.toml` from the skill's config directory (`~/.config/opencode/skills-config/pyproject-toml/` if it exists, otherwise the skill directory). If it exists, use it for defaults. If not, ask the user for their author info and write it to `config.toml` (one-time setup — future runs are faster).

Ask the user to confirm the author. Do not try to parse the name and email, just show the string as-is and ask for confirmation or correction.

Read `assets/pyproject.toml.tmpl`. Replace `AUTHOR_PLACEHOLDER` with the confirmed author, replace `projectname` with your project name, and write it to the project root.

- Set `required-version` in `[tool.uv]` as a **lower bound** (`>=X.Y.Z`, e.g. `>=0.11.18`), never an exact pin. Dependabot's uv updater ships a fixed uv release; an exact requirement makes every uv update job fail with `tool_version_not_supported`. Use the latest stable uv available for > 30 days as the lower bound (check https://github.com/astral-sh/uv/releases), minimum 0.11.18.
- Keep `exclude-newer` short (`"5 days"`). A long window makes Dependabot's uv resolver reject versions that are already present in `uv.lock`.
- The template defaults `[tool.coverage.report] fail_under` to 100. Ask the user for the coverage target and lower it only if needed. Never enable a gate the suite cannot meet: CI would be red from day one.
- Add `[[tool.uv.index]]` with `explicit = true` to declare the package index explicitly. This documents the trust boundary and prevents accidental cross-resolution if multiple indexes are configured.
  ```toml
  [[tool.uv.index]]
  name = "pypi"
  url = "https://pypi.org/simple"
  explicit = true
  ```

- Do not set `[tool.mypy] python_version` or `[tool.ruff] target-version`: mypy uses the interpreter selected by `.python-version`, and Ruff infers its target from the `requires-python` lower bound.
- `requires-python` is a manual support range, not a Renovate-managed value. Use `>=3.12` for an open-ended floor, or `>=3.12,<3.15` when the project has a known maximum supported Python. The upper bound is enforced by `uv`/pip.
- Renovate updates `.python-version` and the Dockerfile runtime, not `requires-python`. A runtime PR above the upper bound is expected to fail until the bound is raised.

### Required sections — verify each exists after substitution

Read the written file back and confirm every section below is present. The `.tmpl` file is the authoritative source — do not skip, merge, or drop any section.

- `[project]` (name, version, description, authors, requires-python, dependencies)
- `[project.scripts]` (CLI entry point)
- `[build-system]` (hatchling)
- `[tool.uv]` (required-version, exclude-newer)
- `[[tool.uv.index]]` (pypi with explicit = true)
- `[tool.hatch.build.targets.wheel]` (packages = ["src/..."])
- `[dependency-groups]` (lint, test, dev with include-group)
- `[tool.hatch.envs.default]` (type = "virtual", path = ".venv")
- `[tool.hatch.envs.default.scripts]` (lint, format, test, typecheck, validate, check, check-fast)
- `[tool.pytest.ini_options]`
- `[tool.coverage.run]` and `[tool.coverage.report]`
- `[tool.mypy]`
- `[tool.ruff]`, `[tool.ruff.lint]`, `[tool.ruff.format]`
