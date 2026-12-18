# Layout and shared code for a 2.6 Desktop GUI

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

Recommended when the shared pure code is substantial and must not be
duplicated.

```text
<plugin>/
├── gui/                       # manifest folder (name configurable)
│   ├── plugin.toml
│   ├── init.tsx
│   └── lib/                   # pure kernel imported by GUI, TUI and server
│       ├── core.ts
│       ├── formatting.ts
│       └── contracts.ts
├── src/                       # server/TUI/RPC, imports ../gui/lib/*
└── package.json
```

- Put the pure modules in the manifest folder (for example `gui/lib/`).
- Server and TUI import them with relative paths (`../gui/lib/core`).
- Keep `gui/lib` pure: relative imports only, no `bun:*`, `node:*`,
  `@opencode/*`, `@opentui/*`, `solid-js`, `effect`, `@opencode/client`, DOM
  or `process`.
- Add a guard test or package check that rejects forbidden imports in the pure
  library.
- If you also want a neutral folder name, name the folder `plugin/` or
  `desktop/` and point the export there. The folder name does not affect the
  host.

Use a clean name for the folder only if the package already uses a
non-GUI-specific folder convention; otherwise `gui/` is clear for readers.

### Strategy B — keep the source in its existing tree and generate a clean copy

Useful when `src/` is the established single source of truth and moving files
is undesirable.

```text
<plugin>/
├── gui/
│   ├── plugin.toml
│   ├── init.tsx
│   └── lib/                   # generated or synchronised copy
├── src/
│   ├── shared/core.ts         # canonical pure source
│   └── ...
└── scripts/sync-gui-lib.mjs   # copy + --check mode
```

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
2. GUI imports pure modules that server/TUI also use → Strategy A by default;
   Strategy B if the repository explicitly keeps its source tree in place.
3. GUI only imports a few tiny helpers and moving is disproportionate → extract
   a small pure module into `gui/lib` rather than copying whole files.
4. Never duplicate domain logic between surfaces.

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
- which files are contract declarations and which are host bindings.

## Do not force a reorganisation

Splitting `server/`, `tui/` and `protocol/` into new folders is an optional
repository refactor, not a 2.6 requirement. Keep the existing tree unless the
shared-code strategy or the user explicitly asks for a reorganisation. Keep
the migration diff reviewable.
