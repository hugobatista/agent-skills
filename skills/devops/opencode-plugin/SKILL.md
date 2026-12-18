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
author: hugobatista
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
   `src/version.ts`; the Desktop GUI reads the server's `version` RPC. Keep
   `gui/plugin.toml` `version` in sync with `package.json`. Never hardcode it.
7. New UI plugins target **OpenCode 2.6+** and ship the Desktop GUI as a
   Psychoscript folder: `gui/plugin.toml` plus zero-build `gui/init.tsx`. No
   `@opencode/plugin/gui`, Vite, Solid or `dist/gui-experimental.cjs` in the
   GUI. Do not try to support the legacy <2.6 Electron GUI in the same package.
   When migrating an existing plugin, validate the last legacy release that
   supports OpenCode <2.6 and document that exact pinned version and a
   compatibility table.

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
  `init.tsx` (or `.js`). The app loads the folder from the local sidecar only
  (`GET /api/plugin/gui` returns local paths). The GUI uses `@opencode/plugin`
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
- `plugin.toml` declares `capabilities = ["server-write"]` when the GUI calls
  server RPCs through `Server.RpcAsync`; Desktop asks for trust for it.
- Local loading: install the package with `opencode plugin add` (global
  `opencode.json(c)`) or use `opencode plugin add /abs/path` for a checkout.
  Desktop reads GUI plugins from its local sidecar only; server/TUI parts work
  against remote servers. Use `opencode-desktop --plugin-dir <folder>` /
  `--plugin-hot` for local GUI iteration. Restart or reload after plugin or
  config changes.

## Decide the shape

Ask the user one question before scaffolding:

> Does this plugin have any UI?

- **No** → server-only plugin. No `./tui` or `./gui-experimental`.
- **Yes** → server + TUI + Desktop. Both surfaces ship together.

## Scaffold

From the installed skill directory:

```bash
node ~/.agents/skills/opencode-plugin/scripts/scaffold.mjs \
  ../my-plugin --name my-plugin --server

node ~/.agents/skills/opencode-plugin/scripts/scaffold.mjs \
  ../my-plugin --name my-plugin --ui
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

Shared files:

- `src/rpc.ts` — `Rpc.define` with `get`, `set`, `reset`, `version` and an
  `updated` event. Use JSON Schema; no extra dependency.
- `src/version.ts` — `import pkg from "../package.json"` and export
  `PLUGIN_VERSION`. Enable `resolveJsonModule`; the Bun build inlines it. The
  server exposes it to the Desktop GUI over the `version` RPC.
- `src/settings.ts` — `PluginSettings`, defaults, `sanitizeSettings`,
  `settingsFromEnvelope`. Sanitize on every read and write.
- `src/settings-client.ts` — one `createSettingsSync` used by the TUI:
  `connect`, `refresh`, `save`, `reset`, event dedupe. The client is a getter,
  because it changes after a server restart.
- `src/debug.ts` — the server-owned debug log at
  `state/opencode/<id>/debug.log`: append, 1 MiB rotation, clear, private modes.
- `src/debug-client.ts` — the TUI half: report debug/warn/error lines to the
  server over the `debug` RPC, and read the path or clear it.
- `src/debug-rpc.ts` — `info`, `write` and `clear` methods for the debug log.
- `src/index.ts` — server plugin. Store with `ctx.storage.get/set/remove` and
  expose the settings/debug/version RPC handlers. Emit `updated` after every
  write/reset.
- `src/tui.tsx` — TUI surface. Register a global palette/slash command with
  `ctx.keymap.layer`; edit with `ctx.ui.dialog.select/prompt/confirm`.
- `gui/plugin.toml` — Psychoscript manifest: `id`, `name`, `version`,
  `description`, `contract`, `entry = "init.tsx"`,
  `capabilities = ["server-write"]`.
- `gui/init.tsx` — Desktop Psychoscript surface: `plugin.defineWindow`, a
  `ctx.AddSettingsPage` page (General/Debug/Reset/About; connection error with
  Retry), `ctx.AddCommand` with `Layout.OpenSettings("<id>")`, and the version
  from the `version` RPC. It talks to the server only via
  `Server.RpcAsync("<id>.settings", method, input)` and
  `Server.RpcAsync("<id>.debug", method, input)`; it refreshes on
  `Server.OnEvent("rpc.<id>.settings").Connect(...)`. It uses `view.Memo` and
  `changed.Fire()` for redraws, `ctx.CreateEditor` + `<field>` for text,
  `<switch onChange={(event) => event.checked}>`, `System.CopyText`/`Reveal`,
  `Dialog.ConfirmAsync` and `Toast`. It never imports `@opencode/client`,
  `effect` or Solid.

Minimal server shape:

```ts
import { Plugin } from "@opencode/plugin"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "./settings"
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
  **Version** entry in the TUI dialog (from `src/version.ts`), never hardcoded.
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

