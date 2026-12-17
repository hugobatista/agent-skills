// Build the server, TUI and RPC entries with Bun, then emit declarations.
// The Desktop GUI is a zero-build Psychoscript folder under gui/:
// gui/plugin.toml + gui/init.tsx ship as source and are not bundled here.
import solidPlugin from "@opentui/solid/bun-plugin"

const result = await Bun.build({
  entrypoints: ["src/index.ts", "src/rpc.ts", "src/tui.tsx"],
  outdir: "dist",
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
  [process.execPath, "node_modules/typescript/lib/tsc.js", "-p", "tsconfig.build.json"],
  { stdio: ["ignore", "inherit", "inherit"] },
)
if (tsc.exitCode !== 0) {
  console.error("tsc declarations failed")
  process.exit(1)
}

console.log("built dist/index.js, dist/rpc.js, dist/tui.js and declarations; gui/ ships as source")
