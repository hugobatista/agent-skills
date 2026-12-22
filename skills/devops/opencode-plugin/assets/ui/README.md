# __NAME__

__DESCRIPTION__

A TUI and Desktop plugin for OpenCode 2.6 (Psychoscript). Both surfaces edit the
same settings, stored by the server in the plugin's SDK storage.

## Requirements

- **OpenCode __OPENCODE_VERSION__ or newer.** The Desktop GUI uses the 2.6
  Psychoscript plugin API (`gui/plugin.toml` + zero-build `gui/init.tsx`); the
  legacy Electron/Solid GUI from 2.5 and earlier is not supported.
- **OpenCode 2.6.7+ for Web and remote-server GUIs.** Desktop loads local-path
  GUI plugins from its local sidecar and server-delivered GUI plugins from the
  active server (including remote `opencode serve` servers); OpenCode Web loads
  the plugin from the server that serves the page. On OpenCode 2.6.0 to 2.6.6
  only the local sidecar loads GUI plugins.
- **Bun** for development.

### Remote servers, Web and the hub

Server-delivered GUI plugins are isolated per originating server: trust,
settings/`Store`, secrets, RPC/HTTP requests, sessions/servers/tabs and events
all stay on the server that delivered the plugin. The GUI never uses
`{ server: "*" }`/`allServers` event filters or `Sessions.List({ server: "*" })`;
the host rejects wildcard subscriptions for server-delivered plugins. Omit the
filter and follow the active/origin server.

A plugin delivered by the hub server that serves the Web page stays mounted
while another server's session is active, but it is still confined to the hub:
`Sessions.Routed()` and `Servers.Current()` are `null`, and it cannot read or
observe the other server. For sessions on another server, install the plugin on
that server; its copy is used when that server is active. Cross-server live
data is not supported in OpenCode 2.6.7 (upstream issue #74029 tracks the
navigation-only follow-up). Local-path plugins configured in Desktop's local
`opencode.json(c)` are not server-scoped and keep access across the window's
servers.

## Permissions and trust

`gui/plugin.toml` requests only the capabilities this plugin uses:

- `server-write` — allows the Desktop GUI's `Server.RpcAsync` calls to the
  `__ID__.settings` (`get`/`set`/`reset`/`version`) and `__ID__.debug`
  (`info`/`clear`) server RPCs that share settings with the TUI and read or
  clear the debug log. No filesystem, process, network, terminal, secrets or
  other capabilities are requested.

On first load, Desktop shows a trust prompt with the GUI folder provenance and
the requested capabilities. Approval is tied to the SHA-256 hash of the files
in `gui/`; changing any GUI file asks again. Disable or remove the plugin in
**Settings → Extensions → Plugins**.

## Install

```sh
opencode plugin add __NAME__
```

For a local checkout, add its absolute directory path to `plugins` in the
global `opencode.json(c)` (see `opencode.json.example`); for a published
package `opencode plugin add __NAME__` writes that entry. Keep the package in
the global config so the server hosting OpenCode can load the GUI. On
OpenCode 2.6.7+ that also lets Desktop and OpenCode Web load the GUI when the
server is remote; each server asks for trust separately.

## Updating

OpenCode's background service caches package entrypoints from `package.json` at
startup. After installing an update that changes `exports` or the GUI target,
restart the service (`opencode service restart`, or stop/start the service or
app) and reopen Desktop; restarting only the Desktop window keeps the cached
entrypoints. Stale logs mention `Unsupported ./gui-experimental target` or
`ignoring invalid ./gui-experimental export`. Changes to `gui/` files alone
only replace the already-resolved folder and ask for trust again.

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
