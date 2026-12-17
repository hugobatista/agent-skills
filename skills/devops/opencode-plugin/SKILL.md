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
   provides `@opencode/plugin`, `@opencode/theme`, `@opentui/*` and `solid-js`.
   Mark those as `external` in the build.
2. If the plugin has UI, it must support **both** TUI and Desktop. There is no
   TUI-only or Desktop-only mode.
3. User-changeable settings live in the server's `ctx.storage` and are shared
   with TUI and Desktop over RPC. Do not create a separate config file for them.
4. The committed `bun.lock` is the local baseline. CI resolves the Bun and SDK
   versions from the latest stable OpenCode release; it must not pin Bun to a
   stale version.
5. Do not duplicate CI, release or GitHub-template content. Use `node-ci`,
   `draft-release`, `github-templates`, `create-readme` and `renovate`.
6. Every settings surface shows the installed plugin version, read from
   `package.json`. Never hardcode it.

## Runtime model

- A plugin is a package with one or more entrypoints:
  - `.` — server plugin (`@opencode/plugin`);
  - `./tui` — terminal UI (`@opencode/plugin/tui`, Solid + `@opentui/solid`);
  - `./rpc` — shared RPC contract (`@opencode/plugin/rpc`);
  - `./gui-experimental` — Desktop GUI (Solid, Vite CJS).
- Server plugins export `Plugin.define({ id, setup })`. Register behaviour
  through the context domains: `ctx.tool.hook("execute.before", ...)`,
  `ctx.permission.hook("evaluate", ...)` and `ctx.event.subscribe(...)`.
  `setup` returns a cleanup.
- TUI plugins use `Plugin.define` from `@opencode/plugin/tui` and register
  commands with `ctx.keymap.layer`.
- Desktop plugins use `Plugin.define` from `@opencode/plugin/gui` and register
  pages/slots/commands with `ctx.add`.
- Local loading: add the package path to `opencode.json` `plugins[].package`,
  or drop a single `.ts` file in `~/.config/opencode/plugins/`. Restart OpenCode
  after changing plugin code or config.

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
resolves the current stable OpenCode version, and installs `host-bun.sh`,
`host-sdk.sh` and `check-host.sh`. It does not create CI, README or GitHub
files.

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
release, load `draft-release`. For community files, load `github-templates`;
for the README, `create-readme`.

## Settings: server storage + RPC

The server owns the canonical settings. TUI and Desktop edit the same object.

Shared files:

- `src/rpc.ts` — `Rpc.define` with `get`, `set`, `reset` and an `updated` event.
  Use JSON Schema; no extra dependency.
- `src/version.ts` — `import pkg from "../package.json"` and export
  `PLUGIN_VERSION`. Enable `resolveJsonModule`; Bun and Vite inline the value.
- `src/settings.ts` — `PluginSettings`, defaults, `sanitizeSettings`,
  `settingsFromEnvelope`. Sanitize on every read and write.
- `src/settings-client.ts` — one `createSettingsSync` used by both UI surfaces:
  `connect`, `refresh`, `save`, `reset`, event dedupe. The client is a getter,
  because it changes after a server restart.
- `src/debug.ts` — the server-owned debug log at
  `state/opencode/<id>/debug.log`: append, 1 MiB rotation, clear, private modes.
- `src/debug-client.ts` — the GUI/TUI half: report debug/warn/error lines to the
  server over the `debug` RPC, and read the path or clear it.
- `src/debug-rpc.ts` — `path`, `write` and `clear` methods for the debug log.
- `src/debug-section.tsx` — the Desktop Debug section: switch, path, copy,
  reveal and clear.
- `src/index.ts` — server plugin. Store with `ctx.storage.get/set/remove` and
  expose the RPC handlers. Emit `updated` after every write/reset.
- `src/tui.tsx` — TUI surface. Register a global palette/slash command with
  `ctx.keymap.layer`; edit with `ctx.ui.dialog.select/prompt/confirm`.
- `src/gui.tsx` + `src/settings-page.tsx` — Desktop surface. Register a
  `SettingsPage` with `ctx.add`; use `ui.SettingsLayout`, `ui.SettingsSection`,
  `ui.SettingsRow`, `ui.Switch` and `ui.TextInput`.

Minimal server shape:

```ts
import { Plugin } from "@opencode/plugin"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "./settings"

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
    })

    notify = (settings) => registration.events.emit("updated", { settings })
  },
})
```

Rules:

- `opencode.json` `options` are for static/developer configuration only. They
  are not the settings store and must not be written back to.
- The Desktop page opens with `ctx.layout.settings("my-plugin")`.
- The TUI has no settings-page registry; use a command and native dialogs.
- Both surfaces must show and edit the same values. Test both directions.
- Both surfaces show the installed plugin version: a read-only **Version** row
  in the Desktop **About** section and a disabled **Version** entry in the TUI
  dialog. Read it from `src/version.ts`, never from a hardcoded string.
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

- Server/TUI: `Bun.build` with `target: "bun"`, `format: "esm"`,
  `sourcemap: "external"`.
- TUI needs `@opentui/solid/bun-plugin`; otherwise the bundle imports
  `jsx-dev-runtime` and fails at load.
- Declarations: `tsc -p tsconfig.build.json` with `emitDeclarationOnly`.
- Desktop: Vite with `gui()` from `@opencode/plugin/gui/vite` and
  `build.emptyOutDir: false`, after the Bun build.
