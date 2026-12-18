# Layout and shared code for a 2.6 Desktop GUI

## User-facing explanation (present before asking)

The references explain the model to the agent; the user has not seen them.
Before showing a tree or asking a strategy/layout question, explain in the
conversation:

> OpenCode 2.6 Desktop loads the GUI from the folder containing `plugin.toml`
> and allows imports only from files inside that folder (no npm packages,
> `@opencode/client`, `effect`, `solid-js`, Node/Bun or DOM). The server and
> TUI still run as normal host modules and can share pure logic in `src/`.
> When the GUI imports pure logic that server/TUI also use, that logic must
> be reachable inside the GUI manifest folder, copied there, or the manifest
> must live in a folder that already contains it.
>
> Options:
>
> | Strategy | What it does | Tradeoff |
> |---|---|---|
> | A (default) | Move pure kernel into `<manifest-dir>/lib/`; server/TUI import it too | Single source; larger move/import diff |
> | B | Keep `src/` canonical; generate a checked copy into `<manifest-dir>/lib/` | No source moves; sync step and duplicate files in package |
> | C | Put `plugin.toml` inside an existing source folder (e.g. `src/`) | Nothing moves; host reads/hashes server+TUI files too; test first |
> | E | Duplicate logic inside the GUI folder | Avoid: TUI and Desktop drift |
>
> Recommended: Strategy A when the target host supports TS/TSX (2.6.3 does),
> because it keeps one source and no duplication/copied files. Strategy B only
> if you require the existing source tree to stay canonical or the target
> host cannot load shared TS modules.

Then show the concrete baseline tree and only after that ask any decision
question. If the question tool is used, repeat the context, baseline default
and tradeoff in the question text; never ask a bare "do you want option X?".

The optional `src/ → server/ + tui/` reorganisation is a **later optional
offer**, not the first question and not required for 2.6. Present the baseline
plan (keep existing `src/` layout + move shared pure kernel into
`<manifest-dir>/lib/`) first, then explain that a separate refactor can split
`server/`, `tui/` and optional `protocol/` for clearer dependency boundaries
at the cost of larger changes to exports/build/tsconfig/tests, and ask only
then whether the user wants that additional phase.

## What the Desktop host loads

OpenCode Desktop 2.6 loads a Psychoscript plugin from a **folder**. The folder
is the one containing the `plugin.toml` file.

- In `package.json`, `./gui-experimental` is the **export key**. The key name is
  fixed by the host.
- The export target must resolve to a file named `plugin.toml`. The target file
  name is fixed too.
- The folder name is not fixed. `gui/` is the conventional default; `plugin/`,
  `desktop/` or another name also work if the export points at its
  `plugin.toml`.
- The host reads files inside that folder: `plugin.toml`, `.js`/`.jsx`/
  `.ts`/`.tsx` modules, `.json` files, `locales/*.json` and `icons/*.svg`.
- The host skips hidden directories, `node_modules` and `target`.
- The host hashes the files it reads for the trust prompt and can only import
  modules that live inside that folder (plus the modules it provides itself:
  `@opencode/plugin`, `@opencode/ui`, and the documented runtime helpers).

The consequence: Psychoscript code **cannot** import a file outside the
manifest folder, an npm package, `@opencode/client`, `effect`, `solid-js`, or
`@opencode/plugin/rpc`.

## GUI module formats and the 2.6.3 docs/schema mismatch

OpenCode's GUI docs page and `plugin.schema.json` have lagged behind the
runtime. In the 2.6.3 release:

- The GUI docs page and package JSON schema still describe "CommonJS
  JavaScript" and an `entry` pattern of `.js` (default `init.js`).
- The 2.6.3 runtime source accepts `.js`, `.jsx`, `.ts` and `.tsx` entry and
  sibling modules. The default entry search includes `init.js`, `init.ts`,
  `init.tsx` and `init.jsx`.
