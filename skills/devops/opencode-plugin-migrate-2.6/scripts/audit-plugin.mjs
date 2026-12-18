#!/usr/bin/env node
/**
 * Read-only audit for an OpenCode plugin that still ships the legacy 2.5
 * Solid/Vite Desktop GUI. It prints a migration report and never writes to the
 * plugin repository.
 *
 * Usage:
 *   node audit-plugin.mjs [plugin-dir] [--json] [--fail-on-blockers]
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, extname, join, relative, resolve, sep } from "node:path"

const SKIP_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  ".dist-build",
  ".dist-old",
  "release-assets",
  "coverage",
  ".codegraph",
  ".turbo",
  ".next",
])
const SCRIPT_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"])
const RESOLVE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]
const MAX_FILE_BYTES = 512 * 1024

const args = process.argv.slice(2)
let target = ""
let asJson = false
let failOnBlockers = false
for (const arg of args) {
  if (arg === "--json") asJson = true
  else if (arg === "--fail-on-blockers") failOnBlockers = true
  else if (arg === "--help" || arg === "-h") {
    console.log("Usage: node audit-plugin.mjs [plugin-dir] [--json] [--fail-on-blockers]")
    process.exit(0)
  } else if (arg.startsWith("-")) {
    console.error(`audit-plugin: unknown option: ${arg}`)
    process.exit(2)
  } else if (target === "") target = arg
  else {
    console.error(`audit-plugin: unexpected argument: ${arg}`)
    process.exit(2)
  }
}

const root = resolve(target === "" ? process.cwd() : target)
if (!existsSync(root) || !statSync(root).isDirectory()) {
  console.error(`audit-plugin: not a directory: ${root}`)
  process.exit(2)
}
const pkgPath = join(root, "package.json")
if (!existsSync(pkgPath)) {
  console.error(`audit-plugin: package.json not found in ${root}`)
  process.exit(2)
}

function fail(message) {
  console.error(`audit-plugin: ${message}`)
  process.exit(2)
}

function toPosix(path) {
  return path.split(sep).join("/")
}

function readText(rel) {
  const full = join(root, rel)
  try {
    if (statSync(full).size > MAX_FILE_BYTES) return ""
    return readFileSync(full, "utf8")
  } catch {
    return ""
  }
}

function walk(dir = root, prefix = "", depth = 0) {
  if (depth > 10) return []
  const out = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue
      out.push(...walk(join(dir, entry.name), rel, depth + 1))
    } else if (entry.isFile()) {
      out.push(rel)
    }
  }
  return out
}

let pkg
try {
  pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
} catch (error) {
  fail(`invalid package.json: ${error instanceof Error ? error.message : String(error)}`)
}

const files = walk().sort()
const fileSet = new Set(files)
const sourceFiles = files.filter((file) => {
  if (file.endsWith(".d.ts")) return false
  if (/(^|\/)vite\.config\.(?:ts|js|mjs|cjs)$/.test(file)) return false
  return SCRIPT_EXTS.has(extname(file)) && !file.startsWith("test/") && !file.startsWith("tests/") && !file.startsWith("scripts/")
})
const cache = new Map()
function textOf(rel) {
  if (!cache.has(rel)) cache.set(rel, readText(rel))
  return cache.get(rel)
}

function lineOf(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

function stripScriptComments(text) {
  let out = ""
  let quote = ""
  let escaped = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const next = text[i + 1]
    if (quote !== "") {
      out += ch
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === quote) quote = ""
      continue
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch
      out += ch
      continue
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1
      out += "\n"
      continue
    }
    if (ch === "/" && next === "*") {
      i += 2
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1
      i += 1
      continue
    }
    out += ch
  }
  return out
}

function matchEvidence(rel, regex) {
  const text = textOf(rel)
  const out = []
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`
  const global = new RegExp(regex.source, flags)
  for (const match of text.matchAll(global)) {
    out.push({ file: rel, line: lineOf(text, match.index ?? 0), match: match[0].trim().slice(0, 160) })
    if (out.length >= 12) break
  }
  return out
}

function specifiersOf(text) {
  const out = new Set()
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bexport\s+\*\s+from\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) out.add(match[1])
  }
  return [...out]
}

function valueSpecifiersOf(text) {
  const withoutTypes = text
    .replace(/\b(?:import|export)\s+type\s+[\s\S]*?from\s*["'][^"']+["']/g, "")
    .replace(/([<,|&])\s*import\s*\(\s*["'][^"']+["']\s*\)\s*\.\s*[A-Za-z_$][\w$]*/g, "$1")
  return specifiersOf(withoutTypes)
}

