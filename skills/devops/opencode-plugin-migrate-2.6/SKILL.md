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

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| Node.js >= 18 for the skill scripts | `node --version` | Install Node.js |
| Bun | `bun --version` | Install Bun |
| OpenCode >= 2.6 for validation | `opencode --version` | Install OpenCode 2.6.x (or note that only static checks can run now) |
| Git repository with a clean baseline | `git status --short` | Ask the user how to proceed |
| Dedicated topic branch (or approved new branch) | `git branch --show-current` and branch preflight | Propose a branch; do not edit the default branch |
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
   One `./gui-experimental` target cannot serve both 2.5 (`.cjs`/`.js`) and 2.6
   (`plugin.toml`); do not attempt conditional exports or a bridge. `engines`
   is not host-version package selection: users pin the legacy release on
   `<2.6`.
3. **Preserve existing parts and layout, except native-covered behavior.** Keep
   the server, TUI, RPC, settings, debug, storage and data formats that the
   plugin already has; do not invent a TUI where there was none. OpenCode 2.6 is
   a Desktop rewrite: if the host now provides a legacy GUI feature natively
   (for example per-session scroll memory/restore), classify it as Remove
   (native), confirm with the user, and drop its DOM shim/store/obsolete
   settings instead of recreating it. Keep the existing source tree by default;
   splitting `server/`/`tui/` is an optional phase to propose to the user (see
   the layout reference).
4. **GUI confinement.** The Desktop loads the folder containing `plugin.toml`
   and imports only files inside that folder (plus `@opencode/plugin`,
   `@opencode/ui` and documented runtime helpers). `./gui-experimental` is the
   fixed export key; its target must resolve to a file named `plugin.toml`.
   The folder name is configurable (`gui/` is the default).
5. **Psychoscript rules.** The GUI has no npm packages, `@opencode/client`,
   `effect`, `solid-js`, DOM/CSS, Node/Bun APIs or bundler asset imports. Use
   `@opencode/plugin`, `@opencode/ui`, local modules inside the manifest
   folder and host services. Declare only the capabilities the plugin needs
   (for example `server-write` for `Server.RpcAsync`). Psychoscript does not
   expose the global `Intl` object: do not use `Intl.*` in the GUI or in a
   shared pure kernel it imports. Format localized dates, numbers and relative
   times with `I18n.Date`/`I18n.Number`/`I18n.RelativeTime` in the GUI, or
   deterministic `Date`/`Number` formatting in pure shared code.
6. **Single source for shared logic.** Pure logic used by both GUI and
   server/TUI must have one source. Choose the shared-code strategy after the
   audit; do not duplicate domain logic. Document why a shared pure folder
   lives inside the manifest folder if you use that layout.
7. **Contracts and version.** Keep pure RPC schemas/types where the GUI can
   import them; keep host-bound `Rpc.define(...)` bindings in server/TUI code.
   Do not create a separate protocol folder by default. Provide the installed
   version to the GUI through an RPC; never hardcode it, and keep
   `plugin.toml` `version` equal to `package.json`.
8. **Preserve build customisations and outputs.** Remove only the legacy GUI
   build (Vite/CJS). Keep custom build steps, extra assets, plugin-specific
   scripts and existing generated outputs such as `dist/server.js`/
   `dist/tui.js` when the package exports use them; adapt rather than replacing
   the build with a template. Never delete `dist/` wholesale unless the plugin
   has no exports/build depending on it.
9. **Verify and document.** Run the verification script, typechecks, tests,
   build and package checks; update requirements, compatibility pin, release
   notes and docs. Document every capability requested in `plugin.toml` and the
   Desktop trust prompt in the plugin README (what it grants, why it is needed,
   hash re-approval and how to disable). Document OpenCode Web, remote-server
   and hub behaviour (see rule 10). Document that OpenCode's background service
   caches `package.json` entrypoints: after changing `exports` or upgrading
   from a legacy GUI, restart the service (`opencode service restart` or
   stop/start the service/app), not only the Desktop window. Never publish or
   tag without explicit authorization.
