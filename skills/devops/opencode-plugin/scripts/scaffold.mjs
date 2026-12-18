#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { chmod, cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const skillRoot = dirname(dirname(fileURLToPath(import.meta.url)))

function fail(message) {
  console.error(`scaffold: ${message}`)
  process.exit(1)
}

function usage() {
  console.log(`Usage:
  scaffold.mjs <target> --name <name> [--server|--ui] [options]

Options:
  --server                 Server-only plugin (default)
  --ui                     Server + TUI + Desktop plugin
  --description <text>     Package description
  --author <name>          Author name (default: git config user.name)
  --opencode-version <x.y.z>  Skip resolving the latest stable version
  --contract <x.y>         Skip reading the host plugin contract
  -h, --help               Show this help`)
}

function defaultAuthor() {
  try {
    const name = execFileSync("git", ["config", "user.name"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    if (name !== "") return name
  } catch {
    // Fall back to a neutral placeholder outside a configured git checkout.
  }
  return "Your Name"
}

const args = process.argv.slice(2)
let target
let name
let description = "An OpenCode plugin."
let author
let mode = "server"
let opencodeVersion
let contractVersion

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === "--name") name = args[++index]
  else if (arg === "--description") description = args[++index]
  else if (arg === "--author") author = args[++index]
  else if (arg === "--opencode-version") opencodeVersion = args[++index]
  else if (arg === "--contract") contractVersion = args[++index]
  else if (arg === "--server") mode = "server"
  else if (arg === "--ui") mode = "ui"
  else if (arg === "--help" || arg === "-h") {
    usage()
    process.exit(0)
  } else if (arg.startsWith("--")) fail(`unknown option: ${arg}`)
  else if (!target) target = arg
  else fail(`unexpected argument: ${arg}`)
}

if (!target) {
  usage()
  process.exit(1)
}

const targetPath = resolve(target)
name ??= basename(targetPath)
if (!/^(?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) {
  fail(`invalid package name: ${name}`)
}

author ??= defaultAuthor()
const id = name.replace(/^@[^/]+\//, "").replace(/[._]/g, "-")
const title = id
  .split("-")
  .filter(Boolean)
  .map((part) => part[0].toUpperCase() + part.slice(1))
  .join(" ")

function normalizeVersion(value) {
  const version = String(value).trim().replace(/^v/, "")
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`invalid OpenCode version: ${value}`)
  return version
}

const OPENCODE_REPO = "anomalyco/opencode"
const RELEASE_TAG = /^(?:[A-Za-z0-9][A-Za-z0-9._-]*-)?v?(\d+\.\d+\.\d+)$/
const MAX_RELEASE_CANDIDATES = 10

function releaseVersion(tag) {
  const match = RELEASE_TAG.exec(String(tag).trim())
  return match === null ? undefined : match[1]
}

async function fetchPackageJson(tag) {
  const response = await fetch(
    `https://raw.githubusercontent.com/${OPENCODE_REPO}/${encodeURIComponent(tag)}/package.json`,
    {
      headers: { "User-Agent": "opencode-plugin-scaffold" },
      signal: AbortSignal.timeout(30_000),
    },
  )
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`package.json HTTP ${response.status} for ${tag}`)
  return await response.json()
}