function resolveLocal(fromRel, spec) {
  if (!spec.startsWith(".")) return undefined
  const base = toPosix(relative(root, resolve(root, dirname(fromRel), spec)))
  if (base.startsWith("..")) return undefined
  if (fileSet.has(base)) return base
  for (const ext of RESOLVE_EXTS) {
    if (fileSet.has(base + ext)) return base + ext
  }
  for (const ext of RESOLVE_EXTS) {
    const index = `${base}/index${ext}`
    if (fileSet.has(index)) return index
  }
  return undefined
}

function externalSpecifiers(rel) {
  return specifiersOf(textOf(rel)).filter((spec) => !spec.startsWith(".") && !spec.startsWith("#") && !spec.startsWith("/"))
}

function exportTarget(entry) {
  if (typeof entry === "string") return entry
  if (entry !== null && typeof entry === "object") {
    for (const key of ["import", "default", "types", "node", "browser"]) {
      if (entry[key] !== undefined) {
        const found = exportTarget(entry[key])
        if (found !== undefined) return found
      }
    }
    for (const value of Object.values(entry)) {
      const found = exportTarget(value)
      if (found !== undefined) return found
    }
  }
  return undefined
}

const exportsMap = pkg.exports && typeof pkg.exports === "object" ? pkg.exports : {}
const guiExport = exportTarget(exportsMap["./gui-experimental"])
const parts = {
  server: exportTarget(exportsMap["."]) ?? exportTarget(exportsMap["./server"]),
  tui: exportTarget(exportsMap["./tui"]),
  rpc: exportTarget(exportsMap["./rpc"]),
  gui: guiExport,
}
const dependencies = new Set()
for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
  for (const name of Object.keys(pkg[section] ?? {})) dependencies.add(name)
}
const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {}
const engines = pkg.engines && typeof pkg.engines === "object" ? pkg.engines : {}
const pluginTomlFiles = [...fileSet].filter((file) => file === "plugin.toml" || file.endsWith("/plugin.toml"))
const manifestDirs = pluginTomlFiles
  .map((file) => (file === "plugin.toml" ? "" : file.slice(0, -"/plugin.toml".length)))
  .filter((dir) => dir !== "")
function inManifestDir(rel) {
  return manifestDirs.some((dir) => rel === dir || rel.startsWith(`${dir}/`))
}
const existingPsychoscript = pluginTomlFiles.length > 0 && guiExport !== undefined && guiExport.endsWith("plugin.toml")