- The official `new-plugin.mjs` in the 2.6.3 repo has `--tsx` and writes
  `entry = "init.tsx"`. Newer development docs describe zero-build
  TypeScript/JSX/TSX and optional esbuild bundles.
- `plugin.schema.json` may still show an editor warning for a `.tsx` entry;
  that is a schema-docs lag, not proof that the runtime rejects it.

Module rules:

| Module | Runtime format |
|---|---|
| `.js` | CommonJS only (`require` / `module.exports`); ESM `import`/`export` does not load |
| `.jsx` | CommonJS-style JSX (same restriction as `.js`) |
| `.ts` | Zero-build TypeScript; local modules may use ESM `import`/`export`, but the entry must expose the host half via `module.exports` |
| `.tsx` | Zero-build TypeScript + JSX (`__rune_jsx` / `__rune_frag`); same entry rule as `.ts` |

Entrypoint export rule:

- The 2.6.3 host reads `__half` directly on `module.exports`.
  `export default plugin.defineWindow(...)` is lowered to `exports.default` and
  the plugin does not start.
- In the entry file, assign the half with
  `module.exports = plugin.defineWindow((ctx) => { ... })` and do not use
  top-level ESM `export` statements there.
- Other modules inside the manifest folder may use ESM `import`/`export` when
  the entry is `.ts` or `.tsx`; only the entry needs the CommonJS assignment.
- Guard this in `check:package` and a unit test; the verifier checks it too.

Entry selection matters:

- If `entry` is `.js` or `.jsx`, the host keeps only `.js`/`.jsx` scripts
  from that folder (`*.ts`/`*.tsx` files are ignored).
- If `entry` is `.ts` or `.tsx`, the host loads all supported script types in
  the folder.
- Check the target host version rather than assuming the stale GUI docs are
  authoritative. In doubt, test with `opencode-desktop --plugin-dir <folder>
  --plugin-index` or load a tiny plugin and inspect the result.

Pin the contract the target host actually implements (2.6.3 is contract 1.21).
Features documented only in development docs (for example contract 1.22
widgets/services) are not available on an earlier contract.

Optional bundling: if the GUI needs third-party npm code, the development docs
describe bundling to `gui/init.js` with `esbuild --bundle --format=cjs`,
keeping `@opencode/*`/`@rune/*` external, targeting ES2021 and avoiding
unsupported symbols/proxies/large files. This is an optional build strategy,
not the default; zero-build `.ts`/`.tsx` is simpler for local/shared code.

## Package parts

A plugin package can expose several parts from the same npm package:

```json
{
  "exports": {
    ".": "./src/server.ts",
    "./tui": "./src/tui.tsx",
    "./rpc": "./src/rpc.ts",
    "./gui-experimental": "./gui/plugin.toml"
  },
  "files": ["src", "gui", "dist"]
}
```

The server and TUI parts execute in normal OpenCode host processes and can use
Bun/OpenTUI/Solid, `effect`, `@opencode/client` and `@opencode/plugin/rpc`.
Only the Desktop GUI part is confined to the manifest folder.

## If the GUI shares pure code with server/TUI

The legacy GUI often imports pure modules that the server and/or TUI also use
(formatting, validation, calculations, settings defaults, contract types).
Because the Desktop host only reads the manifest folder, those modules have to
be reachable from inside that folder. Choose one of these strategies.

### Strategy A — move the pure kernel into the GUI folder (single source)

Recommended default when the shared pure code is substantial and the target
host supports zero-build `.ts`/`.tsx` (2.6.3 runtime and scaffold do). Do not
convert pure TypeScript to CommonJS or hand-write `.d.ts` copies just because
the GUI docs page still says CommonJS; verify the target host first.

```text
<plugin>/
├── gui/                       # manifest folder (name configurable)
│   ├── plugin.toml
│   ├── init.tsx               # or init.ts if JSX is not needed
│   └── lib/                   # pure TS kernel imported by GUI, TUI and server
│       ├── core.ts
│       ├── formatting.ts
│       └── contracts.ts
├── src/                       # server/TUI/RPC, imports ../gui/lib/*
└── package.json
```

