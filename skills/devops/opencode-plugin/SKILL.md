---
name: opencode-plugin
description: >-
  Create, modify, test and release an OpenCode plugin. Covers server hooks,
  TUI and Desktop UI, shared SDK storage settings, Bun host compatibility,
  build/test, CI and publishing. Manual-only: load with @opencode-plugin.
argument-hint: "Plugin name and goal, and whether it has UI"
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
---

Create or change an OpenCode plugin. This skill is manual-only: load it with
`@opencode-plugin`. It focuses on what is specific to OpenCode plugins. For
generic CI, releases, GitHub files and dependency updates, use the related
skills listed at the end.

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Bun | `bun --version` | Install from https://bun.sh |
| OpenCode | `opencode --version` | Install OpenCode first |
| A git repository | `git rev-parse --is-inside-work-tree` | Initialise git before scaffolding a plugin |
| `gh`, for host-version resolution and CI | `gh --version` | Install and authenticate `gh` |
| npm auth, only for publishing | `npm whoami` | Configure trusted publishing or log in |

## Non-negotiables

1. OpenCode runs on Bun. The plugin executes inside the host process; the host
   provides `@opencode/plugin`, `@opencode/ui`, `@opencode/theme`, `@opentui/*`
   and `solid-js`. Mark the server/TUI modules as `external` in the build; the
   Desktop GUI is a zero-build Psychoscript folder.
2. If a plugin has UI, it must support **both** TUI and Desktop. There is no
   TUI-only or Desktop-only mode for new plugins. A legacy plugin migrated to
   2.6 keeps the surfaces it already had; use `opencode-plugin-migrate-2.6` for
   migration work.
3. User-changeable settings live in the server's `ctx.storage` and are shared
   with TUI and Desktop over RPC. Do not create a separate config file for them.
4. The committed `bun.lock` is the local baseline. CI resolves the Bun and SDK
   versions from the latest stable OpenCode release; it must not pin Bun to a
   stale version.
5. Do not duplicate CI, release or GitHub-template content. Use `node-ci`,
   `draft-release`, `github-templates`, `create-readme` and `renovate`.
6. Every settings surface shows the installed plugin version: the TUI reads
   `tui/version.ts`; the Desktop GUI reads the server's `version` RPC. Keep
   `gui/plugin.toml` `version` in sync with `package.json`. Never hardcode it.
7. New UI plugins target **OpenCode 2.6+** and ship the Desktop GUI as a
   Psychoscript folder: by template convention `gui/plugin.toml` plus
   zero-build `gui/init.tsx`. The export key `./gui-experimental` and the target
   file name `plugin.toml` are fixed; the folder name is configurable. No
   `@opencode/plugin/gui`, Vite, Solid or `dist/gui-experimental.cjs` in the
   GUI. Do not try to support the legacy <2.6 Electron GUI in the same package:
   one `./gui-experimental` target cannot serve both formats; do not use
   conditional exports/bridges, and `engines` is not host-version package
   selection. When migrating an existing plugin, use
   `opencode-plugin-migrate-2.6` and validate/freeze the last legacy release
   for `<2.6`.
8. Preserve existing build customisations and outputs when modifying an
   existing plugin: remove only legacy GUI artifacts (Vite/CJS/.cjs bundle);
   keep custom scripts, assets and generated outputs (`dist/server.js`,
   `dist/tui.js`, declarations) that `exports` or the build depend on. Never
   delete `dist/` wholesale unless the plugin has no exports/build depending on
   it. Do not reorganise the existing tree without user approval.
9. Document capabilities and upgrades. The plugin README must list every
   capability declared in `gui/plugin.toml`, what it grants, why the plugin
   needs it, the Desktop trust prompt/hash re-approval behaviour and how to
   disable the plugin. It must also note that OpenCode's background service
   caches `package.json` entrypoints: after changing `exports`/the GUI target
   (or upgrading a package whose exports changed), restart the service
   (`opencode service restart` or stop/start the service/app), not only the
   Desktop window; stale logs show the old target. Document the 2.6.7+ server
   scoping rules below, including OpenCode Web, remote servers and the hub
   scenario: a server-delivered GUI plugin is confined to its origin, and
   sessions on another server need the plugin installed on that server.