async function releaseTags() {
  try {
    const output = execFileSync(
      "gh",
      [
        "api",
        `repos/${OPENCODE_REPO}/releases?per_page=100`,
        "--jq",
        '.[] | select((.draft | not) and (.prerelease | not)) | .tag_name',
      ],
      { encoding: "utf8" },
    )
    return output.split("\n").map((line) => line.trim()).filter(Boolean)
  } catch {
    // Fall through to the GitHub API.
  }

  const headers = { "User-Agent": "opencode-plugin-scaffold" }
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`https://api.github.com/repos/${OPENCODE_REPO}/releases?per_page=100`, {
    headers,
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const releases = await response.json()
  return releases
    .filter((release) => !release.draft && !release.prerelease)
    .map((release) => release.tag_name)
}

async function resolveOpencodeVersion() {
  if (opencodeVersion) return normalizeVersion(opencodeVersion)

  try {
    let tried = 0
    for (const tag of await releaseTags()) {
      const version = releaseVersion(tag)
      if (version === undefined) continue
      tried += 1
      if (tried > MAX_RELEASE_CANDIDATES) break
      const pkg = await fetchPackageJson(tag)
      if (pkg?.version === version) return version
    }
    throw new Error("no stable OpenCode release matched its package.json version")
  } catch (cause) {
    fail(
      `could not resolve the latest OpenCode version (${cause.message}). ` +
        "Pass --opencode-version <x.y.z>.",
    )
  }
}

async function resolveContract(version, explicit) {
  if (explicit) {
    if (!/^\d+\.\d+$/.test(explicit)) fail(`invalid host contract: ${explicit}`)
    return explicit
  }
  try {
    const response = await fetch(
      `https://raw.githubusercontent.com/${OPENCODE_REPO}/v${encodeURIComponent(version)}/packages/desktop/crates/opencode-plugin-spec/contract.json`,
      {
        headers: { "User-Agent": "opencode-plugin-scaffold" },
        signal: AbortSignal.timeout(30_000),
      },
    )
    if (!response.ok) throw new Error(`contract.json HTTP ${response.status} for v${version}`)
    const contract = await response.json()
    if (typeof contract?.contract !== "string" || !/^\d+\.\d+$/.test(contract.contract)) {
      throw new Error(`invalid host contract for v${version}`)
    }
    return contract.contract
  } catch (cause) {
    fail(`could not resolve the host contract (${cause.message}). Pass --contract <x.y>.`)
  }
}

if (existsSync(targetPath)) {
  const entries = await readdir(targetPath)
  if (entries.length > 0) fail(`target is not empty: ${targetPath}`)
} else {
  await mkdir(targetPath, { recursive: true })
}

const template = join(skillRoot, "assets", mode)
if (!existsSync(template)) fail(`missing template: ${template}`)
await cp(template, targetPath, { recursive: true })

await mkdir(join(targetPath, "scripts"), { recursive: true })
for (const file of ["host-bun.sh", "host-sdk.sh", "check-host.sh"]) {
  const destination = join(targetPath, "scripts", file)
  await cp(join(skillRoot, "assets", "scripts", file), destination)
  await chmod(destination, 0o755)
}
await cp(join(skillRoot, "assets", "opencode.json.example"), join(targetPath, "opencode.json.example"))

const version = await resolveOpencodeVersion()
const contract = await resolveContract(version, contractVersion)
const replacements = {
  __NAME__: name,
  __ID__: id,
  __TITLE__: title,
  __DESCRIPTION__: description,
  __AUTHOR__: author,
  __OPENCODE_VERSION__: version,
  __CONTRACT__: contract,
  __YEAR__: String(new Date().getFullYear()),
  __SLASH__: id,
}

async function replacePlaceholders(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      await replacePlaceholders(path)
      continue
    }
    const text = await readFile(path, "utf8")
    let next = text
    for (const [placeholder, value] of Object.entries(replacements)) {
      next = next.split(placeholder).join(value)
    }
    if (next !== text) await writeFile(path, next)
  }
}

await replacePlaceholders(targetPath)

console.log(`Created ${name} at ${targetPath}`)
console.log("")
console.log("Next steps:")
console.log(`  cd ${targetPath}`)
console.log("  bun install")
console.log("  bun run typecheck")
console.log("  bun test")
console.log("  bun run build")
if (mode === "ui") console.log("  bun run check:package")
console.log("")
console.log("Local test: copy opencode.json.example and point package at this directory.")
console.log("CI: load the node-ci skill, then apply the host steps from SKILL.md.")
