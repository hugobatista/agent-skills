/**
 * Package smoke check, run after `bun run build`.
 * Verifies every export resolves, the Psychoscript GUI folder ships, its
 * plugin.toml matches the package, and no legacy Electron bundle is included.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version?: string
  files?: string[]
  exports?: Record<string, unknown>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

function fail(message: string): never {
  console.error(`check:package FAIL ${message}`)
  process.exit(1)
}

function fileOf(entry: unknown): string | undefined {
  if (typeof entry === "string") return entry
  if (entry !== null && typeof entry === "object") {
    const record = entry as Record<string, unknown>
    for (const key of ["import", "default", "types"]) {
      const value = record[key]
      if (typeof value === "string") return value
    }
  }
  return undefined
}

for (const [name, entry] of Object.entries(pkg.exports ?? {})) {
  const file = fileOf(entry)
  if (file === undefined) fail(`export ${name} has no file`)
  if (!existsSync(join(root, file))) fail(`export ${name} points at missing ${file}`)
}

for (const file of [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/rpc.js",
  "dist/rpc.d.ts",
  "dist/tui.js",
  "dist/tui.d.ts",
]) {
  if (!existsSync(join(root, file))) fail(`missing ${file}`)
}

if (pkg.exports?.["./gui-experimental"] !== "./gui/plugin.toml") {
  fail(
    `./gui-experimental must point at ./gui/plugin.toml (got ${JSON.stringify(pkg.exports?.["./gui-experimental"])})`,
  )
}
if (!pkg.files?.includes("gui")) fail("files must include gui")
if (existsSync(join(root, "dist", "gui-experimental.cjs"))) {
  fail("legacy dist/gui-experimental.cjs must not be built or published")
}

for (const file of ["plugin.toml", "init.tsx", "tsconfig.json"]) {
  if (!existsSync(join(root, "gui", file))) fail(`missing gui/${file}`)
}

const toml = readFileSync(join(root, "gui", "plugin.toml"), "utf8")
const field = (name: string) =>
  new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m").exec(toml)?.[1]
const id = field("id")
const version = field("version")
const contract = field("contract")
const entry = field("entry")

if (id === undefined || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) {
  fail(`invalid plugin.toml id: ${id}`)
}
if (version === undefined || version !== pkg.version) {
  fail(`plugin.toml version ${version ?? "missing"} must match package.json ${pkg.version}`)
}
if (contract === undefined || !/^\d+\.\d+$/.test(contract)) {
  fail(`invalid plugin.toml contract: ${contract}`)
}
if (entry === undefined || !existsSync(join(root, "gui", entry))) {
  fail(`plugin.toml entry is missing: ${entry}`)
}
if (!/^capabilities\s*=\s*\[[^\]]*"server-write"/m.test(toml)) {
  fail('plugin.toml must declare capabilities = ["server-write"] for Server.RpcAsync')
}

for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
  for (const name of Object.keys(deps ?? {})) {
    if (name === "vite" || name === "vite-plugin-solid" || name === "@opencode/plugin/gui") {
      fail(`${name} is not part of the 2.6 Psychoscript GUI`)
    }
  }
}

console.log(
  `check:package ok · ${Object.keys(pkg.exports ?? {}).length} exports · gui plugin.toml v${version} (contract ${contract})`,
)
