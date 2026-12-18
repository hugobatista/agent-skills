---
name: opencode-plugin-migrate-2.6
description: >-
  Migrate an existing OpenCode plugin from the legacy 2.5 Solid/Vite Desktop
  GUI to OpenCode 2.6 Psychoscript: audit portability, handle blockers, move
  the GUI to a zero-build plugin.toml folder, keep server/TUI/RPC/settings and
  document the compatibility break. Manual-only: load with
  @opencode-plugin-migrate-2.6.
argument-hint: "Plugin folder (optional; defaults to the current repository)"
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
---

Migrate an existing OpenCode plugin package from 2.5 to 2.6. The Desktop GUI
must become a zero-build Psychoscript folder; the server, TUI, RPC and stored
data must keep working. This skill is for existing repositories only. To create
a new 2.6 plugin, use the `opencode-plugin` skill instead.

The skill is generic: never hardcode plugin names, repository names, authors or
personal paths. Work from the repository passed as the argument (or the current
directory).

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Node.js >= 18 for the skill scripts | `node --version` | Install Node.js |
| Bun | `bun --version` | Install Bun |
| OpenCode >= 2.6 for validation | `opencode --version` | Install OpenCode 2.6.x (or note that only static checks can run now) |
| Git repository with a clean baseline | `git status --short` | Ask the user how to proceed |
| Plugin package | `test -f package.json` in the target | Pass the correct plugin folder |
| `gh` only if resolving the latest host release | `gh --version` | Use an explicit host version instead |

Run the scripts beside this `SKILL.md` from the installed skill directory
(for example `~/.agents/skills/opencode-plugin-migrate-2.6/scripts/`). They are
cross-platform Node ESM and never modify the plugin repository.

## Non-negotiables

1. **Audit first.** Run the portability audit before editing source. If the
   audit reports blockers (DOM APIs, CSS targeting host internals, `effect`
   Schema stores, unsupported native features), stop and present the blocker
   report to the user. Do not silently drop or fake features.
2. **No dual GUI.** The migrated release supports OpenCode 2.6+ with the
   Psychoscript GUI. The last 2.5 release is frozen and documented with an exact
   install pin; do not keep the legacy `.cjs` GUI in the migrated package.
3. **Preserve existing parts.** Keep the server, TUI, RPC, settings, debug,
   storage and data formats that the plugin already has. Do not invent a TUI
   where there was none, and do not remove a part that existed. A repository
   reorganisation (splitting server/TUI folders, renaming trees) is optional
   and separate from the migration.
4. **GUI confinement.** The Desktop loads the folder containing `plugin.toml`
   and imports only files inside that folder (plus `@opencode/plugin`,
   `@opencode/ui` and documented runtime helpers). `./gui-experimental` is the
   fixed export key; its target must resolve to a file named `plugin.toml`.
   The folder name is configurable (`gui/` is the default).
5. **Psychoscript rules.** The GUI has no npm packages, `@opencode/client`,
   `effect`, `solid-js`, DOM/CSS, Node/Bun APIs or bundler asset imports. Use
   `@opencode/plugin`, `@opencode/ui`, local modules inside the manifest
   folder and host services. Declare only the capabilities the plugin needs
   (for example `server-write` for `Server.RpcAsync`).
6. **Single source for shared logic.** Pure logic used by both GUI and
   server/TUI must have one source. Choose the shared-code strategy after the
   audit; do not duplicate domain logic. Document why a shared pure folder
   lives inside the manifest folder if you use that layout.
7. **Contracts and version.** Keep pure RPC schemas/types where the GUI can
   import them; keep host-bound `Rpc.define(...)` bindings in server/TUI code.
   Do not create a separate protocol folder by default. Provide the installed
   version to the GUI through an RPC; never hardcode it, and keep
   `plugin.toml` `version` equal to `package.json`.
8. **Preserve build customisations.** Remove only the legacy GUI build
   (Vite/CJS). Keep custom build steps, extra assets, generated files and
   plugin-specific scripts; adapt them rather than replacing the build with a
   template.
9. **Verify and document.** Run the verification script, typechecks, tests,
   build and package checks; update requirements, compatibility pin, release
   notes and docs. Never publish or tag without explicit authorization.

## Workflow

### Phase 0 — Audit and portability gate

```sh
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir>
# machine-readable:
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir> --json
```

Inspect the report and the source files it names. Produce a short migration map
covering:

- package parts and legacy GUI files/dependencies/scripts;
- GUI surfaces used (settings, commands, panels, slots, menus, titlebar,
  dialogs, toasts, styles, stores, icons, i18n);
- blockers, adaptations and shared pure modules reachable from the GUI;
- existing RPCs, settings storage, debug RPC and version source;
- custom build outputs/assets to preserve.