- Put the pure modules in the manifest folder (for example `gui/lib/`).
- Server and TUI import them with relative paths (`../gui/lib/core`).
- Keep `gui/lib` pure: relative imports only, no `bun:*`, `node:*`,
  `@opencode/*`, `@opentui/*`, `solid-js`, `effect`, `@opencode/client`, DOM,
  `process` or global `Intl`.
- Add a guard test or package check that rejects forbidden imports in the pure
  library.
- Declarations/build interaction: when server/TUI code imports `gui/lib` TS,
  `tsc` with `rootDir: "src"` cannot emit declarations for files outside that
  root. Emit nested declarations (for example `dist/src` and `dist/gui/lib`)
  and keep public `dist/index.d.ts`/`dist/rpc.d.ts` paths as re-export wrappers,
  or adjust the declaration build; include nested declarations in
  `check:package` and the tarball. Remember the host hashes every file in the
  manifest folder, so shared-kernel edits (even server-only ones) change the
  GUI trust hash; document that tradeoff.
- If the target host is genuinely restricted to CommonJS `.js`, do not assume
  the same `.ts` files are importable by both server/TUI (the package may be
  `"type": "module"`); document the interop/format decision and verify it.
  Prefer testing the TS/TSX-capable host path before choosing a CommonJS-only
  workaround.

Use a clean name for the folder only if the package already uses a
non-GUI-specific folder convention; otherwise `gui/` is clear for readers.

### Strategy B — keep the source in its existing tree and generate a clean copy

Fallback only when the user/repository requires keeping `src/` as the canonical
single source, or when the target host demonstrably cannot load shared TS
modules. Do not choose B just because the package uses ESM, because `src/`
exists, or because an outdated GUI docs page says CommonJS.

```text
<plugin>/
├── gui/
│   ├── plugin.toml
│   ├── init.tsx               # or init.js if the host requires CJS
│   └── lib/                   # generated or synchronised copy
├── src/
│   ├── shared/core.ts         # canonical pure source
│   └── ...
└── scripts/sync-gui-lib.mjs   # copy + --check mode
```

- Generate the copy in the module format the target host supports; do not
  hardcode CommonJS unless the host really requires it.
- Copy only a self-contained pure set whose relative imports stay inside the
  copied tree.
- Run the sync before `typecheck`, `test`, `build` and packaging, and add a
  `--check` mode to CI.
- Either commit the generated copy with a "generated — do not edit" header, or
  ignore it and generate it before local use. Document which model the
  repository uses.
- Do not let generated files drift: CI must regenerate and compare.

### Strategy C — put the manifest in the folder that already contains the code

Put `plugin.toml` at the root of an existing source folder (for example `src/`)
so the manifest folder already contains the shared code.

- This avoids moving or copying anything.
- The host reads and hashes every script under that folder, including server
  and TUI files that the GUI never imports.
- Any server/TUI source change changes the plugin trust hash; every file in
  that tree must also fit the host's file-type and size rules.
- Use only after checking that the host loads the folder cleanly; it is a
  tradeoff, not the default.

### Strategy E — duplicate GUI-only logic

Avoid copying domain logic by hand. Two copies of calculations, validation or
labels drift silently and make TUI and Desktop disagree.

### Decision guide

1. GUI does not import any server/TUI module → simple `gui/` folder; no shared
   kernel work.
2. GUI imports pure modules that server/TUI also use → **Strategy A by
   default** when the target host supports TS/TSX. Choose Strategy B only if
   the user/repository requires keeping the existing source tree canonical or
   the target host demonstrably cannot load shared TS modules; Strategy C only
   after a host test.
3. Do not choose B merely because the package is `"type": "module"` or because
   the GUI docs/schema claims CommonJS-only. Verify the runtime support on the
   target host first.