- Server/TUI/RPC: `Bun.build` with `target: "bun"`, `format: "esm"`,
  `sourcemap: "external"`.
- TUI needs `@opentui/solid/bun-plugin`; otherwise the bundle imports
  `jsx-dev-runtime` and fails at load.
- Declarations: `tsc -p tsconfig.build.json` with `emitDeclarationOnly`.
- Desktop GUI: zero-build. `gui/plugin.toml` + `gui/init.tsx` ship as source;
  there is no Vite step and no `dist/gui-experimental.cjs`. The package exports
  `"./gui-experimental": "./gui/plugin.toml"` and `files` includes `gui`.
- `gui/tsconfig.json` extends `@opencode/plugin/gui-experimental/tsconfig.json`
  and is checked with `tsc -p gui/tsconfig.json --noEmit`; keep the root
  `tsconfig.json` excluding `gui`.
- Keep host-provided modules external in the Bun server/TUI build:
  `@opencode/plugin`, `@opencode/plugin/rpc`, `@opencode/plugin/tui`,
  `@opencode/plugin/tui/context`, `@opencode/theme`, `@opentui/core`,
  `@opentui/solid`, `solid-js`. Do not add `@opencode/plugin/gui`; it was
  removed in 2.6.
- If the plugin service watches `dist`, build into a staging directory and
  rename it into place; deleting `dist` in place makes the running plugin
  observe missing entrypoints.

## Test

```bash
bun run typecheck       # server/TUI + gui/tsconfig.json
bun test
bun run build
bun run check:package   # exports, gui/plugin.toml, version sync, capabilities
```

- `bunfig.toml` preloads `test/preload.ts`, which maps `solid-js` to the client
  build; without it signals do not track in tests.
- Build before tests that import `dist`.
- Run a platform check if the plugin touches paths, SQLite or the filesystem.
- For UI, test settings sanitisation and the RPC/storage round-trip; typecheck
  the GUI against the 2.6 host SDK; `check:package` validates the `gui/` folder,
  `plugin.toml`, version sync, `server-write` capability and the absence of
  Vite/Solid/CJS bundles.
- Validate the Desktop GUI against OpenCode 2.6+: resolve the package's
  `./gui-experimental` to `gui/plugin.toml`, load it with the local sidecar, and
  test the page in Desktop (`opencode plugin add` or `--plugin-dir`, trust
  prompt). The GUI loads from the local sidecar only.

## Host compatibility

OpenCode is a Bun binary. The plugin runs in the host's Bun, so CI must use the
host's version:

1. Resolve the newest stable OpenCode release: list
   `repos/sst/opencode/releases?per_page=100`, skip drafts and prereleases,
   and pick the newest tag whose trailing version (`opencode-v2.6.1` → `2.6.1`)
   matches that tag's `package.json` `version`. Do not use
   `releases/latest`: the repo also publishes companion packages such as
   `process-daemon-v0.6.1`.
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
- For a UI plugin, publish `dist/*.js`, `dist/*.d.ts`, `gui/plugin.toml`,
  `gui/init.tsx` and `gui/tsconfig.json` together. Do not publish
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