// --- Legacy GUI detection -------------------------------------------------
const legacyGuiGraph = new Set()
const legacySeeds = new Set()
for (const rel of sourceFiles) {
  const text = textOf(rel)
  if (text.includes("@opencode/plugin/gui")) legacySeeds.add(rel)
  if (
    !inManifestDir(rel) &&
    (rel === "src/gui.tsx" || rel.startsWith("src/gui/") || rel === "gui.tsx" || rel.startsWith("gui/"))
  ) {
    legacySeeds.add(rel)
  }
  if (/\b(usePlugin|createLatest|createKeyed|usePanel|MountedSession|SessionScreen)\b/.test(text)) legacySeeds.add(rel)
}
function collectGuiDeps(rel, seen) {
  if (seen.has(rel)) return
  const full = join(root, rel)
  if (!existsSync(full)) return
  if (rel.endsWith(".css") || SCRIPT_EXTS.has(extname(rel)) || rel.endsWith(".json")) {
    seen.add(rel)
    legacyGuiGraph.add(rel)
  }
  if (!SCRIPT_EXTS.has(extname(rel))) return
  for (const spec of valueSpecifiersOf(textOf(rel))) {
    const local = resolveLocal(rel, spec)
    if (local !== undefined) collectGuiDeps(local, seen)
    else if (spec.endsWith(".css")) {
      const cssRel = toPosix(relative(root, resolve(root, dirname(rel), spec.split("?")[0])))
      if (fileSet.has(cssRel)) legacyGuiGraph.add(cssRel)
    }
  }
}
const seenGui = new Set()
for (const seed of legacySeeds) collectGuiDeps(seed, seenGui)
for (const rel of files) {
  if (rel.startsWith("src/gui/") && !inManifestDir(rel)) {
    // Styles, assets and local helpers inside a legacy GUI folder belong to it.
    if (rel.endsWith(".css") || SCRIPT_EXTS.has(extname(rel)) || rel.match(/\/i18n\//)) legacyGuiGraph.add(rel)
  }
}
function looksLikeGuiOwned(rel) {
  if (rel.endsWith(".css")) return true
  if (
    !inManifestDir(rel) &&
    (rel === "src/gui.tsx" || rel.startsWith("src/gui/") || rel === "gui.tsx" || rel.startsWith("gui/"))
  ) {
    return true
  }
  if (!SCRIPT_EXTS.has(extname(rel))) return false
  const text = textOf(rel)
  return (
    text.includes("@opencode/plugin/gui") ||
    /\bfrom\s+["']solid-js(?:\/[^"']*)?["']/.test(text) ||
    /\bfrom\s+["']effect["']/.test(text) ||
    /\b(usePlugin|usePanel|createSignal|createEffect|createMemo|createLatest|createKeyed|onCleanup|MountedSession|SessionScreen)\b/.test(text) ||
    /\b(?:ctx|plugin)\.add\s*\(/.test(text) ||
    /\b(?:SettingsPage|TitlebarItem|MenuItem)\b/.test(text)
  )
}
const legacyGuiFiles = new Set([...legacyGuiGraph].filter(looksLikeGuiOwned))
const guiFileList = [...legacyGuiFiles].sort()
const guiScripts = guiFileList.filter((file) => SCRIPT_EXTS.has(extname(file)) && !file.endsWith(".d.ts"))

// --- Surfaces --------------------------------------------------------------
const SURFACES = {
  settingsPage: /\b(SettingsPage|AddSettingsPage)\b/,
  command: /\b(Command|AddCommand)\b/,
  panel: /\b(Panel|AddPanel)\b/,
  slot: /\b(Slot|AddSlot)\b/,
  menuItem: /\b(MenuItem|AddMenuItem)\b/,
  titlebarItem: /\b(TitlebarItem|AddTitlebarItem)\b/,
  styleCss: /(?:from\s+["'][^"']+\.css|\.css\?inline|\bStyle\b|ctx\.add\(Style)/,
  store: /\b(Store\.(?:global|Value|SessionValue)|stores\s*:)/,
  icons: /(?:\bicons\s*:|\?raw\b)/,
  i18n: /\bi18n\s*:/,
  dialogs: /\b(dialogs\.|ctx\.ui\.dialog|Dialog\.)/,
  toast: /\b(toast\.show|Toast\.|ctx\.ui\.toast)/,
  system: /\b(system\.(?:copy|reveal|openExternal)|desktop\.reveal)/,
  slotsWindow: /(?:session\.header|window\.bottom|session\.panel|titlebar)/,
  panelTabs: /\b(PanelTab|list\s*:\s*\(|mobile\s*:)/,
}
const surfaces = {}
for (const [name, regex] of Object.entries(SURFACES)) {
  const evidence = []
  for (const rel of guiScripts) evidence.push(...matchEvidence(rel, regex))
  if (evidence.length > 0) surfaces[name] = evidence
}

// --- Portability blockers and adaptations ---------------------------------
const blockers = []
const adaptations = []
function add(list, kind, evidence) {
  if (evidence.length === 0) return
  list.push({ kind, count: evidence.length, evidence })
}

const DOM_API = /(?:\bdocument\.(?:querySelector(?:All)?|getElementById|createElement|body|documentElement|addEventListener|fonts)\b|\bwindow\.(?:location|history|addEventListener|dispatchEvent|setTimeout|clearTimeout|setInterval|clearInterval|requestAnimationFrame|innerWidth|innerHeight|getComputedStyle|matchMedia)\b|\b(?:HTMLElement|MutationObserver|ResizeObserver|IntersectionObserver|CSSStyleSheet|PopStateEvent|WheelEvent|KeyboardEvent|MouseEvent)\b|\b(?:querySelector(?:All)?|getElementById)\s*\(|\bhistory\.(?:pushState|replaceState|back|forward)\b|\brequestAnimationFrame\s*\(|\bgetComputedStyle\s*\()/g
const DOM_MARKUP = /<(div|span|pre|input|textarea|label|img|a|ul|ol|li|p|section|article|header|footer|main|nav|table|thead|tbody|tr|td|th|svg|canvas|iframe|style)\b/g
const HOST_CSS_SELECTOR = /(?:\[data-component\s*=\s*["'](?:settings-row|settings-list|settings-section|settings-page|select-v2|tab|titlebar|session-[^"']*|tooltip|button|input|dialog)[^"']*["']|\[data-slot\s*=\s*["'](?:settings-row[^"']*|session-[^"']*|titlebar[^"']*|app-[^"']*)[^"']*["']|:has\s*\()/g
const INTL_API = /\b(?:globalThis\.)?Intl\s*(?:\.|\[)/g

for (const rel of guiScripts) {
  add(blockers, "dom-api", matchEvidence(rel, DOM_API))
  if (rel.endsWith(".tsx") || rel.endsWith(".jsx")) add(adaptations, "dom-markup", matchEvidence(rel, DOM_MARKUP))
}
for (const rel of legacyGuiGraph) {
  if (!SCRIPT_EXTS.has(extname(rel)) || rel.endsWith(".d.ts")) continue
  add(adaptations, "intl-api", matchEvidence(rel, INTL_API))
}
const cssFiles = guiFileList.filter((file) => file.endsWith(".css"))
for (const rel of cssFiles) add(blockers, "css-host-selector", matchEvidence(rel, HOST_CSS_SELECTOR))
for (const rel of guiScripts) {
  const text = textOf(rel)
  if (/\bStyle\b/.test(text) || /\.css["']/.test(text)) {
    add(blockers, "css-host-selector", matchEvidence(rel, HOST_CSS_SELECTOR))
  }
}
const effectEvidence = []
for (const rel of guiScripts) {
  if (/from\s+["']effect["']/.test(textOf(rel)) || /\bStore\.global\s*\(/.test(textOf(rel))) {
    effectEvidence.push(...matchEvidence(rel, /(?:from\s+["']effect["']|Store\.global\s*\(|Schema\.)/g))
  }
}
add(blockers, "effect-schema-store", effectEvidence)

for (const rel of guiScripts) {
  add(adaptations, "legacy-gui-sdk", matchEvidence(rel, /@opencode\/plugin\/gui/g))
  add(adaptations, "solid-js", matchEvidence(rel, /from\s+["']solid-js(?:\/[^"']*)?["']/g))
  add(adaptations, "opencode-client", matchEvidence(rel, /@opencode\/client|\b(?:ctx|plugin|session)\.client\b|\bserver\.client\b|\bclient\.(?:rpc|model|events)\b/g))
  add(adaptations, "legacy-ui-controls", matchEvidence(rel, /\b(?:ctx\.ui\.|usePlugin\(\)\.ui|ctx\.dialogs\.|ctx\.toast\.|ctx\.system\.|ctx\.desktop\.)/g))
  add(adaptations, "manual-version", matchEvidence(rel, /\bPLUGIN_VERSION\b/g))
}
for (const rel of guiFileList) {
  if (rel.endsWith(".css")) add(adaptations, "legacy-css-file", [{ file: rel, line: 1, match: "CSS file imported by the legacy GUI" }])
}
for (const rel of guiScripts) {
  if (/\?raw\b/.test(textOf(rel)) || /icons\s*:/.test(textOf(rel))) {
    adaptations.push({ kind: "legacy-icons", count: 1, evidence: [{ file: rel, line: 1, match: "icons or raw asset import" }] })
  }
  if (/\/i18n\/|\.json["']/.test(textOf(rel))) {
    // i18n is reported only when a GUI-side i18n object exists.
    if (/i18n\s*:|from\s+["'][^"']*i18n/.test(textOf(rel))) {
      adaptations.push({ kind: "legacy-i18n", count: 1, evidence: [{ file: rel, line: 1, match: "GUI i18n catalog" }] })
    }
  }
}
function dedupe(list) {
  const byKind = new Map()
  for (const item of list) {
    if (item.evidence.length === 0 && item.count === 0) continue
    const current = byKind.get(item.kind) ?? { kind: item.kind, count: 0, evidence: [] }
    current.count += item.count
    const seen = new Set(current.evidence.map((e) => `${e.file}:${e.line}:${e.match}`))
    for (const e of item.evidence) {
      const key = `${e.file}:${e.line}:${e.match}`
      if (!seen.has(key) && current.evidence.length < 30) {
        seen.add(key)
        current.evidence.push(e)
      }
    }
    byKind.set(item.kind, current)
  }
  return [...byKind.values()]
}
const blockerList = dedupe(blockers)
const adaptationList = dedupe(adaptations)

// --- Shared pure modules reachable from the legacy GUI ---------------------
const importedBy = new Map()
for (const rel of sourceFiles) {
  for (const spec of specifiersOf(textOf(rel))) {
    const local = resolveLocal(rel, spec)
    if (local === undefined) continue
    if (!importedBy.has(local)) importedBy.set(local, new Set())
    importedBy.get(local).add(rel)
  }
}
const sharedPure = []
for (const rel of [...legacyGuiGraph].sort()) {
  if (legacyGuiFiles.has(rel)) continue
  if (!SCRIPT_EXTS.has(extname(rel)) || rel.endsWith(".tsx") || rel.endsWith(".jsx")) continue
  const specs = specifiersOf(textOf(rel))
  const external = specs.filter((spec) => !spec.startsWith(".") && !spec.startsWith("#"))
  const unresolvedOrOutside = specs
    .filter((spec) => spec.startsWith("."))
    .some((spec) => resolveLocal(rel, spec) === undefined && !spec.endsWith(".css"))
  const usesGlobals = /\b(?:process\.env|Bun\.|require\s*\(|document\.|window\.(?:location|history|addEventListener|dispatchEvent|innerWidth|innerHeight|requestAnimationFrame|getComputedStyle)|HTMLElement|ResizeObserver|MutationObserver|Intl\.)\b/.test(textOf(rel))
  const importsPackageJson = specs.some((spec) => spec.endsWith("package.json"))
  if (external.length === 0 && !unresolvedOrOutside && !usesGlobals && !importsPackageJson) {
    const others = [...(importedBy.get(rel) ?? [])].filter((user) => !legacyGuiFiles.has(user) && !legacyGuiGraph.has(user))
    sharedPure.push({ file: rel, importedByGui: true, importedOutsideGui: others.length > 0, importedBy: [...(importedBy.get(rel) ?? [])].sort() })
  }
}

// --- RPC / settings / debug / version -------------------------------------
const rpcDefinitions = []
const allSourceText = sourceFiles.map((rel) => ({ rel, text: textOf(rel) }))
for (const { rel, text } of allSourceText) {
  for (const match of text.matchAll(/\bRpc\.define\s*\(/g)) {
    const windowText = text.slice(match.index ?? 0, (match.index ?? 0) + 1500)
    const idMatch = windowText.match(/\bid\s*:\s*["'`]([^"'`]+)["'`]/)
    rpcDefinitions.push({ file: rel, line: lineOf(text, match.index ?? 0), id: idMatch?.[1] })
  }
}
const rpcIds = [...new Set(rpcDefinitions.map((item) => item.id).filter(Boolean))].sort()
const storageUses = []
for (const { rel, text } of allSourceText) {
  if (/ctx\.storage\b/.test(text)) storageUses.push(rel)
}
const hasSettingsRpc = rpcIds.some((id) => /settings/i.test(id)) || storageUses.length > 0
function localImportClosure(entryRel) {
  const seen = new Set()
  const visit = (rel) => {
    if (seen.has(rel)) return
    seen.add(rel)
    for (const spec of specifiersOf(textOf(rel))) {
      const local = resolveLocal(rel, spec)
      if (local !== undefined) visit(local)
    }
  }
  visit(entryRel)
  return [...seen]
}
function hasVersionMethod(text) {
  const code = stripScriptComments(text)
  return /\bversion\s*:\s*(?:async\s*)?\(/.test(code) || /\bversion\s*:\s*\{\s*(?:input|output)/.test(code)
}
const rpcSourceFiles = [...new Set(rpcDefinitions.map((item) => item.file))]
const hasVersionRpc =
  rpcIds.some((id) => /version/i.test(id)) ||
  rpcSourceFiles.some((rel) => localImportClosure(rel).some((file) => hasVersionMethod(textOf(file))))
const versionFiles = sourceFiles.filter((rel) => /from\s+["']\.\.?\/package\.json["']/.test(textOf(rel)))
const debugFiles = sourceFiles.filter((rel) => /debug/i.test(rel) || /\bdebug\b/.test(textOf(rel)))

// --- Legacy packaging/build flags ------------------------------------------
const legacyDeps = [...dependencies].filter((name) => ["@opencode/plugin/gui", "vite", "vite-plugin-solid"].includes(name)).sort()
const legacyFiles = [
  ...files.filter((rel) => /(^|\/)vite\.config\.(?:ts|js|mjs|cjs)$/.test(rel)),
  ...files.filter((rel) => rel === "tsconfig.gui.json"),
  ...files.filter((rel) => /(^|\/)gui-experimental\.(?:cjs|js)$/.test(rel)),
  ...files.filter((rel) => /\.css$/.test(rel) && legacyGuiFiles.has(rel)),
]
if (existsSync(join(root, "dist", "gui-experimental.cjs"))) legacyFiles.push("dist/gui-experimental.cjs")
const legacyScripts = Object.entries(scripts).filter(([name, command]) => /vite|build:gui|dev:gui/i.test(`${name} ${command}`))
const exportIsLegacy = guiExport !== undefined && !guiExport.endsWith("plugin.toml")
const legacyDetected =
  legacySeeds.size > 0 ||
  legacyDeps.length > 0 ||
  legacyFiles.length > 0 ||
  legacyScripts.length > 0 ||
  exportIsLegacy
const customScripts = Object.entries(scripts).filter(([name]) => !["test", "typecheck", "build", "prepublishOnly", "check:package", "check:tarball", "check:host"].includes(name))

const report = {
  root,
  package: {
    name: typeof pkg.name === "string" ? pkg.name : undefined,
    version: typeof pkg.version === "string" ? pkg.version : undefined,
    engines,
    files: Array.isArray(pkg.files) ? pkg.files : undefined,
    scripts,
    dependencies: [...dependencies].sort(),
  },
  parts,
  existingPsychoscript,
  migrated: existingPsychoscript && !legacyDetected,
  legacyDetected,
  legacy: {
    sdkDependencies: legacyDeps,
    exportTarget: guiExport,
    exportIsLegacy,
    files: legacyFiles,
    scripts: legacyScripts.map(([name, command]) => ({ name, command })),
    guiFiles: guiFileList,
    guiScripts,
  },
  surfaces,
  blockers: blockerList,
  adaptations: adaptationList,
  sharedPure,
  rpc: {
    definitions: rpcDefinitions,
    ids: rpcIds,
    hasSettings: hasSettingsRpc,
    hasVersion: hasVersionRpc,
    storageUsers: storageUses,
  },
  versionFiles,
  debugFiles,
  customScripts: customScripts.map(([name, command]) => ({ name, command })),
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  const out = []
  out.push(`OpenCode 2.5 → 2.6 migration audit`)
  out.push(`Repository: ${root}`)
  out.push(`Package: ${report.package.name ?? "(unknown)"}@${report.package.version ?? "?"}`)
  out.push(`engines.opencode: ${engines.opencode ?? "(none)"}`)
  out.push(`Parts: ${Object.entries(parts).map(([key, value]) => `${key}=${value ?? "—"}`).join(" · ")}`)
  out.push(`Legacy Desktop GUI detected: ${legacyDetected ? "yes" : "no"}`)
  if (existingPsychoscript && legacyDetected) out.push("Psychoscript plugin.toml present alongside legacy GUI artifacts — check for partial migration.")
  else if (existingPsychoscript) out.push("Psychoscript plugin.toml present — already migrated; no legacy Desktop GUI detected.")
  out.push("")
  if (legacyDetected) {
    out.push("Legacy GUI evidence")
    if (legacyDeps.length) out.push(`  dependencies: ${legacyDeps.join(", ")}`)
    if (exportIsLegacy) out.push(`  ./gui-experimental target: ${guiExport}`)
    for (const file of legacyFiles) out.push(`  file: ${file}`)
    for (const script of legacyScripts) out.push(`  script: ${script[0]} → ${script[1]}`)
    if (guiFileList.length) out.push(`  GUI files (${guiFileList.length}): ${guiFileList.slice(0, 12).join(", ")}${guiFileList.length > 12 ? ", …" : ""}`)
    const surfaceNames = Object.keys(surfaces)
    out.push(`  surfaces: ${surfaceNames.length ? surfaceNames.join(", ") : "(none detected)"}`)
    out.push("")
  }
  if (blockerList.length > 0) {
    out.push("PORTABILITY GATE — review before migrating")
    for (const blocker of blockerList) {
      out.push(`  BLOCKER ${blocker.kind}: ${blocker.count} occurrence(s)`)
      for (const item of blocker.evidence.slice(0, 6)) {
        out.push(`    ${item.file}:${item.line}: ${item.match}`)
      }
      if (blocker.evidence.length > 6) out.push(`    … ${blocker.evidence.length - 6} more`)
    }
    out.push("")
  } else {
    out.push("Portability gate: no automatic blockers detected.")
    out.push("")
  }
  if (adaptationList.length > 0) {
    out.push("Adaptations required")
    for (const item of adaptationList) out.push(`  ${item.kind}: ${item.count} occurrence(s)`)
    out.push("")
  }
  if (sharedPure.length > 0) {
    out.push("Pure local modules reachable from the legacy GUI (candidates for a shared kernel)")
    for (const item of sharedPure) {
      out.push(`  ${item.file}${item.importedOutsideGui ? "  [also imported outside GUI]" : ""}`)
    }
    out.push("")
  } else {
    out.push("Shared pure modules: none detected in the legacy GUI import graph.")
    out.push("")
  }
  out.push("Contracts, settings and version")
  out.push(`  RPC ids: ${rpcIds.length ? rpcIds.join(", ") : "(none detected)"}`)
  out.push(`  settings/storage: ${hasSettingsRpc ? "present" : "not detected"}`)
  out.push(`  version RPC: ${hasVersionRpc ? "present" : "not detected"}`)
  out.push(`  direct package.json version imports: ${versionFiles.length ? versionFiles.join(", ") : "(none)"}`)
  if (report.package.scripts && report.customScripts.length > 0) {
    out.push("")
    out.push("Custom scripts/assets to preserve (inspect build files before editing)")
    for (const item of report.customScripts) out.push(`  ${item.name}: ${item.command}`)
  }
  out.push("")
  out.push(
    blockerList.length > 0
      ? "Next step: stop and review the blockers with the user before changing code."
      : existingPsychoscript && !legacyDetected
        ? "Next step: already migrated; run verify-migration.mjs and keep the plugin checks green."
        : "Next step: define the GUI layout and shared-code strategy, then migrate.",
  )
  console.log(out.join("\n"))
}

if (failOnBlockers && blockerList.length > 0) process.exit(3)