10. Server-scoped GUI plugins (OpenCode 2.6.7+). OpenCode 2.6.7 loads GUI
    plugins from the active server: Desktop loads local paths from its local
    sidecar and remote-server plugins from the server whose session is active;
    OpenCode Web loads the page's own server's plugins. Every server-delivered
    plugin is confined to its originating server (trust, settings/`Store`,
    secrets, `Server.RequestAsync`/`RpcAsync`/`OnEvent`, sessions, servers,
    tabs and system actions). In the GUI never pass `{ server: "*" }` or
    `allServers: true` to `Server.OnEvent` and never call
    `Sessions.List({ server: "*" })`: the host rejects wildcard subscriptions
    with `"Remote plugin cannot subscribe to events from another server"`
    during `defineWindow` and returns an empty list for wildcard session
    lists. Omit the filter and filter `event.serverId` in the callback instead.
    A hub/own-server plugin stays mounted while another server is active but
    cannot read or observe that server (`Sessions.Routed()` and
    `Servers.Current()` are `null`); install the plugin on each server for that
    server's GUI. The `api.md` spec still describes `*` as all connected
    servers; the 2.6.7 host code is authoritative. No capability relaxes this
    in 2.6.7 (#74029 is open and keeps RPC/events pinned).

## Runtime model

- A plugin is a package with one or more entrypoints:
  - `.` — server plugin (`@opencode/plugin`);
  - `./tui` — terminal UI (`@opencode/plugin/tui`, Solid + `@opentui/solid`);
  - `./rpc` — shared RPC contract (`@opencode/plugin/rpc`);
  - `./gui-experimental` — Desktop GUI manifest (`./gui/plugin.toml`).
- Server plugins export `Plugin.define({ id, setup })`. Register behaviour
  through the context domains: `ctx.tool.hook("execute.before", ...)`,
  `ctx.permission.hook("evaluate", ...)` and `ctx.event.subscribe(...)`.
  `setup` returns a cleanup.
- TUI plugins use `Plugin.define` from `@opencode/plugin/tui` and register
  commands with `ctx.keymap.layer`.
- Desktop plugins are **Psychoscript folders**, not a Solid/Vite bundle. The
  package points `./gui-experimental` at a `plugin.toml` (conventionally
  `./gui/plugin.toml`); the export key is fixed, the target file name is fixed
  and the folder name is configurable. The folder holds `plugin.toml` +
  `init.tsx` (or `.js`). OpenCode 2.6.7+ serves the folder from the active
  server: Desktop reads local-path plugins from its local sidecar and
  server-delivered plugins over `GET /api/plugin/gui` (including remote
  `opencode serve` servers), and OpenCode Web uses the server that serves the
  page. Server-delivered plugins are scoped to their origin server; the
  own-server plugins stay mounted while other servers are active (the active
  server wins on ID collision). On 2.6.0–2.6.6 only the local sidecar loaded
  GUI folders. The GUI uses `@opencode/plugin`
  (`plugin.defineWindow`), `@opencode/ui` or JSX primitives, `ctx.Add*`,
  `ctx.GetService`, `Server.RpcAsync`/`Server.OnEvent`, `view.Memo`,
  `ctx.CreateSignal` and `ctx.CreateEditor`. It cannot import npm packages,
  `effect`, `@opencode/client`, `@opencode/plugin/rpc` or Solid, nor import
  files outside the manifest folder.
- If a hybrid plugin shares pure logic between Desktop and server/TUI, keep
  one pure source inside the manifest folder (for example `gui/lib/`) and let
  server/TUI import it, or generate a clean copy with a drift check. Pure RPC
  contract data (types, JSON Schemas, method/event names) belongs in that
  shared pure module; host-bound `Rpc.define(...)` bindings are created
  separately where `@opencode/plugin/rpc` is available (server and TUI). A
  separate protocol folder is optional, not required. Document why the shared
  folder lives under the manifest folder and keep it free of host/Node/Bun
  imports.
- `plugin.toml` declares only the capabilities the plugin needs:
  `capabilities = ["server-write"]` when the GUI calls `Server.RpcAsync`,
  `Server.PairAsync` or a mutating `Server.RequestAsync`; Desktop asks for
  trust for each declared capability. List every `Store.Value`/
  `Store.SessionValue` name under `[[stores]]`.
- Document every declared capability in the plugin README: what it allows, why
  it is required (for example `server-write` for the settings/debug RPCs), the
  Desktop trust prompt and SHA-256 hash re-approval when GUI files change, and
  how to disable the plugin in Settings → Extensions → Plugins. Never declare
  an unused capability.
- Desktop Psychoscript rules that affect every GUI:
  - Render callbacks (`render`, `label`, `show`, `match`) are synchronous;
    read cached data there and start async work with `task.defer`/`task.spawn`.
  - Every `view.Memo` version must include everything the render reads:
    `changed.Version()`, session id/version, locale, theme, pane width and any
    settings/debug state. For `ctx.CreateEditor` fields, also include
    `editor.Version()` so focus, selection and typing redraw; memoizing a field
    without it can leave it unfocusable (typing does not reach it). Update
    state first, then call `changed.Fire()`.
  - Use `Server.Resource(path, version, items?, options?)` for cached GET
    reads inside render; use `Server.RequestAsync`/`Server.RpcAsync` from
    event handlers. `RpcAsync` returns `{ ok, status, json, error }`; unwrap
    `json.output` or `json.data.output`. Event names are
    `rpc.<rpcId>.<eventName>`; inspect `event.data` (some payloads nest under
    `data`/`output`).
  - `Server.OnEvent(prefix)` is a prefix match. Never pass `{ server: "*" }` or
    `allServers: true` from the GUI: a server-delivered plugin gets
    `Remote plugin cannot subscribe to events from another server` during
    `defineWindow`, which aborts the half. Omit the filter (the host uses the
    window's active server for local plugins and pins server-delivered plugins
    to their origin) and filter `event.serverId` in the callback. Likewise
    `Sessions.List({ server: "*" })` returns `[]` for a server-delivered
    plugin; use `Sessions.List()`/`Sessions.Get`/`Sessions.Routed` or an
    explicit server. `Server.RequestAsync`/`RpcAsync`, `Sessions`, `Servers`,
    `Tabs`, `Layout` and `System` actions are confined to the plugin's origin;
    `local:`/`"local"` only works for an own-server plugin. The `api.md` spec
    still says `*` means all connected servers; the 2.6.7 host code rejects it
    for server-delivered plugins. A hub/own-server plugin stays mounted while
    another server is active but sees `Sessions.Routed()`/`Servers.Current()`
    as `null` and cannot read that server's data: install the plugin on each
    server for its GUI.
  - Use `task.delay`/`task.cancel` instead of DOM timers/`AbortController`.
  - Psychoscript has no global `Intl`. Do not use `Intl.*` in the GUI or
    shared pure kernel; use `I18n.Date`/`Number`/`RelativeTime` in the GUI and
    pure `Date`/`Number` formatting in shared code.
  - No DOM, CSS files, HTML markup (`<div>`, `<span>`, `<pre>`), host-internal
    CSS selectors (`[data-component]`, `[data-slot]`, `:has(...)`), Node/Bun
    globals, npm imports, `@opencode/plugin/rpc`, `@opencode/client`, `effect`
    or `solid-js`. Use `ui.*` nodes and semantic tokens; icons live in
    `icons/*.svg`; catalogs live in `locales/*.json` as flat objects with
    `{{name}}` placeholders.
- Local loading: ask the user for explicit confirmation before running
  `opencode plugin add` or editing the global `opencode.json(c)`; those write
  persistent host configuration shared by the Desktop app and all projects.
  After approval, install a published package with `opencode plugin add`
  (writes the global `opencode.json(c)`). For a checkout, add its directory
  path to `plugins` in the global `opencode.json(c)` (configure local paths
  directly; do not assume `opencode plugin add <path>` accepts a directory).
  Never modify the global config or install globally without that approval.
  Desktop loads local-path plugins from its local sidecar; on OpenCode 2.6.7+
  server-delivered plugins also load for active remote `opencode serve`
  sessions and in OpenCode Web. Use `opencode-desktop --plugin-dir <folder>` /
  `--plugin-hot` for local GUI iteration. Restart or reload after plugin or
  config changes.
- New-plugin template layout: `gui/` is the Desktop manifest folder and holds
  the Psychoscript GUI plus its pure shared kernel in `gui/lib/`; `server/`
  holds the server plugin, RPC bindings, storage/debug and version; `tui/`
  holds the TUI entry and TUI clients. There is no `src/` in the new-plugin
  template. Existing plugins being migrated keep their current layout unless
  the user accepts an optional reorganisation; see
  `opencode-plugin-migrate-2.6`.
- GUI module formats (verify against the target host): `.js`/`.jsx` files are
  CommonJS-only (`import`/`export` ESM does not load); `.ts`/`.tsx` are
  zero-build TS/TSX and may use ESM or CommonJS. A `.js`/`.jsx` entry causes the
  host to keep only `.js`/`.jsx` siblings; a `.ts`/`.tsx` entry loads all
  supported script types. The 2.6.3 GUI docs/schema may still show `.js`/
  CommonJS even though the runtime supports `.tsx`; do not convert shared TS to
  CommonJS or hand-write `.d.ts` copies based only on stale docs. Pin `contract`
  to the target host (2.6.3 is `1.21`) and do not use dev-only 1.22 APIs.

## Decide the shape

Ask the user one question before scaffolding:

> Does this plugin have any UI?

- **No** → server-only plugin. No `./tui` or `./gui-experimental`.
- **Yes** → server + TUI + Desktop. Both surfaces ship together.

## Scaffold

From the installed skill directory (use the full path to `scripts/scaffold.mjs`
if your current directory is elsewhere):

```bash
node scripts/scaffold.mjs ../my-plugin --name my-plugin --server
node scripts/scaffold.mjs ../my-plugin --name my-plugin --ui
```

The scaffold copies the matching template, substitutes the name/description,
resolves the current stable OpenCode version and its plugin contract, and
installs `host-bun.sh`, `host-sdk.sh` and `check-host.sh`. It does not create
CI, README or GitHub files.

After scaffolding:

```bash
cd ../my-plugin
bun install
bun run typecheck
bun test
bun run build
bun run check:package   # UI only
```

For CI, load the `node-ci` skill, then apply the host steps below. For a
release, load `draft-release`. For community files, load `github-templates`
(use its canonical templates without repo-specific edits); for the README,
`create-readme`.

## Settings: server storage + RPC

The server owns the canonical settings. TUI and Desktop edit the same object.

- Settings are **per server**. The TUI reads the server it is connected to; the
  Desktop follows the routed session's server and must not reuse a value or
  event from another server. Cache/clear per server and pass `{ server }` in
  `Server.RpcAsync`/`Server.RequestAsync`/`Server.OnEvent` options when needed.
- `Server.RpcAsync` returns `{ ok, status, json, error }`; unwrap the output
  (`json.output` or `json.data.output`). `Server.OnEvent(prefix)` matches
  event prefixes; RPC events are `rpc.<rpcId>.<eventName>` and some payloads
  nest under `event.data`/`output`.
- TUI RPC calls from `ctx.client.rpc(Definition)` take `(input, { location })`.
  Pass the TUI's active location on every method call, including settings
  `get`/`set`/`reset` and debug `write`/`info`/`clear`; read it through a
  getter (`() => ctx.location`) because the client/location can change after a
  server restart. Omitting `location` returns HTTP 400 in OpenCode 2.6. Event
  subscriptions (`.events.on`) take only `{ signal }`, not a location.
- Promise RPC rejections are plain `{ type, message, data? }` objects, not
  `Error` instances. Never format them with bare `String(cause)` (it displays
  `[object Object]`); use a helper that returns a non-empty `Error.message`,
  then the object `message`, then `String(cause)` (see `gui/lib/errors.ts`).
- Refresh on reconnect (`Server.Connected.Connect(...)`) and after a failed
  load with the Connection/Retry action; do not poll with browser timers.

Shared files in the new-plugin template:

- `gui/lib/settings.ts` — `PluginSettings`, defaults, `sanitizeSettings`,
  `settingsFromEnvelope`. Pure and self-contained so the Desktop GUI imports
  `./lib/settings` from inside the manifest folder and server/TUI import
  `../gui/lib/settings`; sanitize on every read and write.
- `gui/lib/contracts.ts` — pure RPC contract data: JSON Schemas, method and
  event names/IDs for settings and debug (`settingsContract`, `debugContract`),
  plus TypeScript types where useful. No host imports; importable by GUI,
  server and TUI.
- `gui/lib/errors.ts` — pure error formatter shared by TUI and Desktop GUI:
  returns a non-empty `Error.message`, then the `message` of plain RPC
  rejection objects, then `String(cause)`. Importable by GUI, server and TUI.
- `server/rpc.ts` — host-bound `Rpc.define(settingsContract)` for server
  registration (and package export `./rpc`).
- `server/debug-rpc.ts` — host-bound `Rpc.define(debugContract)`.
- `server/version.ts` — `import pkg from "../package.json"` and export
  `PLUGIN_VERSION`. Enable `resolveJsonModule`; the Bun build inlines it. The
  server exposes it to the Desktop GUI over the `version` RPC.
- `server/debug.ts` — the server-owned debug log at
  `state/opencode/<id>/debug.log`: append, 1 MiB rotation, clear, private modes.
- `server/index.ts` — server plugin. Store with `ctx.storage.get/set/remove`
  and expose the settings/debug/version RPC handlers. Emit `updated` after
  every write/reset. Imports pure settings/contracts from `../gui/lib/...`.
- `tui/rpc.ts` — TUI-local `Rpc.define(...)` bindings from the same pure
  contracts (do not import `server/rpc.ts`; `Rpc.define` needs
  `@opencode/plugin/rpc`, available in both hosts).
- `tui/settings-client.ts` — one `createSettingsSync` used by the TUI:
  `connect`, `refresh`, `save`, `reset`, event dedupe. The client and location
  are getters, because they change after a server restart; pass
  `{ location: { directory } }` to every settings RPC method (and `callOptions`
  only when a directory is known). Imports settings from `../gui/lib/settings`
  and error formatting from `../gui/lib/errors`.
- `tui/debug-client.ts` — the TUI half: report debug/warn/error lines to the
  server over the `debug` RPC (with `location`), format error causes through the
  shared formatter, and read the path or clear it.
- `tui/tui.tsx` — TUI surface. Register a global palette/slash command with
  `ctx.keymap.layer`; edit with `ctx.ui.dialog.select/prompt/confirm`; pass
  `location: () => ctx.location` to `createSettingsSync` and
  `createDebugClient`.
- `tui/version.ts` — `PLUGIN_VERSION` from `../package.json` for the TUI About
  row.
- `gui/plugin.toml` — Psychoscript manifest: `id`, `name`, `version`,
  `description`, `contract`, `entry = "init.tsx"` (see module-format rules
  above), `capabilities = ["server-write"]`, and `[[stores]]` if used.
- `gui/init.tsx` — Desktop Psychoscript surface: assign
  `module.exports = plugin.defineWindow(...)` (top-level ESM `export default`
  is not readable by the 2.6 host, which reads `__half` on `module.exports`), a
  `ctx.AddSettingsPage` page (General/Debug/Reset/About; connection error with
  Retry), `ctx.AddCommand` with `Layout.OpenSettings("<id>")`, and the version
  from the `version` RPC. It imports `./lib/settings` and `./lib/contracts`,
  talks to the server via `Server.RpcAsync(settingsContract.id, method, input)`
  and `Server.RpcAsync(debugContract.id, method, input)`, refreshes on the `Server.OnEvent("rpc.<id>.settings")` prefix and
  `Server.Connected`, and
  uses `view.Memo`, `changed.Fire()`, `ctx.CreateEditor` + `<field>`,
  `<switch onChange={(event) => event.checked}>`, `System.CopyText`/`Reveal`,
  `Dialog.ConfirmAsync` and `Toast`. It never imports `@opencode/client`,
  `effect`, Solid or `@opencode/plugin/rpc`.

Minimal server shape:

```ts
import { Plugin } from "@opencode/plugin"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "../gui/lib/settings"
import { PLUGIN_VERSION } from "./version"

export default Plugin.define({
  id: "my-plugin",
  async setup(ctx) {
    let notify: ((settings: PluginSettings) => Promise<void>) | undefined

    const registration = await ctx.rpc.register(PluginSettingsRpc, {
      get: async () => ({ settings: sanitizeSettings(await ctx.storage.get("settings")) }),
      set: async (input) => {
        const settings = sanitizeSettings(settingsFromEnvelope(input))
        await ctx.storage.set("settings", settings)
        await notify?.(settings)
        return { settings }
      },
      reset: async () => {
        await ctx.storage.remove("settings")
        const settings = sanitizeSettings(undefined)
        await notify?.(settings)
        return { settings }
      },
      version: async () => ({ version: PLUGIN_VERSION }),
    })

    notify = (settings) => registration.events.emit("updated", { settings })
  },
})
```

Rules:

- `opencode.json` `options` are for static/developer configuration only. They
  are not the settings store and must not be written back to.
- The Desktop page opens from its command via
  `ctx.GetService("Layout").OpenSettings("<id>")`; the page is registered with
  `ctx.AddSettingsPage({ id, title, description, entries, render })`.
- The TUI has no settings-page registry; use a command and native dialogs.
- Both surfaces must show and edit the same values. Test both directions.
- Both surfaces show the installed plugin version: a read-only **Version** row
  in the Desktop **About** section (from the `version` RPC) and a disabled
  **Version** entry in the TUI dialog (from `tui/version.ts`), never hardcoded.
  Keep `gui/plugin.toml` `version` equal to `package.json`.
- If a release replaces `options` with shared settings, import them once during
  setup when no settings exist, write a migration marker, and never re-import
  after a reset.
- Every plugin has an `enabled: boolean` master switch (default `true`, first in
  General). Off disables every runtime contribution; the settings surfaces stay
  available. Plugins that capture data and also have a viewer expose a separate
  `capture: boolean` (default `true`): capture off keeps the viewer and history,
  while `enabled` off hides the runtime and surfaces.
- Add a `debug: boolean` setting in every plugin. It gates `[<id>]` debug lines
  written to `state/opencode/<id>/debug.log` by the server; warn/error lines are
  always written. Cap the file at 1 MiB and rotate to `debug.log.1`.
- Never log prompts, message content, request bodies, tokens, credentials or
  session content. Log events, decisions, counts and safe metadata only.
- When `enabled=false`, show only General (Enabled) and About; hide the functional sections, Debug and Reset, and use a minimal TUI menu (Enabled, Version, Done). When enabled, put General first, then the functional sections, Debug, Reset and About.
  About/version is always the last section on both surfaces.
- Reset lives in a dedicated Reset section with a confirmation; it restores the
  built-in settings (including `enabled`/`capture`) and never deletes stored data.
- Connection failures use one section: **Connection**, row **Server unavailable**,
  and a Retry button.
- The Debug log file row shows `path · size`; expose both from a `debug.info`
  RPC and refresh after Clear.
- Add a reset action that calls the RPC `reset`, which removes the storage key.

## Build

- Template entries: `server/index.ts` (package export `.`), `server/rpc.ts`
  (package export `./rpc`), `tui/tui.tsx` (package export `./tui`). Build with
  `Bun.build` (`target: "bun"`, `format: "esm"`, `sourcemap: "external"`) into
  `dist/server/...` and `dist/tui/...`.
- TUI needs `@opentui/solid/bun-plugin`; otherwise the bundle imports
  `jsx-dev-runtime` and fails at load.
- Declarations: `tsc -p tsconfig.build.json` with `rootDir: "."`, including
  `server/`, `tui/` and `gui/lib/`; outputs live under `dist/server/`,
  `dist/tui/` and `dist/gui/lib/`. Package `exports` `types` paths point there
  (`./dist/server/index.d.ts`, `./dist/tui/tui.d.ts`,
  `./dist/server/rpc.d.ts`). If an existing repository has a different output
  map, preserve its existing generated outputs and update `check-package.ts`
  for that map; do not rewrite custom builds into the template unless asked.
- Desktop GUI: zero-build. `gui/plugin.toml` + `gui/init.tsx` (and pure modules
  such as `gui/lib/settings.ts`/`gui/lib/contracts.ts`) ship as source; there
  is no Vite step and no `dist/gui-experimental.cjs`. The package exports
  `"./gui-experimental": "./gui/plugin.toml"` and `files` includes `gui`.
- `gui/tsconfig.json` extends `@opencode/plugin/gui-experimental/tsconfig.json`
  and is checked with `tsc -p gui/tsconfig.json --noEmit`. Root
  `tsconfig.json` includes `server`, `tui`, `gui/lib`, `test`, `scripts` (not
  `gui/init.tsx`); root `tsconfig.build.json` includes `server`, `tui`,
  `gui/lib` with `rootDir: "."`.
- Keep host-provided modules external in the Bun server/TUI build:
  `@opencode/plugin`, `@opencode/plugin/rpc`, `@opencode/plugin/tui`,
  `@opencode/plugin/tui/context`, `@opencode/theme`, `@opentui/core`,
  `@opentui/solid`, `solid-js`. Do not add `@opencode/plugin/gui`; it was
  removed in 2.6.
- If the plugin service watches `dist`, build into a staging directory and
  rename it into place; deleting `dist` in place makes the running plugin
  observe missing entrypoints. The UI and server templates do the staging swap
  and ignore `.dist-build/`/`.dist-old/`.
- Preserve custom build outputs/assets and custom scripts when adapting an
  existing plugin; only remove the legacy GUI build artefacts.

## Test

```bash
bun run typecheck       # server/TUI + gui/tsconfig.json
bun test
bun run build
bun run check:package   # UI template: exports, manifest, GUI purity/capabilities
```

- `bunfig.toml` preloads `test/preload.ts`, which maps `solid-js` to the client
  build; without it signals do not track in tests.
- Build before tests that import `dist`.
- Run a platform check if the plugin touches paths, SQLite or the filesystem.
- For UI, test settings sanitisation and the RPC/storage round-trip; typecheck
  the GUI against the 2.6 host SDK; `check:package` validates the exports,
  `gui/plugin.toml`, version sync, capabilities/stores, the GUI tsconfig, the
  entry/module format rules, and rejects legacy Vite/CJS/Solid deps, DOM/CSS or
  forbidden GUI imports.
- Test TUI RPC clients with a fake `client.rpc`: every settings/debug method
  call passes `{ location: { directory } }`, and plain-object rejections
  `{ type, message }` reach the toast/error callback as `message`, never
  `[object Object]` (see the template's `test/tui-clients.test.ts`).
- Keep pure modules under `gui/lib` free of host/Node/Bun imports and external
  package imports; `check:package` enforces this for the template layout.
- Validate the Desktop GUI against OpenCode 2.6+: resolve the package's
  `./gui-experimental` to `gui/plugin.toml`, load it with the local sidecar, and
  test the page in Desktop (`opencode plugin add` or `--plugin-dir`, trust
  prompt). On 2.6.7+ also validate the folder when served by a remote
  `opencode serve` or OpenCode Web: fetch `/api/plugin/gui`, confirm the plugin
  loads without a wildcard event error and that settings/debug RPCs stay
  scoped to its server.

## Host compatibility

OpenCode is a Bun binary. The plugin runs in the host's Bun, so CI must use the
host's version:

1. Resolve the newest stable OpenCode release: list
   `repos/anomalyco/opencode/releases?per_page=100`, skip drafts and
   prereleases, and pick the newest tag whose trailing version
   (`opencode-v2.6.1` → `2.6.1`) matches that tag's `package.json` `version`.
   Do not use `releases/latest`: the repo also publishes companion packages
   such as `process-daemon-v0.6.1`.
2. Read that tag's `package.json` `packageManager` (e.g. `bun@1.4.4`).
3. Pass that version to `oven-sh/setup-bun`.
4. `bun install --frozen-lockfile`.
5. In lint/test only, overlay the matching SDK:
   `bun add --no-save --exact @opencode/plugin@<version> @opencode/theme@<version>`.
   `--no-save` keeps `package.json` and `bun.lock` untouched.
6. Set `engines.opencode` to the version you test; new UI plugins require
   OpenCode 2.6 or newer. Keep peer ranges broader only if you intentionally
   support older hosts (never for the Psychoscript Desktop GUI).
7. Locally, `bun run check:host` compares the local Bun with the host.
8. Verify the target host's GUI module support: current 2.6.x runtime supports
   zero-build `.ts`/`.tsx` (2.6.3 runtime/scaffold do), while the GUI docs and
   `plugin.schema.json` may still show CommonJS `.js`. `.js`/`.jsx` are
   CommonJS-only; with a JS entry the host only loads `.js`/`.jsx` siblings.
   Pin `contract` to the target host (2.6.3 is `1.21`); do not use dev-only
   1.22 APIs. Do not attempt dual 2.5/2.6 GUI support in one target or rely on
   conditional exports; freeze the legacy release for `<2.6`.

The scaffold ships `scripts/host-bun.sh`, `scripts/host-sdk.sh` and
`scripts/check-host.sh` for exactly this. It also resolves the host plugin
contract (`contract.json`) for the fetched OpenCode version and writes it into
`gui/plugin.toml`; use `--contract <x.y>` to override.

## CI

Use `node-ci` for the base workflows and guardrails. Then apply the OpenCode
delta.

Replace `node-ci`'s "Install Bun" step with:

```yaml
- name: Resolve host toolchain
  id: host
  env:
    GH_TOKEN: ${{ github.token }}
  run: bash scripts/host-bun.sh

- name: Set up Bun
  uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
  with:
    bun-version: ${{ steps.host.outputs.bun }}

- name: Record toolchain
  run: echo "OpenCode ${{ steps.host.outputs.opencode }} / Bun $(bun --version)" >> "$GITHUB_STEP_SUMMARY"
```

Change the install step to `bun install --frozen-lockfile`. In `lint.yml` and
`test.yml` only, add after the install:

```yaml
- name: Install host SDK
  run: bash scripts/host-sdk.sh "${{ steps.host.outputs.opencode }}"
```

Add path filters: `package.json`, `bun.lock`, `tsconfig*.json`, `gui/**`,
`test/**`. Do not add the SDK overlay to release/npm workflows: the SDK is
external to the published artifact.

## Release

Use `draft-release` for the process. Plugin-specific checks:

- `files` includes `dist`, `gui`, `README.md`, `LICENSE` (and `docs` if
  published).
- `exports["./gui-experimental"]` points at `./gui/plugin.toml`; the other
  exports point at built files with types.
- `gui/plugin.toml` `version` matches `package.json`; `check:package` enforces
  it. Bump both on a release.
- `prepublishOnly` runs typecheck, build and tests (plus `check:package` for
  a UI plugin).
- Publish with npm trusted publishing (OIDC) and `--provenance`.
- README documents every requested capability/trust prompt (what it grants,
  why, hash re-approval, how to disable) and the background-service
  cache/restart caveat for `package.json` `exports`/GUI target changes
  (`opencode service restart`, not only restarting Desktop; stale-target log
  symptoms).
- For a UI plugin, publish the built `dist/` outputs (the template emits
  `dist/server/*.js`, `dist/tui/*.js` and declarations), `gui/plugin.toml`,
  `gui/init.tsx`, `gui/tsconfig.json` and `gui/lib/*` together. Do not publish
  `dist/gui-experimental.cjs`; it is ignored by 2.6.
- New plugins require OpenCode 2.6+. For a legacy migration, validate the last
  release that supports OpenCode <2.6 and document the exact install pin
  (`opencode plugin add <package>@<version>`); do not maintain two GUI versions.

## Local loading

```json
{
  "plugins": [
    {
      "package": "/absolute/path/to/my-plugin",
      "options": {}
    }
  ]
}
```

- Ask the user for explicit confirmation before running `opencode plugin add`
  or editing the global `opencode.json(c)`; these change persistent host
  configuration shared by the Desktop app and all projects.
- For a published package, `opencode plugin add <package>` writes the global
  `opencode.json(c)` used by the Desktop app. For a local checkout, point the
  `plugins` entry at its absolute directory path (or use the CLI's local path
  support if your version provides it). The TUI and server parts also load
  from the server configuration.
- Desktop loads local-path GUI plugins from its **local sidecar** and, since
  OpenCode 2.6.7, server-delivered GUI plugins from the active remote server;
  OpenCode Web loads the page's own server's plugins. A server-delivered plugin
  is scoped to its origin; the hub/page server's plugin stays mounted while
  another server is active but cannot read that server. Install the plugin on
  each server where its GUI is needed.
- For Desktop GUI iteration, `opencode-desktop --plugin-dir <folder>` (and
  `--plugin-hot`) loads the folder directly; approve the trust prompt once.
- For a single-file personal server hook, a `.ts` file in
  `~/.config/opencode/plugins/` is auto-discovered; a UI plugin needs its
  package folder with `gui/plugin.toml`.
- Restart or reload after changing the plugin or config. OpenCode's background
  service caches package entrypoints from `package.json` at startup: after
  changing `exports`/the GUI target or installing a release that changed them,
  restart the service (`opencode service restart` or stop/start the
  service/app), not only the Desktop window. Stale logs show
  `Unsupported ./gui-experimental target` / `ignoring invalid
  ./gui-experimental export` pointing at the old bundle.
- Test both TUI and Desktop when the plugin has UI: open the TUI command and the
  Desktop Settings page, change a value in one, verify the other.

## Pitfalls

- `@opencode/plugin/gui` and `@opencode/plugin/gui/vite` were removed in 2.6 →
  use `gui/plugin.toml` + `gui/init.tsx`; do not add Vite, `vite-plugin-solid`
  or a `dist/gui-experimental.cjs` bundle.
- `./gui-experimental` is the fixed export key and its target must resolve to a
  file named `plugin.toml` (conventionally `./gui/plugin.toml`); `files` must
  include that folder. The folder name itself is configurable. An old `.cjs`
  target is ignored with a warning by 2.6.
- A GUI `.tsx`/`.js` importing npm packages, `effect`, `@opencode/client` or
  Solid fails in the host → only use `@opencode/plugin`, `@opencode/ui`, local
  files and the host services. Call the server with `Server.RpcAsync` and
  refresh with `Server.OnEvent`.
- `Server.RpcAsync` without `capabilities = ["server-write"]` in `plugin.toml`
  fails (contract 1.20+); Desktop also asks the user to trust the capability.
- TUI `client.rpc(...)` method calls without a second `{ location }` argument
  fail with HTTP 400 in OpenCode 2.6 (logs/toasts show `[object Object]` when
  the rejection is formatted with `String(cause)`). Pass the TUI context
  location getter to settings, debug, approvals and command RPC clients, and
  format rejections via the shared object-aware helper.
- A declared capability missing from the README is incomplete documentation:
  the trust prompt asks for each capability and users must know what it grants,
  why it is needed, that approval is tied to the GUI folder hash and how to
  disable it.
- A running 2.6 background service caches package entrypoints from
  `package.json`; after `exports`/GUI target changes (or upgrading a package
  whose exports changed) it keeps resolving the old target until the service
  restarts (`opencode service restart` or stop/start the service/app).
  Restarting only the Desktop window keeps the stale path; logs show the old
  bundle path in `Unsupported ./gui-experimental target` / `ignoring invalid
  ./gui-experimental export`.
- `gui/plugin.toml` changes: keep `id` matching the server plugin id, `version`
  matching `package.json`, and `contract` equal to the host contract resolved by
  the scaffold.
- The Desktop GUI cannot import `@opencode/plugin/rpc` or files outside its
  manifest folder: pure contract data lives in a local module (for example
  `gui/lib/contracts.ts`); server and TUI each call `Rpc.define(...)`
  separately. Do not add a `protocol/` folder by default.
- Settings are per server; do not reuse a settings cache/event from one server
  for another. `Server.RpcAsync` responses need output unwrapping, and
  `rpc.<id>.<event>` event payloads may be nested.
- Render callbacks must stay synchronous; use `task.defer`/`task.spawn` and
  include `changed.Version()` plus all read state in `view.Memo`. Do not use
  DOM timers or `AbortController`.
- No DOM, CSS files, HTML markup, host-internal CSS selectors, Node/Bun
  globals, global `Intl.*`, npm packages, `effect`, `solid-js`,
  `@opencode/client`, or raw CSS/SVG imports in the GUI. Use `ui.*` nodes,
  semantic tokens, `icons/*.svg`, flat `locales/*.json` catalogs and
  `I18n.Date`/`Number`/`RelativeTime` (or pure `Date`/`Number` formatting in
  shared code).
- `.js`/`.jsx` GUI modules are CommonJS-only; ESM `import`/`export` does not
  load. `.ts`/`.tsx` are zero-build supported on 2.6.3 runtime; do not choose
  CommonJS/Strategy B just because the GUI docs/schema still says `.js`.
- One `./gui-experimental` target cannot serve both 2.5 (`.cjs`) and 2.6
  (`plugin.toml`); no conditional exports or bridge. Freeze the legacy release
  and pin the migrated line to tested host version/contract.
- Preserve existing generated outputs (e.g. `dist/server.js`, `dist/tui.js`,
  declarations) and custom build scripts when modifying an existing plugin;
  only remove legacy GUI artifacts. Source layout reorganisation (separate
  `server/`/`tui/`) is optional and needs user approval.
- Template layout is `gui/`, `server/`, `tui/`; `gui/lib/` is the pure shared
  kernel imported by all three. Do not add `src/` back to the new-plugin
  template; migrated plugins keep their existing layout unless accepted.
- `Store.Value`/`Store.SessionValue` state needs matching `[[stores]]` entries
  in `plugin.toml`; `Store.global`/Effect schemas are legacy only.
- If server/TUI import `gui/lib`, keep declaration paths and package `types`
  exports aligned and keep the folder pure (relative imports only).
- `view.Memo` must include the changed state (and `changed.Version()`), plus
  `editor.Version()` for every `ctx.CreateEditor` field in the render; call
  `changed.Fire()` after updating state or the Desktop page will not redraw.
- `ui.field` needs an `Editor` from `ctx.CreateEditor`; listen to
  `editor.Changed`, include `editor.Version()` in the memo version (otherwise
  clicks/typing can fail to focus the field), and guard against echoing the
  loaded value. Give fields inside `ui.settingsRow` a numeric `w`; `w="full"`
  inside the shrink-wrapped control column can collapse the field to its
  padding. `ui.switch` `onChange` gives the new state in `event.checked`.
- Missing `jsx-dev-runtime` → add `@opentui/solid/bun-plugin` to the TUI build.
- `ERR_PACKAGE_PATH_NOT_EXPORTED` → add the missing subpath to `exports`.
- `bun add` rewrites the lockfile → use `--no-save` for CI overlays.
- Deleting `dist` while the plugin service runs → build in staging and swap.
- Importing `bun:sqlite` in Node → it only works in the Bun host.
- TUI-only or Desktop-only UI → not allowed; ship both or no UI.
- Separate config files for UI settings → use `ctx.storage` and RPC.
- Server-delivered GUI plugins are scoped to their origin server (2.6.7+):
  `{ server: "*" }`/`allServers: true` in `Server.OnEvent` and
  `Sessions.List({ server: "*" })` fail or return empty, and RPC/HTTP/session
  data for another server is rejected. Omit wildcard filters, follow the
  active/origin server and filter `event.serverId`; for the hub scenario
  install the plugin on each server, because the hub's mounted copy cannot
  observe other servers' sessions.
- The 2.6 GUI docs/spec still describe `*` as all connected servers and may
  imply local-sidecar-only loading; the 2.6.7 host code is authoritative.
  Document Web/remote/hub behaviour in the plugin README (trust and settings
  are per server; sessions on another server need a copy installed there).

## References

- Built-in Psychoscript plugins in `anomalyco/opencode` under
  `packages/desktop/plugins/` (for example `usage`, `browser`, `goal`) and the
  authoring docs in `packages/desktop/crates/opencode-plugin-spec/docs/`
  (`writing-a-plugin.md`, `api.md`) — the 2.6 GUI patterns.
- The official zero-build TSX starter in
  `packages/desktop/scripts/new-plugin.mjs` — JSX primitives, `task`, services.
- `opencode-plugin-migrate-2.6` — generic migration workflow for existing 2.5
  Solid/Vite plugins (audit, layout/shared-code decisions, mapping, validation).

## Done checklist

- [ ] Surface chosen: server-only, or TUI + Desktop.
- [ ] Settings in `ctx.storage`, shared by RPC; no separate config file.
- [ ] Installed version shown in the TUI (from `tui/version.ts`/`package.json`)
      and Desktop (from the `version` RPC); `gui/plugin.toml` `version` matches
      `package.json`.
- [ ] `gui/plugin.toml` has a valid `contract`, `entry = "init.tsx"`,
      `capabilities` matching actual RPC/request use and `[[stores]]` for any
      Store values; `./gui-experimental` points at it (folder name is
      configurable; the file is `plugin.toml`); `files` includes the folder.
- [ ] README documents every requested capability/trust prompt (what it
      grants, why, hash re-approval, how to disable) and the background-service
      cache/restart caveat for `package.json` `exports`/GUI target changes
      (`opencode service restart`, not only Desktop restart; stale target log
      symptoms). It also documents Web/remote/hub behaviour: per-server trust
      and settings, origin scoping, no wildcard subscriptions, and installing
      the plugin on each server for its sessions.
- [ ] GUI has no `server: "*"`/`allServers: true` in `Server.OnEvent` and no
      `Sessions.List({ server: "*" })`; `check:package` (and the migration
      verifier, when used) rejects them, and the GUI is exercised when served
      by a server on 2.6.7+ (or at least validated for origin-scoped RPC/events).
- [ ] `gui/init.tsx` is zero-build Psychoscript (no `@opencode/plugin/gui`,
      Vite, Solid, `effect`, DOM/CSS, npm imports, `@opencode/client` or
      `@opencode/plugin/rpc`), exports the window half with
      `module.exports = plugin.defineWindow(...)` (no top-level ESM export),
      uses `Server.RpcAsync` + `Server.OnEvent` correctly, `view.Memo` versions
      include all read state + `changed.Fire`, and the settings page covers
      General/Debug/Reset/About/Connection.
- [ ] No `Intl.*` in the GUI or shared pure kernel; dates, numbers and relative
      times use `I18n.Date`/`Number`/`RelativeTime` or pure `Date`/`Number`
      formatting, with a check or test guarding against `Intl`.
- [ ] Pure shared code (`gui/lib/settings.ts`, `gui/lib/contracts.ts`) has one
      source, stays free of host/Node/Bun imports and is documented; pure RPC
      contracts live in `gui/lib/contracts.ts`, while server/TUI bindings call
      `Rpc.define(...)` separately; declaration/type paths are adjusted if
      server/TUI import them.
- [ ] TUI RPC calls pass the active location (`ctx.location` getter) to every
      settings/debug RPC method, and all TUI/GUI error formatters read a plain
      object `message` instead of showing `[object Object]`.
- [ ] Template layout is `gui/`, `server/`, `tui/`; `src/` is not present in a
      newly scaffolded plugin. Existing migrated plugins preserve their layout
      unless the user accepted a reorganisation. Entry/module format matches
      the target host (`.tsx` vs CommonJS `.js`).
- [ ] `gui/tsconfig.json` extends `@opencode/plugin/gui-experimental/tsconfig.json`;
      `bun run typecheck` checks it too.
- [ ] `enabled` master present; `capture` only for capture+viewer plugins.
- [ ] Debug setting, log file/info size, `debug` RPC and Debug section present;
      no content or sensitive settings logged.
- [ ] Reset section with confirmation; Connection section/Retry; About last;
      per-server settings routing tested.
- [ ] `exports`, build, declarations and GUI folder correct; no
      `dist/gui-experimental.cjs` or Vite/Solid GUI deps.
- [ ] Typecheck, tests, build and `check:package` pass (server-only plugins
      include their own package check or skip that UI-only script).
- [ ] Host Bun/SDK/contract resolved dynamically in CI; lockfile frozen.
- [ ] `engines.opencode`, peer and dev dependencies aligned; UI requires 2.6+.
- [ ] Local `opencode.json` entry tested in TUI and Desktop (local-path GUI
      from the sidecar and, on 2.6.7+, server-delivered GUI from a remote
      server/Web, trust prompt approved); `Host.resolve`/`gui/plugin.toml`
      resolves.
- [ ] For a migrated plugin: validate the last legacy <2.6 release, document
      the exact install pin and compatibility table, no dual GUI maintenance.
- [ ] CI generated by `node-ci` plus the OpenCode delta.
- [ ] Release follows `draft-release`; no duplicate process.

## Related skills

- `opencode-plugin-migrate-2.6` 🔒 — migrate an existing 2.5 Solid/Vite GUI
  plugin to 2.6 Psychoscript.
- `node-ci` — base GitHub Actions workflows and guardrails.
- `draft-release` 🔒 — release process.
- `github-templates` — canonical issue/PR templates and CONTRIBUTING; use its
  assets unchanged and update drifted templates (do not copy old `[FEAT]`
  variants or add repo-specific text to the templates).
- `create-readme` — README.
- `renovate` 🔒 — dependency updates.
- `commit-message` — commit messages.