- Prefer `opencode plugin add /absolute/path/to/my-plugin` (or the package name
  once published); it writes the global `opencode.json(c)` used by the Desktop
  app. The TUI and server parts also load from the server configuration.
- Desktop loads GUI plugins only from its **local sidecar**; a plugin installed
  only on a remote server has no Desktop GUI (its TUI/server parts still work).
- For Desktop GUI iteration, `opencode-desktop --plugin-dir <folder>` (and
  `--plugin-hot`) loads the folder directly; approve the trust prompt once.
- For a single-file personal server hook, a `.ts` file in
  `~/.config/opencode/plugins/` is auto-discovered; a UI plugin needs its
  package folder with `gui/plugin.toml`.
- Restart or reload after changing the plugin or config.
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
- `gui/plugin.toml` changes: keep `id` matching the server plugin id, `version`
  matching `package.json`, and `contract` equal to the host contract resolved by
  the scaffold.
- `view.Memo` must include the changed state (and `changed.Version()`); call
  `changed.Fire()` after updating state or the Desktop page will not redraw.
- `ui.field` needs an `Editor` from `ctx.CreateEditor`; listen to
  `editor.Changed` and guard against echoing the loaded value. `ui.switch`
  `onChange` gives the new state in `event.checked`.
- Missing `jsx-dev-runtime` → add `@opentui/solid/bun-plugin` to the TUI build.
- `ERR_PACKAGE_PATH_NOT_EXPORTED` → add the missing subpath to `exports`.
- `bun add` rewrites the lockfile → use `--no-save` for CI overlays.
- Deleting `dist` while the plugin service runs → build in staging and swap.
- Importing `bun:sqlite` in Node → it only works in the Bun host.
- TUI-only or Desktop-only UI → not allowed; ship both or no UI.
- Separate config files for UI settings → use `ctx.storage` and RPC.
- Desktop GUI only loads from the local sidecar → do not promise GUI on remote
  servers.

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
- [ ] Installed version shown in the TUI (from `package.json`) and Desktop
      (from the `version` RPC); `gui/plugin.toml` `version` matches
      `package.json`.
- [ ] `gui/plugin.toml` has a valid `contract`, `entry = "init.tsx"`,
      `capabilities = ["server-write"]`; `./gui-experimental` points at it;
      `files` includes `gui`.
- [ ] `gui/init.tsx` is zero-build Psychoscript (no `@opencode/plugin/gui`,
      Vite, Solid, `effect` or npm imports), uses `Server.RpcAsync` +
      `Server.OnEvent`, `view.Memo` + `changed.Fire`, and the settings page
      covers General/Debug/Reset/About/Connection.
- [ ] `gui/tsconfig.json` extends `@opencode/plugin/gui-experimental/tsconfig.json`;
      `bun run typecheck` checks it too.
- [ ] `enabled` master present; `capture` only for capture+viewer plugins.
- [ ] Debug setting, log file/info size, `debug` RPC and Debug section present; no content logged.
- [ ] Reset section with confirmation; Connection section/Retry; About last.
- [ ] `exports`, build, declarations and `gui/` folder correct; no
      `dist/gui-experimental.cjs` or Vite/Solid GUI deps.
- [ ] Typecheck, tests, build and `check:package` pass.
- [ ] Host Bun/SDK/contract resolved dynamically in CI; lockfile frozen.
- [ ] `engines.opencode`, peer and dev dependencies aligned; UI requires 2.6+.
- [ ] Local `opencode.json` entry tested in TUI and Desktop (GUI from the local
      sidecar, trust prompt approved); `Host.resolve`/`gui/plugin.toml` resolves.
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
