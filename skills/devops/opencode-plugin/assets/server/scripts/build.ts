// Build the server entrypoint with Bun and emit its declarations with tsc.
// @opencode/plugin is host-provided, so it stays external.
import { existsSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const dist = join(root, "dist")
const staging = join(root, ".dist-build")
const previous = join(root, ".dist-old")

if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)
rmSync(staging, { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: ["server/index.ts"],
  outdir: staging,
  naming: "server/index.js",
  target: "bun",
  format: "esm",
  sourcemap: "external",
  external: ["@opencode/plugin"],
})

for (const log of result.logs) {
  if (log.level === "error") console.error(log.message)
}
if (!result.success) {
  console.error("bun build failed")
  process.exit(1)
}

const tsc = Bun.spawnSync(
  [process.execPath, join(root, "node_modules/typescript/lib/tsc.js"), "-p", "tsconfig.build.json", "--outDir", staging],
  { cwd: root, stdio: ["ignore", "inherit", "inherit"] },
)
if (tsc.exitCode !== 0) {
  console.error("tsc declarations failed")
  process.exit(1)
}

rmSync(previous, { recursive: true, force: true })
try {
  if (existsSync(dist)) renameSync(dist, previous)
  renameSync(staging, dist)
} catch (error) {
  if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)
  console.error(`could not replace dist: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
rmSync(previous, { recursive: true, force: true })

console.log("built dist/server/index.js + dist/server/index.d.ts")
export {}