10. **Server-scoped GUI plugins (OpenCode 2.6.7+).** The migrated GUI may be
    served by a server: Desktop loads local-path plugins from its local sidecar
    and server-delivered plugins from the active server (including remote
    `opencode serve` servers); OpenCode Web loads the page's own server's
    plugins. Server-delivered plugins are confined to their originating server
    (trust, settings/`Store`, secrets, `Server.RequestAsync`/`RpcAsync`/
    `OnEvent`, sessions, servers, tabs, system actions). In the GUI, never pass
    `{ server: "*" }` or `allServers: true` to `Server.OnEvent` and never call
    `Sessions.List({ server: "*" })`: the host rejects wildcard subscriptions
    with `"Remote plugin cannot subscribe to events from another server"`
    during `defineWindow` and returns an empty list for wildcard session lists.
    Omit the filter and filter `event.serverId` in the callback instead. A
    hub/own-server plugin stays mounted while another server is active but
    cannot read or observe that server (`Sessions.Routed()` and
    `Servers.Current()` are `null`); install the plugin on each server for its
    sessions. The `api.md` spec still describes `*` as all connected servers;
    the 2.6.7 host code is authoritative, and no capability relaxes this in
    2.6.7 (#74029 is open and keeps RPC/events pinned).

## Workflow

### Explain before asking

The references explain the new model to the agent; the **user has not seen
them**. Before presenting a migration plan or asking any question about the
branch, strategies, layout or module format, put a short explanation in the
conversation:

1. **Why a decision is needed.** OpenCode 2.6 Desktop loads the GUI from the
   folder containing `plugin.toml` and can import only files inside that folder
   (no npm, `@opencode/client`, `effect`, `solid-js`, Node/Bun or DOM). The
   server and TUI still run as normal modules and can share pure code in
   `src/`. If the GUI imports pure logic also used by server/TUI, that logic
   must be reachable inside the GUI manifest folder, copied there, or the
   manifest must live in a folder that already contains it.
2. **The strategies in plain terms** (a small table: what each does and its
   tradeoff):
   - **A — move the pure kernel into `<manifest-dir>/lib`** as the single
     source; server/TUI import it too (default when the host supports TS/TSX).
   - **B — keep `src/` canonical and generate a checked copy** into
     `<manifest-dir>/lib` (extra sync/drift check and packaged copy).
   - **C — put `plugin.toml` in an existing source folder** such as `src/`
     (no move/copy, but the host reads/hashes server+TUI files too).
   - **E — duplicate the logic** (avoid: TUI and Desktop drift).
3. **Your recommendation and the reason** (normally A), then the concrete
   tree/plan as a consequence of the explanation.
4. Only after that, ask a decision question if one is genuinely needed. A
   `question` tool prompt must be self-contained: repeat the context,
   baseline recommendation and tradeoff in the question text, not just a bare
   "do you want option X?". A branch proposal must include the current and
   default branches, why isolation is recommended, any dirty files, the
   proposed branch name and command.
5. **The optional `src/ → server/ + tui/` layout reorganisation is a later,
   separate offer.** First present the baseline plan (keep existing `src/` and
   move only the shared pure kernel into `<manifest-dir>/lib`). Then, if
   useful, explain the optional refactor and its tradeoff (clearer Psychoscript
   dependency boundaries vs larger changes to exports/build/tsconfig/tests) and
   ask whether the user wants it as an additional phase. Never open with this
   question before explaining the shared-code problem and strategies; never
   apply it without explicit acceptance.

### Git branch preflight

Run this before the audit or any edit; keep it read-only:

```sh
git rev-parse --is-inside-work-tree
git branch --show-current
git status --short
git symbolic-ref --quiet --short refs/remotes/origin/HEAD
```

If `origin/HEAD` is absent, resolve the default branch from the remote/default
convention (`main`/`master`). Do not fetch or modify refs during preflight.

- **Dedicated topic branch:** a non-default, non-detached branch whose name or
  commits relate to this migration (package/plugin slug, `2.6`, migration,
  Psychoscript or GUI). State the branch in the report and continue.
- **Default branch or detached HEAD:** do not edit. Propose a dedicated branch
  before making changes.
- **Unrelated non-default branch:** do not assume it should be reused and do
  not switch silently. Ask whether to use it or create a dedicated branch.
- **Dirty working tree:** never create/switch branches, stash, rebase or
  checkout automatically. Report `git status --short` and ask how to proceed.

Follow the repository's existing branch naming convention when evident.
Otherwise derive `<plugin-slug>` from the package name (scope stripped,
lowercase slug) and suggest `feat/<plugin-slug>` or `feat/<plugin-slug>-2.6`
to avoid collisions. Check local and remote branch names; if the name is
taken, propose another instead of reusing it. Ask for explicit approval of the
self-contained proposal (`git switch -c <branch>`) before creating or
switching. Never commit, push, fetch or rebase as part of the preflight.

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
- custom build outputs/assets to preserve;
- current branch state and any proposed new branch from the preflight.

Native capability delta (do this before classifying a DOM/CSS feature as a
blocker to recreate):

- Check the target 2.6.x source, docs and upstream issues/PRs for native
  coverage. Upstream issues can be closed as outdated after the Rune rewrite
  rather than fixed in the old code; for example Desktop 2.6 already keeps and
  restores session scroll positions natively.
- Classify each feature **Keep**, **Adapt**, or **Remove (native)**; record the
  native settings that replace removed plugin options.
- Confirm removals with the user, document breaking changes and old settings
  mapping, and state that data the new host no longer reads is not migrated or
  deleted.

Read `references/portability-and-blockers.md`. If blockers exist, stop after
the report and ask the user how to proceed. Do not start the port yet.

### Phase 1 — Choose layout and shared-code strategy

Read `references/layout-and-shared-code.md` and follow **Explain before
asking**. Present the limitation, the strategy table, your recommendation and
the baseline tree before asking anything.

- No shared pure code → create the manifest folder (default `gui/`) with
  `plugin.toml`, entry file, locales/icons and GUI modules.
- Shared pure code → **Strategy A is the default** when the target host
  supports `.ts`/`.tsx` (2.6.3 runtime/scaffold do): move the pure kernel into
  the manifest folder (e.g. `gui/lib/*.ts`) and import it from server/TUI.
  Use Strategy B only if the user/repo requires keeping the existing source
  tree canonical or the target host demonstrably cannot load shared TS modules;
  generated copies must use the format the host accepts (do not blindly assume
  CommonJS). Use Strategy C only after a host test.
- Do not choose Strategy B merely because the package is `"type": "module"` or
  because the GUI docs/schema still says CommonJS `.js`; verify the target
  host runtime and contract first (2.6.3 runtime accepts TS/TSX; 2.6.3 schema/
  docs lag).
- Keep pure RPC contract data importable by the GUI; bind it with
  `Rpc.define(...)` separately in the server and TUI, and call it through
  `Server.RpcAsync`/`Server.OnEvent` from the GUI.
- After the explanation and baseline strategy/plan are on the table, offer
  the **optional layout reorganisation phase** (splitting `src/` into
  `server/`, `tui/` and optional `protocol/`) as a separate, later decision.
  Spell out the benefit (clearer dependency boundaries under Psychoscript) and
  the cost (larger refactor across exports/build/tsconfig/tests). Do not ask
  the layout question first or without that context; only perform it if the
  user accepts.

### Phase 2 — Package, build and CI updates

- Update SDK dependencies to 2.6.x (resolve a pinned host version when asked
  or use the latest stable release), set `engines.opencode`/peers to the
  minimum host actually required (for example `>=2.6.3` when using contract
  1.21/2.6.3 features; do not lower docs/CI to `>=2.6.0` without checking),
  and remove legacy GUI dependencies (`@opencode/plugin/gui`, Vite and its
  Solid plugin; remove test-only DOM helpers if no longer used).
- Point `exports["./gui-experimental"]` at `<manifest-dir>/plugin.toml`; add
  the manifest folder to `files`.
- Remove `vite.config.*`, the legacy GUI tsconfig, GUI build scripts and
  bundle tests. Keep server/TUI/RPC/worker builds and custom outputs.
- Add `<manifest-dir>/tsconfig.json` extending
  `@opencode/plugin/gui-experimental/tsconfig.json`; keep the GUI out of the
  root server/TUI tsconfig and typecheck both programs.
- Choose the entry/module format against the target host: use `init.tsx` (or
  `init.ts`) for zero-build TS/TSX when supported; use `init.js` CommonJS only
  when the target truly requires it (`.js`/`.jsx` are CommonJS-only and host
  only keeps `.js`/`.jsx` siblings for a JS entry). For a `.ts`/`.tsx` entry,
  assign the half with `module.exports = plugin.defineWindow(...)` and avoid
  top-level ESM `export`: the 2.6.3 host reads `__half` directly on
  `module.exports`, so `export default` lowers to `exports.default` and fails
  startup. Other modules in the manifest folder may use ESM `import`/`export`.
  Pin `contract` to the target host (2.6.3 is 1.21); do not use dev-only
  contract 1.22 APIs.
- Update `check-package.ts`, `check-tarball.ts` and CI paths for the new layout;
  set the minimum host job to the chosen minimum (for example 2.6.3 when using
  contract 1.21 APIs) and keep the latest stable host job. Preserve host Bun/SDK resolution and lockfile freezing.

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
- If the legacy GUI read or drove the session timeline/scroll DOM, check the
  host `Timeline` service (`Turns`, `ActiveMessage`, `ActiveMessageChanged`,
  `Changed`, `ScrollToMessage`) before calling it a blocker. It is message
  anchor only with header/anchor timing caveats; if Desktop 2.6 already provides
  the behavior natively, remove the shim. See `references/2.5-to-2.6-mapping.md`.
- Settings page layout: keep row descriptions short and put per-option
  explanations in a separate `ui.col`/`ui.rich` block inside the same
  `ui.settingsList` (or separate cards per group); do not use long
  `ui.settingsRow` paragraphs or CSS alignment hacks.
- Migrate Solid reactivity to plain state + `ctx.CreateSignal()`, `view.Memo`
  with complete versions, and `task.defer`/`task.spawn`/`task.delay` for async
  work. Render callbacks stay synchronous.
- Replace `@opencode/client`/legacy `ctx.client`/`session.server.client` calls
  with `Server.RpcAsync`/`RequestAsync`/`Resource`/`OnEvent` and the host
  services (`Sessions`, `Servers`, `Models`, `Layout`, `Dialog`, `Toast`,
  `System`, `Theme`, `I18n`).
- Scope every GUI subscription and query to the originating server (2.6.7+):
  omit the filter on `Server.OnEvent`/`Sessions.List` (or pass an explicit
  server) and filter `event.serverId`; never use `{ server: "*" }`,
  `allServers: true` or `Sessions.List({ server: "*" })` in the GUI, because a
  server-delivered plugin throws or gets an empty list. Keep RPC/HTTP/session
  calls to the active/origin server and wrap `System.OpenExternal`/`Reveal` so
  a hub plugin mounted on another server does not throw uncaught.
- Respect the 250 ms Psychoscript slice. Never pass full stored records or
  other multi-megabyte values into the GUI, and never run unbounded
  serialisation, sanitisation or loops in a render callback. Return bounded
  previews from server RPCs and pull expanded content in small chunks; keep
  list/session resolution to one item (`Sessions.Routed`/`Sessions.Get`)
  instead of scanning all sessions with `Sessions.List` during render.
- Move icons to `<manifest-dir>/icons/*.svg` and translations to
  `<manifest-dir>/locales/en.json` (flat JSON). Use `I18n.T`.
- Audit date, number and relative-time formatting: replace `Intl.*` in GUI
  code and shared pure modules. Psychoscript has no global `Intl`; a
  `try/catch` fallback around `new Intl.DateTimeFormat(...)` can silently
  return placeholders (for example a dash instead of a date) on Desktop while
  the TUI still works. Use `I18n.Date`/`Number`/`RelativeTime` in the GUI or
  pure formatters using `Date`/`Number` methods in the shared kernel, and add a
  regression test with `Intl` absent or a static guard against `Intl.*`.
- Replace `Store.global(Schema, ...)` with `Store.Value`/`SessionValue` and
  plain data; add `[[stores]]`.
- Delete legacy GUI files (`src/gui.tsx`, old GUI components/CSS, `debug-section`
  if GUI-only, vite config, `tsconfig.gui.json`). Check no legacy imports
  remain. If the 2.6.3 host is being used with TS/TSX, prefer `init.tsx` and
  pure TS modules over converting shared code to CommonJS/`.d.ts` copies.
- Preserve existing non-GUI generated outputs (e.g. `dist/server.js`,
  `dist/tui.js`, declarations) and custom scripts/assets; only remove the
  legacy GUI bundle.

### Phase 4 — Server, TUI and RPC bridge

- Keep the server RPC registration and TUI unchanged except for path/import
  updates from the shared-code strategy.
- TUI RPC calls from `ctx.client.rpc(Definition)` take `(input, { location })`.
  Pass the active TUI location as the second argument on every method call
  (`rpc.get({}, options)` with `{ location: { directory } }` when a directory is
  known); read it through a getter (`() => ctx.location`) because the client and
  location can change after a server restart. Omitting the location makes
  OpenCode 2.6 reject the call with HTTP 400. Cover settings
  `get`/`set`/`reset`, debug `write`/`info`/`clear`, approvals, status/play/stop
  actions and diagnostics. Event subscriptions (`.events.on`) take only
  `{ signal }`, not a location.
- Format thrown values and RPC rejections with a shared object-aware helper:
  return a non-empty `Error.message`, then the `message` of a plain object
  rejection (`{ type, message, data? }`), then `String(cause)`. Do not use bare
  `cause instanceof Error ? cause.message : String(cause)`: promise RPC
  rejections are plain objects, so `String(cause)` shows `[object Object]`.
  Apply the helper in TUI settings/debug/approvals/dialog error paths, Desktop
  GUI error paths and debug log error details.
- Ensure settings live in `ctx.storage` and are exposed over RPC with
  `get`/`set`/`reset` and an `updated` event; ensure the GUI reimplemented its
  settings sync with `Server.RpcAsync`/`Server.OnEvent` (debounce, optimistic
  update, echo guard, pending refresh, reconnect, per-server isolation). On a
  server switch, cancel pending timers, discard in-flight saves/resets and
  refreshes from the old epoch, and filter event payloads by `event.serverId`.
  Guard async actions (start/stop, reset, diagnostics, debug info/clear,
  version/status) with the server generation and reset busy flags on switch.
- Add a `version` RPC method if absent; the GUI About row must read it, not
  import `package.json`.
- If a debug log exists, keep/add a debug RPC (`info`, `write`, `clear`) and a
  GUI Debug section with path/size, copy, reveal and clear. Refresh `info`
  after confirmed settings writes/resets that can add log lines, not only on
  mount and clear; clear the active log and rotated backups (for example
  `debug.log.1`); and capture the pre-mutation debug flag when a reset restores
  logging off so its log entry is not gated by the post-reset value.
- Declare `server-write` only when the GUI uses RPC or mutating requests.
- Document every capability requested in `gui/plugin.toml` in the plugin
  README: what it allows, why the plugin needs it (for example `server-write`
  for settings/debug RPCs), that the Desktop trust prompt shows the manifest
  folder provenance and asks again when its files change, and how to disable
  the plugin in Settings → Extensions → Plugins.
- Document OpenCode Web, remote servers and the hub: since 2.6.7 Desktop
  loads local-path GUIs from its sidecar and server-delivered GUIs from the
  active server (including remote `opencode serve`), and Web loads the page
  server's GUI. On 2.6.0–2.6.6 only the local sidecar loads GUIs. Server-delivered
  plugins are isolated per origin (trust, settings/`Store`, secrets, RPC/events,
  sessions) and reject wildcard subscriptions; a hub/page-server plugin stays
  mounted while another server is active but cannot read or observe that
  server, so install the plugin on each server for its sessions. Cross-server
  live data is not supported in 2.6.7 (#74029 tracks navigation-only relief).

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
  and trust-prompt checks). For a headless registration check, run
  `opencode --plugin-dir <manifest-dir> --plugin-index` with isolated
  `HOME`/`XDG_*` directories and confirm the log lists the plugin, commands and
  settings entries without errors. Check `/api/plugin` and `/api/plugin/gui`
  on a temporary server on a free port; include `location[directory]` when
  calling plugin RPCs directly.
- Add regression tests for the entry export guard, settings sync/server-switch
  races, RPC/event envelope unwrapping, TUI RPC location options and plain
  object rejection formatting (see `references/validation.md`). Run
  `verify-migration.mjs`: it statically flags TUI RPC calls without a second
  options argument and error formatters that miss an object `message`.
- Update README requirements, compatibility table with the frozen `<2.6`
  release pin, release notes stating the breaking GUI change, install/dev docs,
  permissions/trust (every requested capability, why, hash re-approval and how
  to disable), background-service cache/restart note, internals (shared kernel
  rationale), CONTRIBUTING and screenshots.
- The README upgrade note must say that OpenCode's background service caches
  package entrypoints from `package.json` at startup: after installing a
  release that changes `exports`/the GUI target (notably 2.5 CJS →
  `plugin.toml`), restart the service (`opencode service restart` or stop/start
  the service/app), not only the Desktop window. Mention the stale-cache log
  symptoms (`Unsupported ./gui-experimental target` /
  `ignoring invalid ./gui-experimental export` pointing at the old bundle).
- Bump both `package.json` and `plugin.toml` versions together; prepare a draft
  release and wait for explicit approval before publishing.

## Pitfalls

- Do not start editing on the default branch or switch branches over a dirty
  tree. Run the branch preflight, reuse a genuinely dedicated topic branch or
  create a proposed branch only after explicit approval.
- Do not recreate a DOM feature that OpenCode 2.6 now covers natively, and do
  not treat an upstream issue closed as outdated by the Rune rewrite as a fix
  to the old code. Confirm removal with the user and document removed settings
  and non-migrated data.
- `./gui-experimental` is an export key, not a folder name; the target must be
  named `plugin.toml`. The manifest folder can be `gui/` or another name.
- The 2.6.3 GUI docs page/schema still says CommonJS `.js`, but the 2.6.3
  runtime and scaffolder also accept zero-build `.ts`/`.tsx`. Verify the
  target host; do not recommend Strategy B or convert shared TS to CommonJS
  based only on the outdated docs. `.js`/`.jsx` are CommonJS-only; `.ts`/`.tsx`
  local modules may use ESM, but the entry must expose the half through
  `module.exports = plugin.defineWindow(...)` (no top-level ES `export`): the
  host reads `__half` on `module.exports` and `export default` becomes
  `exports.default`. A JS entry only loads JS/JSX siblings.
- No single `./gui-experimental` target supports both 2.5 and 2.6 GUI; freeze
  the last legacy release for `<2.6`, require `>=2.6` for the migrated line,
  and do not use conditional exports/bridges or dev-only 1.22 APIs on 2.6.3.
- Existing build outputs (e.g. `dist/server.js`, `dist/tui.js`) that package
  exports/build already use are preserved; remove only the legacy GUI bundle.
  Splitting `src/` into `server/`/`tui/` is an optional phase for the user to
  approve, not an automatic migration step.
- The host reads and hashes every file in the manifest folder, including files
  you did not intend as GUI modules. Keep server/TUI outside it unless using a
  deliberate shared-code strategy.
- GUI imports must stay inside the manifest folder; `@opencode/plugin/rpc`,
  `@opencode/client`, `effect`, `solid-js`, Node/Bun and npm packages fail.
- `Rpc.define(contract)` cannot be imported by the GUI. Put pure contract data
  in the GUI folder and bind `Rpc.define` separately in server and TUI.
- TUI RPC methods called without the second `{ location }` argument fail with
  HTTP 400 in OpenCode 2.6 (often surfaced as `[object Object]` because the
  rejection is a plain object). Pass the TUI context location getter to
  settings, debug, approvals and command RPC clients; include
  `write`/`info`/`clear`, not only settings. `events.on` has no location option.
- Promise RPC rejections are plain `{ type, message, data? }` objects, not
  `Error` instances. `cause instanceof Error ? cause.message : String(cause)`
  and bare `String(cause)` render `[object Object]`; use an object-aware
  formatter (`Error.message` when non-empty, then object `message`, then
  `String(cause)`) in TUI dialogs/toasts/debug details and Desktop error paths.
- CSS files and CSS hacks against host internals do not exist in Psychoscript.
  Host-internal selectors and DOM manipulation are blockers, not quick
  rewrites.
- Psychoscript has no global `Intl` object. `Intl.DateTimeFormat`,
  `Intl.NumberFormat`, `Intl.RelativeTimeFormat` and similar calls throw at
  runtime on Desktop even when the TUI (Bun) accepts them. A caught fallback
  can hide the bug until a date/number shows blank or `–`; use the host
  `I18n.Date`/`Number`/`RelativeTime` services in the GUI and pure `Date`/
  `Number` formatting in shared code. Remember that `Date` exists and exposes
  local and UTC getters, but `Intl` is not part of the Psychoscript contract.
- Psychoscript aborts an entry that runs longer than 250 ms without awaiting
  (`The program ran longer than 250ms without awaiting.`). A failed render
  shows `Stopped drawing` and leaves the VM fatal, so every later redraw logs
  the same warning until Reload or restart. Keep arbitrary-size data on the
  server, stream bounded previews/chunks, bound string scans and never scan a
  large host collection in render; one timeout is enough to kill the viewer.
- Release Desktop builds do not hot-reload local GUI edits unless
  `--plugin-hot` or a debug build is active. Saving files may update trust
  metadata without replacing the running VM. Before interpreting a validation
  result, Reload the plugin or restart the app/service and confirm the new code
  is actually active.
- `Store.global(Schema, ...)` is Effect-based legacy; Psychoscript stores plain
  JSON via `Store.Value` + `[[stores]]`.
- `view.Memo` versions must include every state read by the render
  (`changed.Version()`, session/id, locale, theme, width, settings/debug), and
  `editor.Version()` for every `ctx.CreateEditor` field.
- `ui.field` requires `ctx.CreateEditor`; include `editor.Version()` in the
  memo version (or the field may not focus/accept typing), listen to
  `editor.Changed`, and guard echo when setting text from server updates. Give
  fields inside `settingsRow` a numeric `w`, not `w="full"`, which can collapse
  the shrink-wrapped control to its padding.
- `ctx.Add*` decodes a contribution spec once. Replace legacy
  `ctx.add(Kind, () => spec | undefined)` factories with `enabled`/`hidden`/
  `when` callbacks, and withdraw and re-add a contribution when static labels
  or spec data must change; `Contribution.Refresh()` re-runs render/list/show
  callbacks, not the decoded fields.
- Raw host HTTP route responses can be wrapped (`{ location, data }`,
  `{ data }`) and location-scoped, unlike SDK client return values. Centralise
  route-specific unwrapping and pass `{ server, directory }` only where the
  route expects it (see `settings-rpc-and-events.md`).
- Manual caches replacing host collections or SDK latest-read helpers need a
  freshness and failure policy based on the last attempt: keep the last good
  value on errors or empty malformed lists, update the attempt timestamp before
  notifying renders, and key workspace data by server plus directory.
- `Server.RpcAsync` and mutating requests need `server-write`; declare only
  capabilities actually used.
- `Server.RpcAsync` returns an HTTP-like response (`ok`, `status`, `json`,
  `text`, `error`), not the raw RPC output. Unwrap `{ output }`,
  `{ data: { output } }`, `{ data }` or the body, and prefer `json.message`/
  `json.error` over `text`/`HTTP <status>` for errors. `Server.OnEvent`
  payloads can be nested under `data`/`output`; filter by `event.serverId` and
  peel wrapper keys without dropping domain fields.
- Settings sync races: a failed save must not force-reload over a newer local
  edit in debounce, a stale refresh must not overwrite a newer save, and a
  server switch must cancel timers and discard in-flight operations from the
  old epoch. Keep pending counters per epoch so an old server does not block
  the new one; reset busy flags and apply the same generation guard to every
  async action.
- The server half is instantiated once per open location, while storage and
  RPC registrations are shared. `ctx.event.subscribe` can deliver the same
  `permission.*`, `session.deleted` or similar event to every instance. Filter
  side-effecting listeners by `event.location` (`directory` and `workspaceID`)
  against `ctx.location`, and double-check the session location when
  `event.location` is missing. Otherwise one event triggers duplicate writes and
  notifications plus cross-instance read-modify-write races because in-memory
  locks are per instance. Log a mutation only after the state actually changed.
- Tests that intentionally trigger debug-log warning or error paths must point
  the plugin state directory at a temporary path (`XDG_STATE_HOME` plus
  `HOME`/`USERPROFILE`/`LOCALAPPDATA` fallbacks) and restore it afterwards.
  Otherwise every test run appends to the developer's real plugin log.
- If a release workflow uploads `dist/*` as release assets, nested declaration
  output breaks it: `gh release create` rejects directories and basenames such
  as `index.d.ts` versus `server/index.d.ts` collide. Stage files under unique
  flattened names or archive `dist/`, and make draft dispatch retry-safe
  (`git checkout -B` with full checkout history and `gh release upload
  --clobber` for an existing draft, refusing published releases). A failed
  `gh release create` can leave a draft with partially uploaded assets; remove
  or replace those on retry, and make the release-branch push idempotent too
  (an existing `release/vX.Y.Z` branch fails from a shallow checkout; fetch
  full history or update it explicitly).
- A capability declared in `plugin.toml` without README documentation is
  incomplete: the Desktop trust prompt asks for each declared capability, and
  users must be able to read what it grants, why it is needed, that approval is
  tied to the GUI folder hash and how to disable it.
- A running 2.6 background service caches package entrypoints from
  `package.json`; after `exports`/GUI target changes it keeps resolving the old
  `./gui-experimental` target until the service restarts (`opencode service
  restart` or stop/start the service/app). Restarting only the Desktop window
  keeps the stale path; logs show `ignoring invalid ./gui-experimental export`
  or `Unsupported ./gui-experimental target` for the old file.
- Avoid a catch-all rewrite of custom build scripts; extra assets and generated
  outputs must survive the migration and tarball checks.
- Server-delivered GUI plugins are scoped to their origin server (2.6.7+):
  `{ server: "*" }`/`allServers: true` in `Server.OnEvent` throws during
  `defineWindow` and aborts the half; `Sessions.List({ server: "*" })` returns
  `[]`; RPC/HTTP/session data for another server is rejected. Remove legacy
  "follow all servers" patterns, omit the filter, and filter `event.serverId`.
- The 2.6 GUI docs/spec still describe `*` as all connected servers and may
  imply local-sidecar-only loading; the 2.6.7 host code is authoritative. Do
  not promise a hub plugin live data from other servers: it stays mounted but
  see `Sessions.Routed()`/`Servers.Current()` as `null`, and each server needs
  its own copy for its sessions.
- `System.OpenExternal`, clipboard and reveal calls are gated to the active
  server for server-delivered plugins; wrap them in `try/catch` and provide a
  fallback so a hub plugin mounted on another server cannot crash a handler.

## References

- `references/2.5-to-2.6-mapping.md` — package, API, UI node and service
  conversion tables.
- `references/portability-and-blockers.md` — native capability delta,
  classification, blocker gate and report template.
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

- [ ] Branch preflight done: dedicated topic branch reused, or new branch
      created with explicit approval; no switch/stash over a dirty tree.
- [ ] Audit run and portability gate clear (or blockers explicitly decided and
      recorded).
- [ ] Native capability delta recorded: host-native features removed with user
      approval, old settings values mapped, non-migrated data documented.
- [ ] Shared pure logic has one source; Strategy A by default (not B without
      cause); shared folder rationale documented and purity guarded if
      applicable; optional `server/`/`tui/` layout phase proposed to user.
- [ ] Existing build outputs such as `dist/server.js`/`dist/tui.js` preserved;
      only legacy GUI build artefacts removed.
- [ ] `exports["./gui-experimental"]` points to an existing `plugin.toml`;
      `files` includes the GUI folder; no Vite/CJS/Solid GUI artifacts remain.
- [ ] `plugin.toml`: id, synced version, valid contract, entry, capabilities,
      `[[stores]]`; entry format matches the target host rules (`.js` CJS vs
      `.ts`/`.tsx` zero-build), the entry assigns `module.exports` with no
      top-level ESM export, and no dev-only APIs beyond the target contract.
- [ ] GUI folder self-contained: no CSS/DOM, no forbidden imports, no
      `Intl.*` in the GUI or shared pure kernel, valid locales/icons and
      `tsconfig.json` extending the host GUI tsconfig.
- [ ] UI surfaces migrated (settings, panels/slots/badges/menus as present);
      shared settings round-trip with TUI; debug/version present.
- [ ] `verify-migration.mjs`, typecheck (root + GUI), build, tests,
      check-package and check-tarball pass; regression tests cover entry export,
      settings sync/server-switch races, RPC/event unwrapping, TUI RPC
      `location` options and plain object rejection formatting.
- [ ] Every TUI RPC client passes `{ location }` from a `ctx.location` getter
      (settings, debug, approvals, actions), and every TUI/GUI error formatter
      reads a plain object `message` instead of showing `[object Object]`.
- [ ] Validated against an OpenCode 2.6.x host; Desktop trust prompt and GUI
      checked (or headless `--plugin-index` plus API/RPC checks when visual
      validation is unavailable); Web/remote/hub behaviour documented.
- [ ] GUI has no `server: "*"`/`allServers: true` event option and no
      `Sessions.List({ server: "*" })`; `verify-migration.mjs` and
      `check:package` pass these guards, and the plugin loads when served by a
      2.6.7+ server (or origin-scoped RPC/events are validated).
- [ ] The largest real payload opens without `250ms without awaiting` /
      `Stopped drawing` warnings, after confirming the release host loaded the
      new code with a reload/restart.
- [ ] README documents every requested capability/trust prompt (what it
      grants, why, hash re-approval, how to disable).
- [ ] README documents the background-service cache/restart caveat for
      `package.json` `exports`/GUI target changes (`opencode service restart`,
      not only restarting Desktop; stale legacy target log symptoms) and the
      Web/remote/hub scoping rules (per-server trust/settings, wildcard
      rejection, install on each server for its sessions).
- [ ] Requirements, compatibility pin for the frozen legacy release, release
      notes, internals/CONTRIBUTING and screenshots updated.
- [ ] `package.json` and `plugin.toml` versions synced; draft release prepared
      without publishing.

## Related skills

- `opencode-plugin` — authoring/conventions for new 2.6 plugins (load it
  alongside this migration skill).
