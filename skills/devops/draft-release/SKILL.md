---
name: draft-release
description: >-
  Prepare a draft GitHub release for a Node/npm or Python/PyPI project.
  Propose a patch or minor bump, wait for confirmation, run the project's
  checklist, commit and push the bump, dispatch create_draft_release,
  verify the draft, and write simple release notes. Never publishes.
argument-hint: "Bump type or target version, and anything to highlight"
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
author: hugobatista
---

Prepare a release up to the draft stage, then stop for manual review. This
skill is manual-only: never publish a release, never publish to npm or PyPI,
and never flip a draft release to published.

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Git repository with an `origin` remote | `git remote get-url origin` | Stop; the release needs a GitHub remote |
| Clean working tree on the default branch | `node ~/.agents/skills/draft-release/scripts/preflight.mjs` | Ask the user to commit or stash the changes |
| `gh` authenticated with `repo` and `workflow` scopes | same preflight | Run `gh auth login` |
| Version file | `package.json` or `pyproject.toml` | Ask the user where the version lives |
| `create_draft_release` workflow with `workflow_dispatch` | same preflight | Stop; point the user to the node-ci or python-ci skill |
| Registry access | same preflight | Continue from git tags only, and say so |

The preflight script is read-only. If it is not installed at
`~/.agents/skills/draft-release/`, run it from the skills repository:
`node skills/devops/draft-release/scripts/preflight.mjs`.

Read its JSON output. `ok: false` means stop and report every entry in
`errors`. Warnings do not block, but mention them to the user. Exit codes:
`2` failed prerequisite, `1` unexpected error, `0` ready.

Optional overrides live in `~/.config/opencode/skills-config/draft-release/config.toml`
when that directory exists, otherwise beside `SKILL.md`. Copy
`assets/config.toml.example`. Empty values mean auto-detect.

## 1. Detect the project and the version direction

The preflight reports `project.kind`, `project.version`, `registry.latest`,
`versionState`, `workflow.file`, `checklists` and `draft`.

- **Node/Bun**: read `package.json`. The lockfile is `bun.lock`,
  `package-lock.json`, `pnpm-lock.yaml` or `yarn.lock`.
- **Python**: read `[project].name` and `[project].version` from
  `pyproject.toml`. If the version is dynamic, follow
  `[tool.hatch.version].path` and read the file it names. After a bump, run
  `uv lock` when `uv.lock` exists: the lockfile records the package's own
  version.

Version states:

| `versionState` | Meaning | Action |
|---|---|---|
| `needs-bump` | Repository and registry versions match | Propose a bump |
| `prepared` | Repository version is ahead of the registry | A draft may already exist; ask whether to continue it or bump further |
| `behind` | Repository version is behind the registry | Stop; the branch is not the release source |
| `unknown` | Registry unreachable | Compare with git tags, then ask |

## 2. Propose the bump and wait for confirmation

Suggest **patch** when the release contains only fixes, documentation, tests
or dependency updates. Suggest **minor** when it adds user-facing features.
Never suggest major unless the user asks. Never reuse a published version.

Show the current version, the published version and the proposed version,
with a one-line reason. Then stop and wait for the user's explicit
confirmation. Do not edit the version file before that confirmation.

If `versionState` is `prepared`, ask whether the existing version is the one
to release. Only bump further when the user confirms.

## 3. Find the checklist

The checklist is optional. Look for it only when the file exists:

1. `docs/internals.md`, section `## Pre-release checklist`.
2. `CONTRIBUTING.md`, release or checklist section.
3. `AGENTS.md`, build/release and development commands.
4. `README.md`, development section.

Never fail because these files are absent. If none has a checklist, ask the
user for the commands. If the user has no preference, propose:

- Node/Bun: install, typecheck, build, test, package check, `npm pack --dry-run`.
- Python: `uv sync --frozen`, `uv run --no-sync ruff check .`,
  `uv run --no-sync ruff format --check .`, `uv run --no-sync mypy`,
  `uv run --no-sync pytest`, `uv build`.

Run checks only. Do not run auto-fix commands during a release.

## 4. Bump the version

After confirmation, update the version:

- Node: edit `package.json`. When `package-lock.json` exists, keep it in
  sync, for example with `npm version <patch|minor> --no-git-tag-version`.
  Bun projects need only `package.json`.