- Keep host-provided modules external:
  `@opencode/plugin`, `@opencode/plugin/rpc`, `@opencode/plugin/tui`,
  `@opencode/plugin/tui/context`, `@opencode/plugin/gui`,
  `@opencode/theme`, `@opentui/core`, `@opentui/solid`, `solid-js`.
- If the plugin service watches `dist`, build into a staging directory and
  rename it into place; deleting `dist` in place makes the running plugin
  observe missing entrypoints.

## Test

```bash
bun run typecheck
bun test
bun run build
bun run check:package   # UI: validates exports and GUI host requires
```

- `bunfig.toml` preloads `test/preload.ts`, which maps `solid-js` to the client
  build; without it signals do not track in tests.
- Build before tests that import `dist`.
- Run a platform check if the plugin touches paths, SQLite or the filesystem.
- For UI, test settings sanitisation and the RPC/storage round-trip; the build
  and `check:package` validate the Desktop bundle.

## Host compatibility

OpenCode is a Bun binary. The plugin runs in the host's Bun, so CI must use the
host's version:

1. Resolve the newest stable OpenCode release: list
   `repos/sst/opencode/releases?per_page=100`, skip drafts and prereleases,
   and pick the newest tag whose trailing version (`opencode-v2.5.1` → `2.5.1`)
   matches that tag's `package.json` `version`. Do not use
   `releases/latest`: the repo also publishes companion packages such as
   `process-daemon-v0.6.1`.
2. Read that tag's `package.json` `packageManager` (e.g. `bun@1.4.4`).
3. Pass that version to `oven-sh/setup-bun`.
4. `bun install --frozen-lockfile`.
5. In lint/test only, overlay the matching SDK:
   `bun add --no-save --exact @opencode/plugin@<version> @opencode/theme@<version>`.
   `--no-save` keeps `package.json` and `bun.lock` untouched.
6. Set `engines.opencode` to the version you test. Keep peer ranges broader only
   if you intentionally support older hosts.
7. Locally, `bun run check:host` compares the local Bun with the host.

The scaffold ships `scripts/host-bun.sh`, `scripts/host-sdk.sh` and
`scripts/check-host.sh` for exactly this.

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

Add path filters: `package.json`, `bun.lock`, `tsconfig*.json`,
`vite.config.ts`, `test/**`. Do not add the SDK overlay to release/npm
workflows: the SDK is external to the published artifact.

## Release

Use `draft-release` for the process. Plugin-specific checks:

- `files` includes `dist`, `README.md`, `LICENSE` (and `docs` if published).
- Every `exports` entry points at a built file with types.
- `prepublishOnly` runs typecheck, build and tests (plus `check:package` for
  a UI plugin).
- Publish with npm trusted publishing (OIDC) and `--provenance`.
- For a UI plugin, publish `dist/*.js`, `dist/*.d.ts` and
  `dist/gui-experimental.cjs` together.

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

- Use the package directory (built `dist`) or a source directory for a
  server-only plugin; OpenCode's Bun runtime can import TypeScript directly.
- For a single-file personal hook, a `.ts` file in
  `~/.config/opencode/plugins/` is auto-discovered.
- Restart OpenCode after changing the plugin or config.
- Test both TUI and Desktop when the plugin has UI: open the TUI command and the
  Desktop Settings page, change a value in one, verify the other.

## Pitfalls

- Missing `jsx-dev-runtime` → add `@opentui/solid/bun-plugin` to the TUI build.
- `ERR_PACKAGE_PATH_NOT_EXPORTED` → add the missing subpath to `exports`.
- `bun add` rewrites the lockfile → use `--no-save` for CI overlays.
- Deleting `dist` while the plugin service runs → build in staging and swap.
- Importing `bun:sqlite` in Node → it only works in the Bun host.
- TUI-only or Desktop-only UI → not allowed; ship both or no UI.
- Separate config files for UI settings → use `ctx.storage` and RPC.

## References

- `hugobatista/opencode-peak-badge` — TUI + Desktop, shared settings via
  `ctx.storage`/RPC.
- `hugobatista/opencode-usage-insights` — RPC, worker, SQLite, heavier UI.
- `hugobatista/opencode-prompt-logger` — staging build, TUI + Desktop viewer.
- `hugobatista/opencode-branch-guard` — server + TUI + Desktop, shared settings
  with free-text policy lists.

## Done checklist

- [ ] Surface chosen: server-only, or TUI + Desktop.
- [ ] Settings in `ctx.storage`, shared by RPC; no separate config file.
- [ ] Installed version shown in the TUI and Desktop settings (from `package.json`).
- [ ] `enabled` master present; `capture` only for capture+viewer plugins.
- [ ] Debug setting, log file/info size, `debug` RPC and Debug section present; no content logged.
- [ ] Reset section with confirmation; Connection section/Retry; About last.
- [ ] `exports`, build, declarations and GUI bundle correct.
- [ ] Typecheck, tests, build and `check:package` pass.
- [ ] Host Bun/SDK resolved dynamically in CI; lockfile frozen.
- [ ] `engines.opencode`, peer and dev dependencies aligned.
- [ ] Local `opencode.json` entry tested in TUI and Desktop (if UI).
- [ ] CI generated by `node-ci` plus the OpenCode delta.
- [ ] Release follows `draft-release`; no duplicate process.

## Related skills

- `node-ci` — base GitHub Actions workflows and guardrails.
- `draft-release` 🔒 — release process.
- `github-templates` — issue/PR templates and CONTRIBUTING.
- `create-readme` — README.
- `renovate` 🔒 — dependency updates.
- `commit-message` — commit messages.