4. GUI only imports a few tiny helpers and moving is disproportionate → extract
   a small pure module into `gui/lib` rather than copying whole files.
5. Never duplicate domain logic between surfaces.

## Contract types and `Rpc.define`

The pure part of an RPC contract (JSON Schemas, method/event names and
TypeScript types) is safe to import from the GUI. The `Rpc.define(...)` call
needs `@opencode/plugin/rpc`, which the Psychoscript GUI does **not** have.

Keep the split:

```text
gui/lib/contracts.ts          # pure: ids, schemas, TS types (no host imports)
server/rpc.ts                 # Rpc.define(contracts...) for server registration
tui/rpc.ts                    # Rpc.define(contracts...) for the TUI client
gui/api.ts                    # Server.RpcAsync/OnEvent using contracts.ts
```

- Do not create a `protocol/` folder by default. It is only an optional
  organisational choice for host-bound contract bindings.
- The TUI can bind the same pure contract locally; it does not need to import
  from `server/`.
- The GUI cannot import the `Rpc.define` bindings; it calls the server over
  RPC (`Server.RpcAsync`, `Server.OnEvent`) and uses the pure types/IDs from
  the GUI folder.
- The package export `./rpc` may point at the server binding for external
  consumers.

## Documenting the shared kernel

Because a shared folder named `gui/lib` can look surprising, document it in
the plugin repository:

- why the pure code lives inside the manifest folder (Psychoscript host
  confinement);
- that the server and TUI import the same files as relative paths;
- the purity rule for that folder and the check that enforces it;
- which files are contract declarations and which are host bindings;
- that shared-kernel edits also change the manifest folder hash used by the
  Desktop trust prompt.

## Optional layout reorganisation (later offer, do not force)

Preserve the existing source layout by default. Splitting `server/`, `tui/`
and contract bindings into separate folders is **not** a 2.6 requirement and
must not happen silently or be asked before explaining the baseline plan.

After presenting the shared-code explanation and baseline tree, offer it to
the user as an optional or separate additional phase when the plugin is hybrid
(server + TUI + Desktop) and Psychoscript's dependency boundaries make the
current layout unclear. Say explicitly:

- **Baseline (recommended default):** keep the existing `src/` layout and move
  only the shared pure kernel into `<manifest-dir>/lib`.
- **Optional separate refactor:** split `src/` into `server/` and `tui/` (and
  optionally host-bound `protocol/`), updating imports/exports/build/tests.
- **Benefit:** explicit dependency direction (server/TUI may import the pure
  GUI-folder kernel; the GUI can never import server/TUI code), less accidental
  coupling.
- **Cost:** larger diff/refactor; not needed for 2.6.
- Only execute when the user explicitly accepts.

Make any question self-contained by including that context in the question
rather than asking only "Do you want the optional source-layout
reorganisation?". Never ask it as the first message of the migration.

Generic optional shape:

```text
<plugin>/
├── gui/                           # manifest folder + Psychoscript GUI
│   ├── plugin.toml
│   ├── init.tsx
│   └── lib/                       # pure kernel shared by all surfaces
├── server/                        # server entry, RPC implementations, worker
├── tui/                           # TUI entry, panels, TUI-only clients
├── protocol/                      # optional host-bound RPC bindings/shared types
├── scripts/
├── test/
└── package.json                   # exports updated to the new paths
```

`protocol/` remains optional; it is only a home for host-bound `Rpc.define`
bindings/contracts shared by server and TUI. Do not create it automatically.

## Preserve existing build outputs

Do not confuse source layout with generated build output. If the existing
package exports or build scripts use `dist/` (for example `dist/server.js`,
`dist/tui.js` and declaration files), preserve it and its staging/ignored
treatment. Remove only the legacy GUI artefacts (`dist/gui-experimental.cjs`,
Vite config/build step). The migration must not introduce, rename or delete
existing runtime build output paths unless the user requests it as part of a
separate refactor.