Read `references/portability-and-blockers.md`. If blockers exist, stop after
the report and ask the user how to proceed. Do not start the port yet.

### Phase 1 — Choose layout and shared-code strategy

Read `references/layout-and-shared-code.md`.

- No shared pure code → create the manifest folder (default `gui/`) with
  `plugin.toml`, entry file, locales/icons and GUI modules.
- Shared pure code → choose Strategy A (move the pure kernel into the manifest
  folder, e.g. `gui/lib/`, and import it from server/TUI), Strategy B
  (synchronise a generated copy with a check), or Strategy C only after a host
  test. Do not choose by hand-duplication.
- Keep pure RPC contract data importable by the GUI; bind it with
  `Rpc.define(...)` separately in the server and TUI, and call it through
  `Server.RpcAsync`/`Server.OnEvent` from the GUI.
- Only split/rename existing folders if the user asks or the shared-code
  strategy requires it.

### Phase 2 — Package, build and CI updates

- Update SDK dependencies to 2.6.x (resolve a pinned host version when asked
  or use the latest stable release), `engines.opencode`/peers to `>=2.6.0`,
  and remove legacy GUI dependencies (`@opencode/plugin/gui`, Vite and its
  Solid plugin; remove test-only DOM helpers if no longer used).
- Point `exports["./gui-experimental"]` at `<manifest-dir>/plugin.toml`; add
  the manifest folder to `files`.
- Remove `vite.config.*`, the legacy GUI tsconfig, GUI build scripts and
  bundle tests. Keep server/TUI/RPC/worker builds and custom outputs.
- Add `<manifest-dir>/tsconfig.json` extending
  `@opencode/plugin/gui-experimental/tsconfig.json`; keep the GUI out of the
  root server/TUI tsconfig and typecheck both programs.
- Update `check-package.ts`, `check-tarball.ts` and CI paths for the new layout;
  set the minimum host job to 2.6.0 (or the chosen minimum) and keep the latest
  stable host job. Preserve host Bun/SDK resolution and lockfile freezing.

### Phase 3 — Port the GUI to Psychoscript

Read `references/2.5-to-2.6-mapping.md` and
`references/settings-rpc-and-events.md`.

- Create `plugin.toml` with id (server id or package name for GUI-only),
  name, version synced with `package.json`, host contract, entry, capabilities
  and `[[stores]]` for any Store values.
- Convert the legacy entry/setup into `plugin.defineWindow((ctx) => ...)`:
  contributions via `ctx.AddCommand/AddPanel/AddSlot/AddMenuItem/AddSettingsPage/`
  `AddTitlebarItem`; services via `ctx.GetService(...)`.
- Port the settings page and any panels/slots/badges/menus/titlebar items using
  `ui.*` nodes and semantic theme tokens. Replace CSS/DOM with UI nodes; if
  CSS targets host internals, stop as a blocker.
- Migrate Solid reactivity to plain state + `ctx.CreateSignal()`, `view.Memo`
  with complete versions, and `task.defer`/`task.spawn`/`task.delay` for async
  work. Render callbacks stay synchronous.
- Replace `@opencode/client`/legacy `ctx.client`/`session.server.client` calls
  with `Server.RpcAsync`/`RequestAsync`/`Resource`/`OnEvent` and the host
  services (`Sessions`, `Servers`, `Models`, `Layout`, `Dialog`, `Toast`,
  `System`, `Theme`, `I18n`).
- Move icons to `<manifest-dir>/icons/*.svg` and translations to
  `<manifest-dir>/locales/en.json` (flat JSON). Use `I18n.T`.
- Replace `Store.global(Schema, ...)` with `Store.Value`/`SessionValue` and
  plain data; add `[[stores]]`.
- Delete legacy GUI files (`src/gui.tsx`, old GUI components/CSS, `debug-section`
  if GUI-only, vite config, `tsconfig.gui.json`). Check no legacy imports
  remain.

### Phase 4 — Server, TUI and RPC bridge

- Keep the server RPC registration and TUI unchanged except for path/import
  updates from the shared-code strategy.
- Ensure settings live in `ctx.storage` and are exposed over RPC with
  `get`/`set`/`reset` and an `updated` event; ensure the GUI reimplemented its
  settings sync with `Server.RpcAsync`/`Server.OnEvent` (debounce, optimistic
  update, echo guard, pending refresh, reconnect, per-server isolation).
- Add a `version` RPC method if absent; the GUI About row must read it, not
  import `package.json`.
- If a debug log exists, keep/add a debug RPC (`info`, `write`, `clear`) and a
  GUI Debug section with path/size, copy, reveal and clear.
- Declare `server-write` only when the GUI uses RPC or mutating requests.
- Document that the Desktop GUI loads from the local sidecar only; the
  server/TUI parts still work with remote servers.

### Phase 5 — Verification, docs and release preparation

