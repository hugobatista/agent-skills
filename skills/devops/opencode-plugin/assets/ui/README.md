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

For a local checkout use `opencode plugin add /absolute/path/to/__NAME__` (or
the `opencode.json.example` entry). Keep the package in the global
`opencode.json(c)` so Desktop can load the GUI from the local sidecar.

## Development

```sh
bun install
bun run typecheck   # server/TUI + gui/tsconfig.json
bun test
bun run build       # dist/ server, RPC and TUI; gui/ ships as source
bun run check:package
```

The Desktop GUI is zero-build: the app loads `gui/plugin.toml` and `gui/init.tsx`
directly. There is no Vite bundle and no `gui-experimental.cjs`.

```text
src/            server plugin, RPC, settings, TUI
gui/plugin.toml Psychoscript manifest (contract, capabilities, entry)
gui/init.tsx    Desktop settings page + command
```

## Compatibility

This package supports OpenCode 2.6+ only for the Desktop GUI. It does not carry
the legacy 2.5 Electron GUI. If you migrate an existing plugin from the legacy
GUI, validate the last release that still supports OpenCode <2.6 and document
that exact pinned version in the compatibility table (`opencode plugin add
<package>@<version>`); the legacy line is frozen.

CI uses the `node-ci` skill plus the OpenCode host steps. Releases follow the
`draft-release` skill. Keep `gui/plugin.toml`'s `version` in sync with
`package.json`.
