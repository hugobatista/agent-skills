#!/usr/bin/env node
/**
 * Read-only verifier for a plugin migrated from OpenCode 2.5 to 2.6
 * Psychoscript Desktop GUI. It checks package metadata, the plugin manifest,
 * the GUI folder, forbidden imports/APIs, locales, icons, tsconfig and the
 * shared pure library when present.
 *
 * Usage:
 *   node verify-migration.mjs [plugin-dir] [--json] [--gui-dir <dir>] [--shared-dir <dir>]
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, extname, join, relative, resolve, sep } from "node:path"

const args = process.argv.slice(2)
let target = ""
let asJson = false
let explicitGuiDir
let explicitSharedDir
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === "--json") asJson = true
  else if (arg === "--gui-dir") explicitGuiDir = args[++i]
  else if (arg === "--shared-dir") explicitSharedDir = args[++i]
  else if (arg === "--help" || arg === "-h") {
    console.log("Usage: node verify-migration.mjs [plugin-dir] [--json] [--gui-dir <dir>] [--shared-dir <dir>]")
    process.exit(0)
  } else if (arg.startsWith("-")) {
    console.error(`verify-migration: unknown option: ${arg}`)
    process.exit(2)
  } else if (target === "") target = arg
  else {
    console.error(`verify-migration: unexpected argument: ${arg}`)
    process.exit(2)
  }
}

const root = resolve(target === "" ? process.cwd() : target)
if (!existsSync(root) || !statSync(root).isDirectory()) {
  console.error(`verify-migration: not a directory: ${root}`)
  process.exit(2)
}
const pkgPath = join(root, "package.json")
if (!existsSync(pkgPath)) {
  console.error(`verify-migration: package.json not found in ${root}`)
  process.exit(2)
}
let pkg
try {
  pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
} catch (error) {
  console.error(`verify-migration: invalid package.json: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

const checks = []
function pass(code, message, file) {
  checks.push({ status: "pass", code, message, ...(file ? { file } : {}) })
}
function fail(code, message, file) {
  checks.push({ status: "fail", code, message, ...(file ? { file } : {}) })
}
function warn(code, message, file) {
  checks.push({ status: "warn", code, message, ...(file ? { file } : {}) })
}

const SKIP_DIRS = new Set([".git", ".hg", ".svn", "node_modules", "dist", ".dist-build", ".dist-old", "release-assets", "coverage", ".codegraph"])
const SCRIPT_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"])
const RESOLVE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"]

function toPosix(path) {
  return path.split(sep).join("/")
}
function walk(dir = root, prefix = "", depth = 0, skip = SKIP_DIRS) {
  if (depth > 12) return []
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
      if (entry.name.startsWith(".") || skip.has(entry.name)) continue
      out.push(...walk(join(dir, entry.name), rel, depth + 1, skip))
    } else if (entry.isFile()) {
      out.push(rel)
    }
  }
  return out
}
function readText(rel) {
  try {
    const full = join(root, rel)
    if (statSync(full).size > 1024 * 1024) return ""
    return readFileSync(full, "utf8")
  } catch {
    return ""
  }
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
function lineOf(text, index) {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
function matchClosing(text, start, open, close) {
  let depth = 0
  let quote = ""
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== "") {
      if (ch === "\\") {
        i += 1
        continue
      }
      if (ch === quote) quote = ""
      continue
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch
      continue
    }
    if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}
function collectFunctions(code) {
  const out = []
  const fnPattern = /\b(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*(?::[^{]+)?\{/g
  for (const match of code.matchAll(fnPattern)) {
    const open = match.index + match[0].length - 1
    const close = matchClosing(code, open, "{", "}")
    if (close === -1) continue
    out.push({
      name: match[1],
      params: match[2],
      body: code.slice(open + 1, close),
      index: match.index,
    })
  }
  const arrowPattern =
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b[^=;\n]*=\s*(?:async\s*)?\(([^)]*)\)\s*(?::[^=]+)?=>\s*/g
  for (const match of code.matchAll(arrowPattern)) {
    const bodyStart = match.index + match[0].length
    let body = ""
    if (code[bodyStart] === "{") {
      const close = matchClosing(code, bodyStart, "{", "}")
      if (close === -1) continue
      body = code.slice(bodyStart + 1, close)
    } else {
      let end = bodyStart
      let depth = 0
      let quote = ""
      for (; end < code.length; end += 1) {
        const ch = code[end]
        if (quote !== "") {
          if (ch === "\\") end += 1
          else if (ch === quote) quote = ""
          continue
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch
          continue
        }
        if (ch === "(" || ch === "[" || ch === "{") depth += 1
        else if (ch === ")" || ch === "]" || ch === "}") {
          if (depth === 0) break
          depth -= 1
        } else if ((ch === ";" || ch === "\n") && depth === 0) break
      }
      body = code.slice(bodyStart, end)
    }
    out.push({ name: match[1], params: match[2], body, index: match.index })
  }
  return out
}
function hasTopLevelComma(code, openParen) {
  let depth = 0
  let quote = ""
  for (let i = openParen + 1; i < code.length; i += 1) {
    const ch = code[i]
    if (quote !== "") {
      if (ch === "\\") {
        i += 1
        continue
      }
      if (ch === quote) quote = ""
      continue
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch
      continue
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0 && ch === ")") return false
      depth -= 1
    } else if (ch === "," && depth === 0) return true
  }
  return false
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
function resolveLocalModule(fromRel, spec) {
  const clean = spec.split("?")[0]
  if (!clean.startsWith(".")) return undefined
  const base = toPosix(relative(root, resolve(root, dirname(fromRel), clean)))
  if (base.startsWith("..")) return undefined
  const candidates = [base, ...RESOLVE_EXTS.map((ext) => base + ext), ...RESOLVE_EXTS.map((ext) => `${base}/index${ext}`)]
  for (const candidate of candidates) {
    const full = join(root, candidate)
    if (existsSync(full) && statSync(full).isFile()) return candidate
  }
  return undefined
}
function localImportClosure(entryRel) {
  const seen = new Set()
  const visit = (rel) => {
    if (seen.has(rel)) return
    seen.add(rel)
    const text = readText(rel)
    for (const spec of specifiersOf(text)) {
      const local = resolveLocalModule(rel, spec)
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
function stripJsonComments(text) {
  let out = ""
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const next = text[i + 1]
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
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
  return out.replace(/,\s*([}\]])/g, "$1")
}

// --- Package / export resolution ------------------------------------------
const exportsMap = pkg.exports && typeof pkg.exports === "object" ? pkg.exports : {}
const guiTargetRaw = exportsMap["./gui-experimental"]
const guiTarget = exportTarget(guiTargetRaw)
let guiDirRel = ""
let guiDirAbs = ""
if (guiTarget === undefined) {
  fail("export.gui-missing", 'package.json has no "./gui-experimental" export')
} else if (!guiTarget.endsWith("plugin.toml")) {
  fail("export.gui-target", `"./gui-experimental" must resolve to a file named plugin.toml (got ${guiTarget})`)
} else {
  guiDirRel = toPosix(dirname(guiTarget)).replace(/^\.\//, "")
  if (guiDirRel === ".") guiDirRel = ""
  guiDirAbs = resolve(root, guiDirRel)
  const manifestPath = resolve(root, guiTarget)
  if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
    fail("export.gui-manifest", `"./gui-experimental" target does not exist: ${guiTarget}`)
  } else if (relative(root, manifestPath).startsWith("..")) {
    fail("export.gui-escape", `"./gui-experimental" target escapes the package: ${guiTarget}`)
  } else {
    pass("export.gui", `"./gui-experimental" resolves to ${guiTarget}`)
  }
}
if (explicitGuiDir !== undefined) {
  guiDirRel = toPosix(explicitGuiDir.replace(/^\.\//, ""))
  guiDirAbs = resolve(root, guiDirRel)
}
if (guiDirAbs === "") {
  fail("gui.dir", "could not determine the GUI plugin folder from ./gui-experimental; pass --gui-dir")
}

const packageFiles = Array.isArray(pkg.files) ? pkg.files : undefined
if (packageFiles === undefined) {
  warn("package.files", 'package.json has no "files" list; verify the GUI folder is published')
} else if (guiDirRel === "") {
  fail("gui.dir", 'could not determine the GUI plugin folder from "./gui-experimental"')
} else {
  const top = guiDirRel.split("/")[0]
  const included = packageFiles.some((entry) => {
    if (typeof entry !== "string") return false
    const normalized = entry.replace(/^\.\//, "").replace(/\/$/, "")
    return normalized === top || normalized === guiDirRel || normalized.startsWith(`${guiDirRel}/`) || normalized === "."
  })
  if (included) pass("package.files", `package "files" includes ${top}`)
  else fail("package.files", `package "files" does not include the GUI folder (${guiDirRel})`)
}

for (const bad of ["vite", "vite-plugin-solid", "@opencode/plugin/gui"]) {
  for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    if (pkg[section] && Object.prototype.hasOwnProperty.call(pkg[section], bad)) {
      fail("package.legacy-dependency", `${section}.${bad} must be removed for the 2.6 GUI`)
    }
  }
}
for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
  if (pkg[section] && Object.prototype.hasOwnProperty.call(pkg[section], "@happy-dom/global-registrator")) {
    warn("package.legacy-test-dependency", `${section}.@happy-dom/global-registrator may only be kept if still used outside the legacy GUI bundle tests`)
  }
}

// --- Legacy source / build artifacts --------------------------------------
const allRootFiles = walk(`${root}`, "", 0, new Set([".git", ".hg", ".svn", "node_modules", "dist", ".dist-build", ".dist-old", "release-assets", "coverage", ".codegraph"]))
for (const rel of allRootFiles) {
  if (/(^|\/)vite\.config\.(?:ts|js|mjs|cjs)$/.test(rel)) fail("legacy.vite-config", `legacy Vite config still present: ${rel}`, rel)
  if (/(^|\/)gui-experimental\.(?:cjs|js)$/.test(rel)) fail("legacy.cjs-bundle", `legacy GUI bundle still present: ${rel}`, rel)
  if (rel === "tsconfig.gui.json") warn("legacy.tsconfig", "legacy tsconfig.gui.json still present; prefer plugin/tsconfig.json (or the GUI folder's tsconfig.json)", rel)
}
if (existsSync(join(root, "dist", "gui-experimental.cjs"))) {
  fail("legacy.dist-bundle", "legacy dist/gui-experimental.cjs is still present", "dist/gui-experimental.cjs")
}
for (const rel of allRootFiles) {
  if (!SCRIPT_EXTS.has(extname(rel)) || rel.endsWith(".d.ts")) continue
  if (guiDirAbs !== "" && resolve(root, rel).startsWith(guiDirAbs + sep)) continue
  const text = readText(rel)
  if (/from\s+["']@opencode\/plugin\/gui(?:\/vite)?["']|require\s*\(\s*["']@opencode\/plugin\/gui(?:\/vite)?["']\s*\)/.test(text)) {
    fail("legacy.sdk-import", "legacy @opencode/plugin/gui import still present", rel)
  }
}

// --- Manifest (plugin.toml) ------------------------------------------------
let manifestText = ""
let manifestPath = ""
if (guiDirAbs !== "" && guiDirRel !== undefined) {
  const candidate = existsSync(resolve(root, guiTarget ?? "")) && (guiTarget ?? "").endsWith("plugin.toml")
    ? resolve(root, guiTarget)
    : join(guiDirAbs, "plugin.toml")
  manifestPath = toPosix(relative(root, candidate))
  if (existsSync(candidate)) {
    manifestText = readFileSync(candidate, "utf8")
    pass("manifest.exists", `manifest found at ${manifestPath}`, manifestPath)
  } else {
    fail("manifest.exists", `plugin.toml not found at ${manifestPath}`, manifestPath)
  }
}
const field = (name) => {
  const match = new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m").exec(manifestText)
  return match?.[1]
}
if (manifestText !== "") {
  if (!/^#\s*:schema\s/m.test(manifestText) && !/^#:schema\s/m.test(manifestText)) {
    warn("manifest.schema", "plugin.toml has no #:schema comment for TOML editors", manifestPath)
  }
  const id = field("id")
  const version = field("version")
  const contract = field("contract")
  const entry = field("entry")
  let entryRelToRoot = ""
  if (id === undefined || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) fail("manifest.id", `invalid plugin.toml id: ${id ?? "missing"}`, manifestPath)
  else pass("manifest.id", `plugin.toml id: ${id}`)
  if (version === undefined || typeof pkg.version !== "string" || version !== pkg.version) {
    fail("manifest.version", `plugin.toml version ${version ?? "missing"} must match package.json version ${pkg.version}`, manifestPath)
  } else pass("manifest.version", `plugin.toml version matches package.json (${version})`)
  if (contract === undefined || !/^\d+\.\d+$/.test(contract)) fail("manifest.contract", `invalid plugin.toml contract: ${contract ?? "missing"}`, manifestPath)
  else pass("manifest.contract", `plugin.toml contract: ${contract}`)
  if (entry === undefined || entry === "" || entry.startsWith("/") || entry.includes("..")) {
    fail("manifest.entry", `invalid plugin.toml entry: ${entry ?? "missing"}`, manifestPath)
  } else {
    const entryAbs = resolve(guiDirAbs, entry)
    const relEntry = relative(guiDirAbs, entryAbs)
    if (relEntry.startsWith("..") || relEntry === "" || !existsSync(entryAbs) || !statSync(entryAbs).isFile()) {
      fail("manifest.entry", `plugin.toml entry does not resolve inside the GUI folder: ${entry}`, manifestPath)
    } else {
      entryRelToRoot = toPosix(relative(root, entryAbs))
      pass("manifest.entry", `plugin.toml entry: ${entry}`)
    }
  }
  const capMatch = /^capabilities\s*=\s*\[([\s\S]*?)\]/m.exec(manifestText)
  const capabilities = capMatch ? [...capMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []
  const knownCaps = new Set(["process", "network", "workspace-write", "terminal", "server-write", "servers", "secrets", "embeds", "windows", "microphone", "clipboard-read", "power"])
  for (const cap of capabilities) if (!knownCaps.has(cap)) fail("manifest.capability", `unknown capability in plugin.toml: ${cap}`, manifestPath)
  const storeMatches = [...manifestText.matchAll(/\[\[stores\]\][\s\S]*?name\s*=\s*"([^"]+)"/g)].map((m) => m[1])
  const storedNames = storeMatches
  const entryExt = entry === undefined ? "" : extname(entry).toLowerCase()
  if (entryExt !== "" && !new Set([".js", ".jsx", ".ts", ".tsx"]).has(entryExt)) {
    fail("manifest.entry-format", `unsupported GUI entry extension: ${entry} (expected .js, .jsx, .ts or .tsx)`, manifestPath)
  } else if (entryExt === ".ts" || entryExt === ".tsx") {
    pass("manifest.entry-format", `zero-build ${entryExt} GUI entry (TS/TSX; schema/docs may still mention .js)`)
  }
  if (entryRelToRoot !== "") {
    const entryText = readText(entryRelToRoot)
    if (!/\bmodule\.exports\s*=/.test(entryText)) {
      fail(
        "entry.cjs-export",
        "GUI entry must assign plugin.defineWindow(...) to module.exports; the host reads __half directly on module.exports",
        entryRelToRoot,
      )
    } else {
      pass("entry.cjs-export", "GUI entry assigns the plugin half to module.exports", entryRelToRoot)
    }
    if (
      (entryExt === ".ts" || entryExt === ".tsx") &&
      /^\s*export\s+(?:default|const|let|var|function|class|async|\{|\*)/m.test(entryText)
    ) {
      fail(
        "entry.esm-export",
        "GUI entry must not use top-level ESM export; export default lowers to exports.default and the host cannot find __half",
        entryRelToRoot,
      )
    }
  }

  // --- GUI folder files ----------------------------------------------------
  const guiFiles = walk(guiDirAbs, toPosix(relative(root, guiDirAbs)), 0, new Set([".git", "node_modules"]))
  const guiScripts = []
  let guiUsesRpcAsync = false
  let guiUsesI18n = false
  const storeUses = new Set()
  for (const rel of guiFiles) {
    const full = join(root, rel)
    const ext = extname(rel)
    if (ext === ".css" || ext === ".scss" || ext === ".sass" || ext === ".less") {
      fail("gui.stylesheet", `stylesheet found in the GUI folder: ${rel}`, rel)
      continue
    }
    if (ext === ".mjs" || ext === ".cjs") {
      warn("gui.extension", `unusual script extension in GUI folder: ${rel}`, rel)
    }
    if (!SCRIPT_EXTS.has(ext) || rel.endsWith(".d.ts")) continue
    guiScripts.push(rel)
    if ((entryExt === ".js" || entryExt === ".jsx") && (ext === ".ts" || ext === ".tsx")) {
      fail("gui.entry-ts-ignored", `TS/TSX module present with a JS entry; the host loads only .js/.jsx siblings when entry is ${entry}`, rel)
    }
    const text = readText(rel)
    if ((ext === ".js" || ext === ".jsx") && /(^|\n)\s*(?:import\s+(?!\()|export\s+(?:default|const|let|var|function|class|async|\{|\*))/.test(text)) {
      fail("gui.esm-in-js", `${ext} files in the GUI must be CommonJS; ESM import/export does not load`, rel)
    }
    if (/\bServer\.(?:RpcAsync|PairAsync)\b|\bServer\.RequestAsync\s*\(\s*["'](?:POST|PUT|PATCH|DELETE)["']|\bComposer\.SendAttachment\b/.test(text)) {
      guiUsesRpcAsync = true
    }
    if (/\bI18n\.T\s*\(/.test(text)) guiUsesI18n = true
    if (/\bserver\s*:\s*["']\*["']|\ballServers\s*:\s*true\b/.test(text)) {
      fail(
        "gui.server-scope",
        'GUI has server: "*" or allServers: true; OpenCode 2.6.7+ rejects wildcard subscriptions for server-delivered plugins and wildcard Sessions.List returns []. Omit the filter (host pins to origin/active server) and filter event.serverId',
        rel,
      )
    }
    for (const match of text.matchAll(/\bStore\.(?:Value|SessionValue)\s*\(\s*["']([^"']+)["']/g)) storeUses.add(match[1])
    if (/\bStore\.global\s*\(/.test(text)) fail("gui.store-global", "Store.global is not part of Psychoscript; use Store.Value/Store.SessionValue", rel)
    if (/\b(?:document|window)\.(?:querySelector|querySelectorAll|getElementById|createElement|body|documentElement|addEventListener|dispatchEvent|location|history|requestAnimationFrame|getComputedStyle)\b|\b(?:HTMLElement|MutationObserver|ResizeObserver|IntersectionObserver|PopStateEvent|WheelEvent)\b/.test(text)) {
      fail("gui.dom-api", "DOM/browser API used inside the Psychoscript GUI", rel)
    }
    if (ext === ".tsx" || ext === ".jsx") {
      const match = /<(div|span|pre|input|textarea|label|img|a|ul|ol|li|p|section|article|header|footer|main|nav|table|thead|tbody|tr|td|th|svg|canvas|iframe|style)\b/.exec(text)
      if (match) warn("gui.dom-markup", `DOM markup <${match[1]}> used inside the Psychoscript GUI; rewrite with ui.* nodes`, rel)
    }
    if (/:has\s*\(|\[data-component\s*=\s*["'](?:settings-row|settings-list|settings-section|settings-page|select-v2|session-[^"']*|titlebar)[^"']*["']|\[data-slot\s*=\s*["'](?:settings-row[^"']*|session-[^"']*|titlebar[^"']*)[^"']*["']/.test(text)) {
      fail("gui.host-css-selector", "host-internal CSS selector used inside the Psychoscript GUI", rel)
    }
    if (/\bprocess\.env\b|\bBun\./.test(text)) fail("gui.host-global", "Node/Bun global used inside the Psychoscript GUI", rel)
    if (/\b(?:globalThis\.)?Intl\s*(?:\.|\[)/.test(text)) {
      fail("gui.intl", "global Intl is not available in Psychoscript; use I18n.Date/Number/RelativeTime or a pure formatter", rel)
    }
    if (/\bPLUGIN_VERSION\b|from\s+["'][^"']*version["']/.test(text)) {
      warn("gui.version-import", "GUI appears to import the plugin version directly; prefer the server version RPC", rel)
    }
    for (const spec of specifiersOf(text)) {
      const clean = spec.split("?")[0]
      if (spec.includes("?raw") || spec.includes("?inline") || clean.endsWith(".css")) {
        fail("gui.asset-query", `bundler asset import is not supported by Psychoscript: ${spec}`, rel)
        continue
      }
      if (spec.startsWith("@self/")) {
        const targetRel = join(toPosix(dirname(rel)), spec.slice("@self/".length))
        const candidates = [targetRel, ...RESOLVE_EXTS.map((e) => targetRel + e)]
        if (!candidates.some((candidate) => existsSync(join(root, candidate)))) {
          fail("gui.import-missing", `local module not found: ${spec}`, rel)
        }
        continue
      }
      if (spec.startsWith(".")) {
        const resolved = resolve(root, dirname(rel), clean)
        const relResolved = relative(guiDirAbs, resolved)
        if (relResolved.startsWith("..") || relResolved === "") {
          fail("gui.import-escape", `import escapes the GUI folder (${guiDirRel}): ${spec}`, rel)
          continue
        }
        const candidates = [resolved, ...RESOLVE_EXTS.map((e) => resolved + e), ...RESOLVE_EXTS.map((e) => join(resolved, `index${e}`))]
        if (!candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile())) {
          fail("gui.import-missing", `local module does not resolve inside the GUI folder: ${spec}`, rel)
        }
        continue
      }
      if (spec.startsWith("#")) continue
      const allowed = new Set(["@opencode/plugin", "@opencode/ui", "@rune/signal"])
      if (!allowed.has(spec)) {
        fail("gui.import-forbidden", `GUI cannot import ${spec}; only @opencode/plugin, @opencode/ui, @rune/signal and local modules are allowed`, rel)
      }
    }
    if (/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/.test(text)) {
      fail("gui.network-global", "direct browser/network global used inside the Psychoscript GUI", rel)
    }
  }
  if (!checks.some((item) => item.code === "gui.server-scope")) {
    pass("gui.server-scope", "GUI has no wildcard server subscriptions or queries")
  }
  if (guiUsesRpcAsync && !capabilities.includes("server-write")) {
    fail("manifest.capability", 'plugin.toml must declare capabilities = ["server-write"] when the GUI calls Server.RpcAsync or mutating requests', manifestPath)
  } else if (guiUsesRpcAsync) {
    pass("manifest.server-write", "plugin.toml declares server-write for GUI RPC calls")
  }
  if (storeUses.size > 0) {
    const missing = [...storeUses].filter((name) => !storedNames.includes(name))
    if (missing.length > 0) warn("manifest.stores", `GUI stores not listed under [[stores]]: ${missing.join(", ")}`, manifestPath)
    else pass("manifest.stores", `GUI stores declared: ${[...storeUses].join(", ")}`)
  }
  if (guiUsesI18n && !existsSync(join(guiDirAbs, "locales", "en.json"))) {
    fail("gui.locales", "GUI uses I18n.T but locales/en.json is missing")
  }

  // locales
  const localesDir = join(guiDirAbs, "locales")
  if (existsSync(localesDir)) {
    const localeFiles = readdirSync(localesDir).filter((name) => name.endsWith(".json"))
    if (localeFiles.length === 0) fail("gui.locales", "locales/ folder has no *.json catalog")
    for (const name of localeFiles) {
      const rel = toPosix(relative(root, join(localesDir, name)))
      try {
        const catalog = JSON.parse(readFileSync(join(localesDir, name), "utf8"))
        if (catalog === null || typeof catalog !== "object" || Array.isArray(catalog)) {
          fail("gui.locales", `locale catalog must be a flat JSON object: ${rel}`, rel)
          continue
        }
        const nested = Object.entries(catalog).filter(([, value]) => typeof value !== "string")
        if (nested.length > 0) fail("gui.locales", `locale catalog must contain string values only (flat): ${rel}`, rel)
        else pass("gui.locales", `locale catalog valid: ${rel}`)
      } catch (error) {
        fail("gui.locales", `invalid locale JSON ${rel}: ${error instanceof Error ? error.message : String(error)}`, rel)
      }
    }
  }

  // icons
  const iconsDir = join(guiDirAbs, "icons")
  if (existsSync(iconsDir)) {
    for (const name of readdirSync(iconsDir).filter((entry) => entry.endsWith(".svg"))) {
      const rel = toPosix(relative(root, join(iconsDir, name)))
      const svg = readFileSync(join(iconsDir, name), "utf8")
      if (!/<svg\b/.test(svg) || !/(?:viewBox|width)\s*=/.test(svg)) {
        fail("gui.icon", `invalid SVG icon (missing <svg>/viewBox): ${rel}`, rel)
      } else if (/<script\b|\son[a-z]+\s*=/i.test(svg)) {
        fail("gui.icon", `SVG icon contains script or event attributes: ${rel}`, rel)
      } else pass("gui.icon", `icon valid: ${rel}`)
    }
  }

  // GUI tsconfig
  const guiTsconfig = join(guiDirAbs, "tsconfig.json")
  if (!existsSync(guiTsconfig)) {
    fail("gui.tsconfig", `missing ${toPosix(relative(root, guiTsconfig))}`)
  } else {
    try {
      const parsed = JSON.parse(stripJsonComments(readFileSync(guiTsconfig, "utf8")))
      const extendsValue = parsed.extends
      const extendsList = Array.isArray(extendsValue) ? extendsValue : [extendsValue]
      if (!extendsList.some((value) => typeof value === "string" && value.includes("@opencode/plugin/gui-experimental/tsconfig.json"))) {
        fail("gui.tsconfig", "GUI tsconfig.json must extend @opencode/plugin/gui-experimental/tsconfig.json")
      } else pass("gui.tsconfig", "GUI tsconfig.json extends @opencode/plugin/gui-experimental/tsconfig.json")
    } catch (error) {
      fail("gui.tsconfig", `invalid GUI tsconfig.json: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // shared pure library
  const sharedDirRel = explicitSharedDir !== undefined ? toPosix(explicitSharedDir.replace(/^\.\//, "")) : guiDirRel === "" ? "lib" : `${guiDirRel}/lib`
  const sharedDirAbs = resolve(root, sharedDirRel)
  if (existsSync(sharedDirAbs)) {
    const sharedFiles = walk(sharedDirAbs, sharedDirRel, 0, new Set([".git", "node_modules"])).filter(
      (rel) => SCRIPT_EXTS.has(extname(rel)) && !rel.endsWith(".d.ts"),
    )
    let sharedProblems = 0
    for (const rel of sharedFiles) {
      const text = readText(rel)
      for (const spec of specifiersOf(text)) {
        if (!spec.startsWith(".") && !spec.startsWith("#")) {
          fail("shared.not-pure", `shared pure module imports a non-local module: ${spec}`, rel)
          sharedProblems += 1
        } else if (spec.startsWith(".")) {
          const resolved = resolve(root, dirname(rel), spec.split("?")[0])
          const relResolved = relative(guiDirAbs, resolved)
          if (relResolved.startsWith("..")) {
            fail("shared.escape", `shared pure module import escapes the GUI folder: ${spec}`, rel)
            sharedProblems += 1
          }
        }
      }
      if (/\b(?:process\.env|Bun\.|document\.|window\.(?:location|history|addEventListener|dispatchEvent|requestAnimationFrame|getComputedStyle)|require\s*\()\b/.test(text)) {
        fail("shared.host-global", "shared pure module references a browser/host global", rel)
        sharedProblems += 1
      }
      if (/\b(?:globalThis\.)?Intl\s*(?:\.|\[)/.test(text)) {
        fail("shared.intl", "shared pure module uses global Intl, which Psychoscript does not expose; use a pure Date/Number formatter", rel)
        sharedProblems += 1
      }
    }
    if (sharedProblems === 0) pass("shared.pure", `shared pure library is self-contained (${sharedFiles.length} file(s) in ${sharedDirRel})`)
  }
}

// --- RPC / version reminder ------------------------------------------------
const sourceFiles = allRootFiles.filter((rel) => SCRIPT_EXTS.has(extname(rel)) && !rel.endsWith(".d.ts"))
const rpcFiles = sourceFiles.filter((rel) => /\bRpc\.define\s*\(/.test(readText(rel)))
if (rpcFiles.length === 0) {
  warn("rpc.contract", "no Rpc.define contract found; verify the GUI/server communication path")
} else {
  const versionContract = rpcFiles
    .flatMap((rel) => localImportClosure(rel).map((file) => ({ file, text: readText(file) })))
    .find(({ text }) => hasVersionMethod(text))
  if (!versionContract) warn("rpc.version", "no version RPC method detected; the GUI About surface should not hardcode the plugin version")
  else pass("rpc.version", `version RPC method detected (${versionContract.file})`)
}

// --- TUI RPC location and rejection formatting -----------------------------
const runtimeFiles = sourceFiles.filter((rel) => {
  if (rel.startsWith("scripts/") || rel.startsWith("test/") || rel.startsWith("tests/")) return false
  if (/(^|\/)[^/]+\.config\.(?:ts|js|mjs|cjs)$/.test(rel)) return false
  return true
})

for (const rel of runtimeFiles) {
  const raw = readText(rel)
  const code = stripScriptComments(raw)

  // Find identifiers/factories that yield a promise RPC client from
  // client.rpc(Definition), then flag method calls with no second argument.
  const rpcClients = new Set()
  const rpcFactories = new Set()
  for (const match of code.matchAll(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b[^=;\n]*=\s*(?:await\s+)?[^;\n]*?\.rpc\s*\(/g,
  )) {
    rpcClients.add(match[1])
  }
  const functions = collectFunctions(code)
  let changed = true
  while (changed) {
    changed = false
    for (const fn of functions) {
      if (rpcFactories.has(fn.name)) continue
      if (/\.rpc\s*\(/.test(fn.body)) {
        rpcFactories.add(fn.name)
        changed = true
        continue
      }
      for (const client of rpcClients) {
        if (new RegExp(`\\breturn\\s+(?:await\\s+)?${escapeRegExp(client)}\\b`).test(fn.body)) {
          rpcFactories.add(fn.name)
          changed = true
          break
        }
      }
      if (rpcFactories.has(fn.name)) continue
      for (const factory of rpcFactories) {
        if (new RegExp(`\\breturn\\s+(?:await\\s+)?${escapeRegExp(factory)}\\s*\\(`).test(fn.body)) {
          rpcFactories.add(fn.name)
          changed = true
          break
        }
      }
    }
    if (rpcFactories.size === 0) break
    const sourceAlt = [...rpcFactories].map(escapeRegExp).join("|")
    const assign = new RegExp(
      `\\b(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\b[^=;\\n]*=\\s*(?:await\\s+)?(?:${sourceAlt})\\s*\\(`,
      "g",
    )
    for (const match of code.matchAll(assign)) {
      if (!rpcClients.has(match[1])) {
        rpcClients.add(match[1])
        changed = true
      }
    }
  }

  const skipMethods = new Set(["rpc", "events"])
  function checkRpcCall(openParen, label, index) {
    const next = code.slice(openParen + 1).trimStart()
    if (next.startsWith("...")) return
    if (hasTopLevelComma(code, openParen)) return
    fail(
      "tui.rpc-location",
      `TUI RPC call ${label}() has no options argument (line ${lineOf(code, index)}); pass { location } from ctx.location`,
      rel,
    )
  }
  for (const client of rpcClients) {
    const callPattern = new RegExp(
      `(?<![.\\w$])${escapeRegExp(client)}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*\\(`,
      "g",
    )
    for (const match of code.matchAll(callPattern)) {
      const method = match[1]
      if (skipMethods.has(method)) continue
      const openParen = match.index + match[0].length - 1
      checkRpcCall(openParen, `${client}.${method}`, match.index)
    }
  }
  for (const factory of rpcFactories) {
    const callPattern = new RegExp(
      `(?<![.\\w$])${escapeRegExp(factory)}\\s*\\(\\s*\\)\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*\\(`,
      "g",
    )
    for (const match of code.matchAll(callPattern)) {
      const method = match[1]
      if (skipMethods.has(method)) continue
      const openParen = match.index + match[0].length - 1
      checkRpcCall(openParen, `${factory}().${method}`, match.index)
    }
  }

  // Error formatters must read plain object `{ type, message, data? }`
  // rejections; `String(cause)` alone renders `[object Object]`.
  for (const fn of functions) {
    const params = fn.params
      .split(",")
      .map((part) => part.trim().split(/[:=]/)[0]?.trim() ?? "")
      .filter(Boolean)
    if (/["'`]message["'`]\s+in\b/.test(fn.body)) continue
    for (const param of params) {
      if (!/^(?:cause|error|err|reason|failure)$/i.test(param)) continue
      const usesString = new RegExp(`\\bString\\s*\\(\\s*${escapeRegExp(param)}\\s*\\)`)
      if (!usesString.test(fn.body)) continue
      fail(
        "rpc.error-format",
        `error formatter ${fn.name}() uses String(${param}) without reading a plain object message (line ${lineOf(code, fn.index)}); RPC rejections are { type, message, data? }`,
        rel,
      )
      break
    }
  }
}
if (!checks.some((item) => item.code === "tui.rpc-location")) {
  pass("tui.rpc-location", "no TUI RPC call without an options argument detected")
}
if (!checks.some((item) => item.code === "rpc.error-format")) {
  pass("rpc.error-format", "no error formatter ignores plain object messages")
}

// --- Output ----------------------------------------------------------------
const failures = checks.filter((item) => item.status === "fail")
const warnings = checks.filter((item) => item.status === "warn")
const passes = checks.filter((item) => item.status === "pass")
const ok = failures.length === 0
if (asJson) {
  console.log(JSON.stringify({ ok, summary: { pass: passes.length, warn: warnings.length, fail: failures.length }, checks }, null, 2))
} else {
  for (const item of checks) {
    const label = item.status === "pass" ? "PASS" : item.status === "warn" ? "WARN" : "FAIL"
    console.log(`${label} [${item.code}] ${item.message}${item.file ? ` (${item.file})` : ""}`)
  }
  console.log("")
  console.log(ok ? `verify-migration: OK (${passes.length} passed, ${warnings.length} warning(s))` : `verify-migration: FAILED (${failures.length} failure(s), ${warnings.length} warning(s))`)
}
process.exit(ok ? 0 : 1)