```sh
node <skill-dir>/scripts/verify-migration.mjs <plugin-dir>
bun run typecheck
bun run build
bun test
bun run check:package
bun run check:tarball
```

Read `references/validation.md`.

- Confirm the verifier passes (warnings need review) and run any plugin-specific
  checks (`check:platform`, `bench`, `demo`, `screenshots`).
- Validate with an OpenCode 2.6.x host (`opencode plugin check`, local
  `--plugin-dir <manifest-dir> --plugin-hot`, and the Desktop app for visual
  and trust-prompt checks).
- Update README requirements, compatibility table with the frozen `<2.6`
  release pin, release notes stating the breaking GUI change, install/dev docs,
  internals (shared kernel rationale), CONTRIBUTING and screenshots.
- Bump both `package.json` and `plugin.toml` versions together; prepare a draft
  release and wait for explicit approval before publishing.

## Pitfalls

- `./gui-experimental` is an export key, not a folder name; the target must be
  named `plugin.toml`. The manifest folder can be `gui/` or another name.
- The host reads and hashes every file in the manifest folder, including files
  you did not intend as GUI modules. Keep server/TUI outside it unless using a
  deliberate shared-code strategy.
- GUI imports must stay inside the manifest folder; `@opencode/plugin/rpc`,
  `@opencode/client`, `effect`, `solid-js`, Node/Bun and npm packages fail.
- `Rpc.define(contract)` cannot be imported by the GUI. Put pure contract data
  in the GUI folder and bind `Rpc.define` separately in server and TUI.
- CSS files and CSS hacks against host internals do not exist in Psychoscript.
  Host-internal selectors and DOM manipulation are blockers, not quick
  rewrites.
- `Store.global(Schema, ...)` is Effect-based legacy; Psychoscript stores plain
  JSON via `Store.Value` + `[[stores]]`.
- `view.Memo` versions must include every state read by the render
  (`changed.Version()`, session/id, locale, theme, width, settings/debug).
- `ui.field` requires `ctx.CreateEditor`; guard echo when setting text from
  server updates.
- `Server.RpcAsync` and mutating requests need `server-write`; declare only
  capabilities actually used.
- Avoid a catch-all rewrite of custom build scripts; extra assets and generated
  outputs must survive the migration and tarball checks.
- The Desktop GUI only loads from the local sidecar; do not promise it on
  remote servers.

## References

- `references/2.5-to-2.6-mapping.md` — package, API, UI node and service
  conversion tables.
- `references/portability-and-blockers.md` — classification, blocker gate and
  report template.
- `references/layout-and-shared-code.md` — manifest folder, shared pure code
  strategies, contract split and documentation rationale.
- `references/settings-rpc-and-events.md` — server storage/RPC, GUI sync,
  capabilities, version and debug patterns.
- `references/validation.md` — scripts, tests, CI, Desktop checks, docs and
  release checklist.
- OpenCode 2.6 GUI docs: <https://opencode.ai/docs/build/plugins/gui/> and the
  official Psychoscript API reference in `anomalyco/opencode`
  (`packages/desktop/crates/opencode-plugin-spec/docs/`).

## Done checklist

- [ ] Audit run and portability gate clear (or blockers explicitly decided and
      recorded).
- [ ] Shared pure logic has one source; shared folder rationale documented and
      purity guarded if applicable.
- [ ] `exports["./gui-experimental"]` points to an existing `plugin.toml`;
      `files` includes the GUI folder; no Vite/CJS/Solid GUI artifacts remain.
- [ ] `plugin.toml`: id, synced version, valid contract, entry, capabilities,
      `[[stores]]`.
- [ ] GUI folder self-contained: no CSS/DOM, no forbidden imports, valid
      locales/icons and `tsconfig.json` extending the host GUI tsconfig.
- [ ] UI surfaces migrated (settings, panels/slots/badges/menus as present);
      shared settings round-trip with TUI; debug/version present.
- [ ] `verify-migration.mjs`, typecheck (root + GUI), build, tests,
      check-package and check-tarball pass.
- [ ] Validated against an OpenCode 2.6.x host; Desktop trust prompt and GUI
      checked; remote sidecar behaviour documented.
- [ ] Requirements, compatibility pin for the frozen legacy release, release
      notes, internals/CONTRIBUTING and screenshots updated.
- [ ] `package.json` and `plugin.toml` versions synced; draft release prepared
      without publishing.

## Related skills

- `opencode-plugin` — authoring/conventions for new 2.6 plugins (load it
  alongside this migration skill).
- `node-ci` — base CI workflows and guardrails.
- `draft-release` 🔒 — release preparation.
- `github-templates` — canonical issue/PR templates and CONTRIBUTING.
- `create-readme` — README updates.
- `commit-message` — conventional commit messages.
