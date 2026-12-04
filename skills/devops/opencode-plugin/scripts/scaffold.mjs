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
  --author <name>          Author name (default: Hugo Batista)
  --opencode-version <x.y.z>  Skip resolving the latest stable version
  -h, --help               Show this help`)
}

const args = process.argv.slice(2)
let target
let name
let description = "An OpenCode plugin."
let author = "Hugo Batista"
let mode = "server"
let opencodeVersion

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === "--name") name = args[++index]
  else if (arg === "--description") description = args[++index]
  else if (arg === "--author") author = args[++index]
  else if (arg === "--opencode-version") opencodeVersion = args[++index]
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

async function resolveOpencodeVersion() {
  if (opencodeVersion) return normalizeVersion(opencodeVersion)

  try {
    const tag = execFileSync(
      "gh",
      ["api", "repos/sst/opencode/releases/latest", "--jq", ".tag_name"],
      { encoding: "utf8" },
    ).trim()
    return normalizeVersion(tag)
  } catch {
    // Fall through to the GitHub API.
  }

  try {
    const headers = { "User-Agent": "opencode-plugin-scaffold" }
    const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetch("https://api.github.com/repos/sst/opencode/releases/latest", {
      headers,
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    return normalizeVersion(data.tag_name)
  } catch (cause) {
    fail(
      `could not resolve the latest OpenCode version (${cause.message}). ` +
        "Pass --opencode-version <x.y.z>.",
    )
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
const replacements = {
  __NAME__: name,
  __ID__: id,
  __TITLE__: title,
  __DESCRIPTION__: description,
  __AUTHOR__: author,
  __OPENCODE_VERSION__: version,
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
