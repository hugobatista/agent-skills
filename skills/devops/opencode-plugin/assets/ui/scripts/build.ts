// Build the server, TUI and RPC entries with Bun, then emit declarations.
// The Desktop GUI is a zero-build Psychoscript folder under gui/:
// gui/plugin.toml + gui/init.tsx ship as source and are not bundled here.
import solidPlugin from "@opentui/solid/bun-plugin"
import { existsSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const dist = join(root, "dist")
const staging = join(root, ".dist-build")
const previous = join(root, ".dist-old")

// A build killed between the two renames leaves the previous tree here.
if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)
rmSync(staging, { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: ["server/index.ts", "server/rpc.ts", "tui/tui.tsx"],
  outdir: staging,
  target: "bun",
  format: "esm",
  sourcemap: "external",
  plugins: [solidPlugin],
  // Host-provided modules stay external.
  external: [
    "@opencode/plugin",
    "@opencode/plugin/rpc",
    "@opencode/plugin/tui",
    "@opencode/plugin/tui/context",
    "@opencode/theme",
    "@opentui/core",
    "@opentui/solid",
    "solid-js",
  ],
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

// Swap the complete staging tree into place so a running service never sees
// missing entrypoints while the build is in progress.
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

console.log("built dist/server/index.js, dist/server/rpc.js, dist/tui/tui.js and declarations; gui/ ships as source")