- Python: edit `pyproject.toml`, or the dynamic version file the preflight
  found. Then run `uv lock` when `uv.lock` exists.

Do not create a git tag. The release workflow creates the draft; the tag is
created when the draft is published.

## 5. Run the checklist, then commit and push

Run every checklist command in order. Stop at the first failure and do not
commit. If the checklist needs a fix, fix it and run it again from the start.

When the checklist passes:

1. `git diff --stat` and confirm that only the version file and the lockfile
   changed.
2. Commit with the project's convention. Read recent history with
   `git log --oneline -S '"version"' -- package.json pyproject.toml` and
   follow it. Common forms:
   - `chore(release): bump version to X.Y.Z`
   - `chore: bump version to X.Y.Z in pyproject.toml`
3. Push to the default branch.

Do not dispatch the release workflow when the push fails.

## 6. Dispatch the draft release

Use the workflow file reported by the preflight:

```bash
gh workflow run <workflow-file> --ref <default-branch>
```

Find the run and wait for it:

```bash
gh run list --workflow <workflow-file> --limit 1 \
  --json databaseId,status,conclusion --jq '.[0].databaseId'
gh run watch <run-id> --exit-status
```

If the run fails, read the failed step with
`gh run view <run-id> --log-failed` and stop. Fix the cause and dispatch the
same version again. If the workflow refuses because the draft already exists,
do not delete it without explicit user approval.

Verify the draft:

```bash
gh release view v<version> --json isDraft,assets,url
```

Require `isDraft: true`. Verify assets only when the workflow uploads them:
the preflight reports `workflow.uploadsAssets` (including assets passed to
`gh release create`, `gh release upload` and pack builds). When it does, check
the expected files are present as release assets. Release assets are flat
files: directories are rejected and nested outputs must be archived. When the
workflow does not upload assets, an empty asset list is correct.

Never publish. Never run `gh release edit --draft=false`, `npm publish`,
`uv publish` or `twine upload`.

## 7. Rewrite the release notes

GitHub's generated notes are a commit log. Replace them with release notes
written for users.

1. Read the changes since the previous tag:
   `git log --oneline v<previous>..HEAD`.
2. Group only what a user can observe. Drop internal chores, test-only
   changes and dependency bumps that do not change behaviour. Summarise
   dependency updates in one line.
3. Write short sections: **Features**, **Fixes**, **Dependencies**. Omit an
   empty section.
4. End with the compare link:
   `**Full changelog**: https://github.com/<owner>/<repo>/compare/v<previous>...v<version>`

Style rules, mandatory:

- Simple, assertive language. State what changed and what the user gets.
- One sentence per bullet. No filler, no hype, no marketing.
- Do not use two consecutive hyphens anywhere in the notes.
- Do not use the em dash character.
- Do not add author names, `@handles`, "by ..." credit lines, or a
  "New Contributors" section.
- Do not mention internal refactors unless they change behaviour.

Good: `The Sessions view no longer crashes when the range is This session.`

Bad: `Resolved an issue whereby an ambiguous identifier could be encountered
in the sessions query path.`

Template:

```markdown
## Fixes

- <one sentence: what changed and what the user gets>

## Dependencies

- <one sentence summary, only when it matters to users>

**Full changelog**: <compare link>
```

Write the notes to a temporary file, then apply them and keep the draft:

```bash
gh release edit v<version> --notes-file <notes-file>
gh release view v<version> --json isDraft,body
```

Before applying, scan the notes and rewrite them when any rule is broken:

```bash
rg -n -- '--|—|by @|New Contributors' <notes-file>
```

## 8. Hand off

Report:

- version and commit;
- workflow run URL and draft release URL;
- checklist commands and their results;
- a short summary of the notes;
- the explicit reminder that the draft is waiting for manual review.

## Failure handling

- Checklist fails: fix it, or revert the version edit. Do not commit, do not
  push, do not dispatch.
- Push fails: stop. Do not dispatch a release from a stale branch.
- Workflow fails: read the failed log, fix, rerun the same version, and
  reuse the draft. Do not delete the draft or bump the version to recover.
- Release branch or draft already exists on rerun: update the release workflow
  to reuse the branch and upload missing assets with `gh release upload
  --clobber`. If the release is no longer a draft, stop instead of overwriting.
- Draft already published: stop. Never reuse a published tag or version.
- Version already exists on the registry: stop. Bump again only after the
  user confirms.
