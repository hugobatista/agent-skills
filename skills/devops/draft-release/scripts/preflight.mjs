#!/usr/bin/env node
/**
 * Read-only preflight for the draft-release skill.
 *
 * Prints one JSON object and exits with:
 *   0  ready (warnings are allowed)
 *   2  a prerequisite failed
 *   1  unexpected error
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = process.cwd()
const skillDir = resolve(fileURLToPath(new URL("..", import.meta.url)))
const errors = []
const warnings = []
const result = {
  ok: false,
  errors,
  warnings,
  git: {},
  gh: {},
  project: {},
  registry: {},
  tag: null,
  versionState: "unknown",
  suggestedBump: null,
  workflow: null,
  publishWorkflow: null,
  draft: null,
  checklists: [],
  config: {},
}

function run(command, args, timeout = 15000) {
  const done = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout })
  return {
    ok: done.status === 0,
    out: (done.stdout ?? "").trim(),
    err: (done.stderr ?? "").trim(),
    status: done.status,
  }
}

function fail(message) {
  errors.push(message)
}

function warn(message) {
  warnings.push(message)
}

function readConfig() {
  const candidates = [
    join(homedir(), ".config", "opencode", "skills-config", "draft-release", "config.toml"),
    join(skillDir, "config.toml"),
  ]
  const file = candidates.find((candidate) => existsSync(candidate))
  if (file === undefined) return { default_branch: "", release_workflow: "" }
  const text = readFileSync(file, "utf8")
  const value = (key) => text.match(new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']*)["']`, "m"))?.[1] ?? ""
  return {
    file,
    default_branch: value("default_branch"),
    release_workflow: value("release_workflow"),
  }
}

function remoteTags() {
  const heads = run("git", ["ls-remote", "--tags", "origin"])
  if (!heads.ok) {
    warn("could not read tags from origin; using local tags")
    return []
  }
  return heads.out
    .split("\n")
    .map((line) => line.match(/refs\/tags\/([^\s^]+)$/)?.[1])
    .filter((tag) => tag !== undefined && semver(tag) !== undefined)
    .sort((left, right) => compareVersions(right, left) ?? 0)
}

function remoteDefaultBranch() {
  const head = run("git", ["ls-remote", "--symref", "origin", "HEAD"])
  const match = head.ok ? head.out.match(/^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m) : null
  return match?.[1]
}

function lockVersion(project) {
  if (project.name === undefined) return undefined
  if (project.kind === "node" && project.lockfile === "package-lock.json") {
    try {
      return JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"))?.packages?.[""]?.version
    } catch {
      return undefined
    }
  }
  if (project.kind === "python" && project.lockfile === "uv.lock") {
    const wanted = new Set([project.name, project.name.replace(/[_.]+/g, "-")])
    const text = readFileSync(join(root, "uv.lock"), "utf8")
    for (const match of text.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)) {
      if (match[1] !== undefined && wanted.has(match[1])) return match[2]
    }
    return undefined
  }
  return undefined
}

function section(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = new RegExp(`^\\[${escaped}\\]\\s*$`, "m").exec(text)
  if (match === null) return undefined
  const rest = text.slice(match.index + match[0].length)
  const next = rest.search(/^\[/m)
  return next === -1 ? rest : rest.slice(0, next)
}

function semver(value) {
  const clean = String(value ?? "").replace(/^v/, "").split(/[+-]/)[0]
  if (!/^\d+\.\d+\.\d+$/.test(clean)) return undefined
  return clean.split(".").map((part) => Number.parseInt(part, 10))
}

function compareVersions(left, right) {
  const a = semver(left)
  const b = semver(right)
  if (a === undefined || b === undefined) return undefined
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

function detectNode() {
  const file = join(root, "package.json")
  if (!existsSync(file)) return undefined
  const pkg = JSON.parse(readFileSync(file, "utf8"))
  const lockfile = ["bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].find((name) => existsSync(join(root, name)))
  return {
    kind: "node",
    name: typeof pkg.name === "string" ? pkg.name : undefined,
    version: typeof pkg.version === "string" ? pkg.version : undefined,
    versionFile: "package.json",
    lockfile: lockfile ?? null,
    registry: "npm",
  }
}

function detectPython() {
  const file = join(root, "pyproject.toml")
  if (!existsSync(file)) return undefined
  const text = readFileSync(file, "utf8")
  const project = section(text, "project")
  const poetry = section(text, "tool.poetry")
  const source = project ?? poetry
  const name = source?.match(/^name\s*=\s*["']([^"']+)["']/m)?.[1]
  let version = source?.match(/^version\s*=\s*["']([^"']+)["']/m)?.[1]
  let versionFile = "pyproject.toml"
  const dynamic = source?.match(/^dynamic\s*=\s*\[([^\]]*)\]/m)?.[1] ?? ""
  if (version === undefined || /version/.test(dynamic)) {
    const hatch = section(text, "tool.hatch.version")
    const path = hatch?.match(/^path\s*=\s*["']([^"']+)["']/m)?.[1]
    if (path !== undefined && existsSync(join(root, path))) {
      version = readFileSync(join(root, path), "utf8").match(/__version__\s*=\s*["']([^"']+)["']/)?.[1]
      versionFile = path
    }
  }
  const lockfile = ["uv.lock", "poetry.lock"].find((entry) => existsSync(join(root, entry)))
  return {
    kind: "python",
    name,
    version,
    versionFile,
    lockfile: lockfile ?? null,
    registry: "pypi",
  }
}

async function registryLatest(project) {
  const name = project.name
  if (typeof name !== "string" || name === "") {
    warn("the project has no name, so the registry cannot be queried")
    return {}
  }
  const url =
    project.registry === "npm"
      ? `https://registry.npmjs.org/${name.startsWith("@") ? name.replace("/", "%2F") : encodeURIComponent(name)}/latest`
      : `https://pypi.org/pypi/${encodeURIComponent(name.toLowerCase().replace(/[_.]+/g, "-"))}/json`
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "draft-release-skill" },
    })
    if (!response.ok) {
      warn(`${project.registry} returned ${response.status} for ${name}; compare with git tags instead`)
      return { error: `HTTP ${response.status}` }
    }
    const body = await response.json()
    const latest = project.registry === "npm" ? body.version : body?.info?.version
    return typeof latest === "string" ? { latest } : { error: "no version in the registry response" }
  } catch (error) {
    warn(`could not reach the ${project.registry} registry: ${error instanceof Error ? error.message : String(error)}`)
    return { error: "unreachable" }
  }
}

function runCommands(text) {
  const commands = []
  const lines = text.split(/\r?\n/)
  let i = 0
  while (i < lines.length) {
    const match = /^(\s*)run:\s*(.*)$/.exec(lines[i])
    if (!match) {
      i += 1
      continue
    }
    const indent = match[1].length
    const inline = match[2].trim()
    if (inline !== "" && !inline.startsWith("|") && !inline.startsWith(">")) {
      commands.push(inline)
      i += 1
      continue
    }
    i += 1
    let current = ""
    while (i < lines.length) {
      const line = lines[i]
      const stripped = line.trim()
      const lineIndent = line.length - line.trimStart().length
      if (stripped !== "" && lineIndent <= indent) break
      if (stripped !== "") current = current === "" ? stripped : `${current} ${stripped}`
      if (current.endsWith("\\")) {
        current = current.slice(0, -1).trimEnd()
        i += 1
        continue
      }
      if (current !== "") commands.push(current)
      current = ""
      i += 1
    }
    if (current !== "") commands.push(current)
  }
  return commands
}

function workflowUploadsAssets(text) {
  if (/\bgh release upload\b|\brelease upload\b|\bbun pm pack\b|\bnpm pack\b|\buv build\b/.test(text)) return true
  return runCommands(text).some((command) => {
    if (!/\bgh release create\b/.test(command)) return false
    return (
      /(?:^|\s)["']?(?:[^"'\s]*\/|\.{1,2}\/|[^"'\s]*\*|[^"'\s]*\[@\])/.test(command) ||
      /\.(?:tar\.gz|tgz|zip|whl|tar|gz)\b/.test(command)
    )
  })
}

function passesRawDirectoryGlobToReleaseCreate(text) {
  return runCommands(text).some((command) => {
    if (!/\bgh release create\b/.test(command)) return false
    return /(?:^|\s)["']?[^"'\s]*\/\*(?:["']?(?:\s|$)|\.\*)/.test(command)
  })
}

function detectWorkflow(config) {
  const dir = join(root, ".github", "workflows")
  if (!existsSync(dir)) return { workflow: null, publish: null }
  const files = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name))
  const entries = files.map((file) => {
    const text = readFileSync(join(dir, file), "utf8")
    return {
      file: `.github/workflows/${file}`,
      name: text.match(/^name:\s*(.+)$/m)?.[1].trim(),
      dispatch: /\bworkflow_dispatch\b/.test(text),
      uploadsAssets: workflowUploadsAssets(text),
      text,
    }
  })
  for (const entry of entries) {
    if (passesRawDirectoryGlobToReleaseCreate(entry.text)) {
      warn(
        `${entry.file} passes a raw directory glob to gh release create; select regular files (for example dist/* filtered with -f) or archive directories before uploading`,
      )
    }
  }
  const preferred =
    config.release_workflow === ""
      ? undefined
      : entries.find((entry) => entry.file.endsWith(config.release_workflow) || entry.name === config.release_workflow)
  const workflow =
    preferred ??
    entries.find(
      (entry) =>
        entry.dispatch &&
        (/create[-_]draft[-_]release/i.test(entry.file) || /create[-_]draft[-_]release/i.test(entry.name ?? "")),
    ) ??
    null
  const publish = entries.find((entry) => /(^|\/)(npm|pypi|publish)\.ya?ml$/.test(entry.file)) ?? null
  return {
    workflow: workflow === null ? null : { file: workflow.file, name: workflow.name, uploadsAssets: workflow.uploadsAssets },
    publish: publish === null ? null : { file: publish.file, name: publish.name },
  }
}

async function main() {
  const config = readConfig()
  result.config = config

  const repo = run("git", ["rev-parse", "--is-inside-work-tree"])
  if (!repo.ok || repo.out !== "true") {
    fail("not inside a git repository")
  } else {
    const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).out
    const status = run("git", ["status", "--porcelain"]).out
    const origin = run("git", ["remote", "get-url", "origin"])
    const defaultBranch = config.default_branch || remoteDefaultBranch() || (["main", "master"].includes(branch) ? branch : "main")
    result.git = { branch, defaultBranch, clean: status === "", origin: origin.ok ? origin.out : null }
    if (status !== "") fail("the working tree is not clean")
    if (!origin.ok) fail("the repository has no origin remote")
    if (branch !== defaultBranch) fail(`the current branch is ${branch}, not the release branch ${defaultBranch}`)
  }

  const auth = run("gh", ["auth", "status"], 20000)
  const authText = [auth.out, auth.err].filter(Boolean).join("\n")
  const scopeLine = authText.match(/Token scopes:\s*(.+)/)?.[1] ?? ""
  const scopes = [...scopeLine.matchAll(/'([^']+)'/g)].map((match) => match[1])
  const hasWorkflowScope = scopes.includes("workflow")
  const hasRepoScope = scopes.includes("repo")
  result.gh = { authenticated: auth.ok, scopes }
  if (!auth.ok) fail("gh is not installed or not authenticated")
  else {
    if (!hasRepoScope) fail("the gh token has no repo scope")
    if (!hasWorkflowScope) fail("the gh token has no workflow scope")
  }

  const project = detectNode() ?? detectPython()
  if (project === undefined) {
    fail("no package.json or pyproject.toml found")
  } else {
    result.project = project
    if (typeof project.version !== "string" || project.version === "") fail("the project version could not be read")
    const locked = lockVersion(project)
    if (locked !== undefined && project.version !== locked) {
      warn(`${project.lockfile} still records version ${locked}; update it after the bump`)
    }
  }

  const registry = project === undefined ? {} : await registryLatest(project)
  result.registry = registry

  const tags = remoteTags()
  const localTags = run("git", ["tag", "--sort=-v:refname"]).out.split("\n")
  result.tag = tags[0] ?? localTags.find((tag) => semver(tag) !== undefined) ?? null
  result.tagsSource = tags.length > 0 ? "origin" : "local"

  const local = project?.version
  const latest = registry.latest
  if (typeof local === "string" && local !== "") {
    const reference = typeof latest === "string" ? latest : result.tag
    if (typeof reference === "string" && reference !== "") {
      const comparison = compareVersions(local, reference)
      if (comparison === 0) {
        result.versionState = "needs-bump"
        result.suggestedBump = "patch"
      } else if (comparison === 1) {
        result.versionState = "prepared"
      } else if (comparison === -1) {
        result.versionState = "behind"
        fail(`the repository version ${local} is behind the latest version ${reference}`)
      }
    }
  }

  const { workflow, publish } = detectWorkflow(config)
  result.workflow = workflow
  result.publishWorkflow = publish
  if (workflow === null) fail("no create_draft_release workflow with workflow_dispatch was found")
  else if (!workflow.name || !/create[-_]draft[-_]release/i.test(workflow.name)) {
    warn("the release workflow name does not mention create_draft_release")
  }

  if (typeof local === "string" && local !== "" && auth.ok) {
    const tag = `v${local.replace(/^v/, "")}`
    const draft = run("gh", ["release", "view", tag, "--json", "isDraft,assets,url"], 20000)
    if (draft.ok) {
      try {
        const body = JSON.parse(draft.out)
        const isDraft = body.isDraft === true
        result.draft = {
          tag,
          exists: true,
          isDraft,
          published: !isDraft,
          assets: Array.isArray(body.assets) ? body.assets.length : 0,
          url: body.url,
        }
        if (isDraft) {
          warn(`draft release ${tag} already exists; continue it or bump further after confirmation`)
        } else if (result.versionState === "prepared") {
          fail(`release ${tag} is already published, but the repository version is ahead of the registry`)
        } else {
          warn(`release ${tag} is published; the next bump creates a new tag`)
        }
      } catch {
        warn(`could not parse the release metadata for ${tag}`)
      }
    } else {
      result.draft = { tag, exists: false }
    }
  }

  const checklistFiles = ["docs/internals.md", "CONTRIBUTING.md", "AGENTS.md", "README.md"]
  for (const path of checklistFiles) {
    if (!existsSync(join(root, path))) continue
    const text = readFileSync(join(root, path), "utf8")
    const relevant = /^#{1,6}\s+(pre-release checklist|release checklist|release process|build\s*&\s*release|build and release|dev(elopment)? commands)/im.test(text)
    result.checklists.push({ path, relevant })
  }

  result.ok = errors.length === 0
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  process.exitCode = errors.length === 0 ? 0 : 2
}

main().catch((error) => {
  process.stderr.write(`draft-release preflight failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exitCode = 1
})
