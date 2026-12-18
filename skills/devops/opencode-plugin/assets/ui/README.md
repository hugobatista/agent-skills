# __NAME__

__DESCRIPTION__

A TUI and Desktop plugin for OpenCode 2.6 (Psychoscript). Both surfaces edit the
same settings, stored by the server in the plugin's SDK storage.

## Requirements

- **OpenCode __OPENCODE_VERSION__ or newer.** The Desktop GUI uses the 2.6
  Psychoscript plugin API (`gui/plugin.toml` + zero-build `gui/init.tsx`); the
  legacy Electron/Solid GUI from 2.5 and earlier is not supported.
- **Local sidecar for the Desktop GUI.** The 2.6 desktop app loads GUI plugins
  from its local sidecar server only; the TUI and server parts still work
  against remote servers.
- Desktop asks for trust for the plugin's `server-write` capability. The GUI
  uses `Server.RpcAsync` for the shared settings and debug RPCs.
- **Bun** for development.

## Install

```sh
opencode plugin add __NAME__
```

For a local checkout, add its absolute directory path to `plugins` in the
global `opencode.json(c)` (see `opencode.json.example`); for a published
package `opencode plugin add __NAME__` writes that entry. Keep the package in
the global config so Desktop can load the GUI from the local sidecar.

## Development

```sh
bun install
bun run typecheck   # server/TUI + gui/tsconfig.json
bun test
bun run build       # dist/ server, RPC and TUI; gui/ ships as source
bun run check:package
```

The Desktop GUI is zero-build: the app loads `gui/plugin.toml` and `gui/init.tsx`
directly. There is no Vite bundle and no `gui-experimental.cjs`. Current 2.6.x
runtime supports zero-build `.ts`/`.tsx`; the GUI docs/schema may still show
CommonJS `.js`. `.js`/`.jsx` GUI modules are CommonJS-only, and a JS entry only
loads `.js`/`.jsx` siblings; use that fallback only if the target host requires
it.

```text
server/index.ts     server plugin and RPC registration
server/rpc.ts       host-bound Rpc.define for settings (package export "./rpc")
server/debug-rpc.ts host-bound Rpc.define for debug
server/debug.ts     server debug log
server/version.ts   installed version from package.json
tui/tui.tsx         TUI plugin (package export "./tui")
tui/rpc.ts          TUI-local Rpc.define bindings
tui/settings-client.ts
tui/debug-client.ts
tui/version.ts
gui/plugin.toml     Psychoscript manifest (contract, capabilities, entry)
gui/init.tsx        Desktop settings page + command
gui/lib/settings.ts pure settings schema/defaults shared by GUI, server and TUI
gui/lib/contracts.ts pure RPC schemas/types shared by GUI, server and TUI
```

`gui/lib` lives inside the manifest folder because the Desktop host can only
import files within that folder; `server/` and `tui/` import the same pure
modules through relative paths. Contracts stay pure there, while `server/rpc.ts`
and `tui/rpc.ts` create the host-bound `Rpc.define(...)` bindings separately.

## Compatibility

This package supports OpenCode 2.6+ only for the Desktop GUI. It does not carry
the legacy 2.5 Electron GUI. If you migrate an existing plugin from the legacy
GUI, validate the last release that still supports OpenCode <2.6 and document
that exact pinned version in the compatibility table (`opencode plugin add
<package>@<version>`); the legacy line is frozen.

CI uses the `node-ci` skill plus the OpenCode host steps. Releases follow the
`draft-release` skill. Keep `gui/plugin.toml`'s `version` in sync with
`package.json`.
