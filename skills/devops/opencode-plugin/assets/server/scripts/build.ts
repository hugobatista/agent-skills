// Build the server entrypoint with Bun and emit its declarations with tsc.
// @opencode/plugin is host-provided, so it stays external.
const result = await Bun.build({
  entrypoints: ["src/index.ts"],
  outdir: "dist",
  naming: "index.js",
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
  [process.execPath, "node_modules/typescript/lib/tsc.js", "-p", "tsconfig.build.json"],
  { stdio: ["ignore", "inherit", "inherit"] },
)
if (tsc.exitCode !== 0) {
  console.error("tsc declarations failed")
  process.exit(1)
}

console.log("built dist/index.js + dist/index.d.ts")

export {}
