# Validation, documentation and release

## Automated checks

Run these in the migrated plugin after changing files:

```sh
node <skill-dir>/scripts/verify-migration.mjs <plugin-dir>
bun run typecheck
bun run build
bun test
bun run check:package
bun run check:tarball
```

Also preserve and run any plugin-specific checks (`check:platform`, `bench`,
`report`, `demo`, `screenshots` if they exist). Run `verify-migration` with
`--json` in CI if the repository wants machine-readable output.

The verifier checks:

- `./gui-experimental` resolves to an existing `plugin.toml`;
- `package.json` `files` publishes the GUI folder;
- legacy Vite/Solid GUI dependencies, configs, bundles and imports are gone;
- `plugin.toml` id/version/contract/entry/capabilities/stores are valid;
- the GUI has no CSS, DOM APIs, Node/Bun globals, global `Intl.*`,
  `@opencode/client`, `effect`, `solid-js`, npm imports, raw asset imports or
  imports escaping its folder;
- locales are flat JSON objects; icons are vector SVG without scripts;
- the GUI `tsconfig.json` extends the host GUI tsconfig;
- a shared pure library, when present, is self-contained, has no host
  globals and does not use the global `Intl` object;
- the entry/module format is consistent: the GUI entry must assign
  `plugin.defineWindow(...)` to `module.exports` and must not use a top-level
  ESM `export` (the host reads `__half` directly on `module.exports`);
  `.js`/`.jsx` entries are CommonJS and do not leave `.ts`/`.tsx` files that
  the host would ignore; `.ts`/`.tsx` entries are accepted as zero-build
  TS/TSX;
- the target contract/version is checked against features used (do not rely
  on dev-only contract 1.22 APIs on a 1.21/2.6.3 host);
- RPC contracts exist and a version RPC is present (including in an imported
  pure contract module; otherwise a warning);
- TUI RPC method calls pass a second options argument for `{ location }`
  (static check over variables/factories derived from `client.rpc(...)`; event
  subscriptions are excluded);
- error formatter functions that convert a `cause`/`error` parameter with
  `String(...)` without reading a plain object `message` (`"message" in ...`)
  are flagged;
- the GUI has no `server: "*"`/`allServers: true` event option and no
  `Sessions.List({ server: "*" })` (server-delivered plugins are origin-scoped
  in OpenCode 2.6.7+ and the host rejects wildcard subscriptions).

## Typing and builds

- Typecheck the root/server/TUI program and the GUI program separately:
  ```sh
  tsc --noEmit
  tsc -p <manifest-dir>/tsconfig.json --noEmit
  ```
- Keep host-provided modules external in the Bun build:
  `@opencode/plugin`, `@opencode/plugin/rpc`, `@opencode/plugin/tui`,
  `@opencode/plugin/tui/context`, `@opencode/theme`, `@opentui/core`,
  `@opentui/solid`, `solid-js`. Do not add `@opencode/plugin/gui`.
- Preserve the staging-directory swap if the plugin service watches `dist`.
- Preserve existing generated build outputs such as `dist/server.js`,
  `dist/tui.js` and declarations when the package exports/build already use
  them; only remove legacy GUI artefacts (`dist/gui-experimental.cjs`).
- Keep custom build outputs/assets/scripts (for example generated runtime files
  or extra package directories) and verify them in `check:tarball`.
- Keep `check:package`/`check:tarball` strict: every export resolves, the GUI
  folder is present in the tarball, `./gui-experimental` targets `plugin.toml`,
  no legacy `dist/gui-experimental.cjs` is built, and the GUI entry uses
  `module.exports` (no top-level ESM export).
- Update `check-package` for the repository's actual export map; do not assume
  the standard template entries or file names.
- When shared pure modules live inside the manifest folder outside the
  server/TUI declaration root, configure declaration emit to include them (for
  example with a repository-root `rootDir` or explicit include) and assert the
  mirrored `.d.ts` paths exist in `check:package` and the tarball; exported
  types must resolve inside the published package.
- If a layout reorganisation was accepted as an optional phase, update every
  export, tsconfig/build path and test together and document the new dependency
  direction; otherwise keep the existing source layout.

## Regression tests

Cover the migration-specific failure modes with unit tests or fixtures:

- entry export guard: assert the entry assigns `module.exports` and has no
  top-level ESM `export`; repeat the check in `check:package`;
- test log isolation: tests that exercise warning/error paths must redirect
  the debug log state directory to a temp path and verify no lines are appended
  to the real user log;
- settings sync races: failed save with a newer pending edit, stale refresh
  resolving after a newer save, server switch cancelling a pending timer and
  discarding in-flight saves/resets, remote events filtered by `serverId`, and
  stale async action completions dropped with busy flags reset;
- RPC/event wrappers: `{ output }`, `{ data: { output } }`, `{ data }` and raw
  bodies; error extraction order `json.message`/`json.error` -> `text` ->
  `HTTP <status>`.
- TUI RPC location: a fake `client.rpc` records the second argument for every
  settings/debug/approval/action method (including debug `write`/`info`/`clear`
  and status/diagnostics) and the test asserts `{ location: { directory } }`;
  changing `ctx.location` through the getter is reflected in later calls.
- Plain-object RPC rejections: `{ type: "rpc", message: "..." }` thrown by a
  fake RPC method reaches `onLoadError`/`onSaveError`, toasts, dialogs and debug
  error details as `"..."`, never `[object Object]`; `Error` instances and
  string causes keep their messages.
- formatting without `Intl`: date/number/relative-time formatters used by the
  GUI and shared kernel work when the global `Intl` object is absent (or a
  static guard rejects `Intl.*` in those files), and placeholders are not
  hidden behind a caught `ReferenceError`;
- native capability delta: removed native-covered settings/actions are absent
  from the UI/schema, old stored enum values map to the native/default option,
  and legacy data not read by the new host is documented as not migrated;
- Timeline/anchor adaptations (when used): an assistant placement whose visible
  anchor is the preceding prompt above the sticky header must not cancel the
  hold or count as user scrolling; a later real anchor change must cancel it.

## Host and CI compatibility

Resolve the newest stable OpenCode release tag whose package version matches
the tag (the repository also publishes companion packages), read its
`package.json` `packageManager` for the Bun version, and use that Bun in CI.
Install the matching `@opencode/plugin`/`@opencode/theme` SDK in CI with
`--no-save` if the checked-in lockfile pins a different version.

- CI `paths` include the GUI folder (`gui/**` or the manifest folder) and
  exclude removed Vite config files.
- Minimum-host job uses the oldest supported 2.6 version (for example 2.6.0
  when the plugin supports the whole 2.6 line, or 2.6.3 when it needs contract
  1.21 features); keep `engines.opencode`, peers, README, CI minimum and
  release notes on that same version. The main job uses the newest stable
  (2.6.x).
- Keep the lockfile frozen with `bun install --frozen-lockfile`.
- Do not add the host SDK overlay to publish/release workflows, where the SDK
  must stay external to the artifact.

## Local validation

- Use an OpenCode 2.6.x CLI/Desktop build. `opencode plugin check` validates
  package metadata; `opencode plugin add` in an isolated config can confirm
  install and `opencode plugin list`; `opencode-desktop --plugin-dir <folder>`
  (with `--plugin-hot` while editing) loads the GUI folder directly for
  development.
- Headless host load check (complements, and does not replace, the visual
  Desktop check): run `opencode --plugin-dir <manifest-dir> --plugin-index`
  with an isolated `HOME`/`XDG_*` directory and a free port. Confirm the log
  lists the plugin id/version, its commands, its settings search entries and
  no plugin errors. This verifies host ingestion and registration without
  opening the Desktop UI.
- For server/RPC proof, run the isolated CLI/service on a free port and check
  `/api/plugin` reports `server`, `tui`, `rpc` and `gui` features active, and
  `/api/plugin/gui` returns the manifest and revision. Direct `/api/rpc/...`
  calls to plugin RPCs may need `location[directory]=<plugin-dir>`; without it
  the server can answer `rpc.unavailable`. Read responses as wrapped in
  `settings-rpc-and-events.md`.
- In the TUI, open each plugin's settings/command surfaces and check the host
  log for new HTTP 400 responses on plugin RPCs and toasts/dialogs for
  `[object Object]`. A TUI call missing `{ location }` shows both symptoms;
  passing the `ctx.location` getter and the object-aware formatter fixes them.
- When no Desktop binary is available, build a throwaway mock host outside the
  repo that imports the real GUI entry with fake services, signals, tasks, RPC
  and HTTP responses. Exercise every render branch, event, failure retry and
  server-switch race; use it to catch runtime state bugs that static checks miss,
  but still state that visual, trust-prompt and live host HTTP checks remain
  manual.
  Load the entry through the host's real `module.exports.__half` path; do
  not unwrap a `default` export, because that hides the `export default` entry
  bug that prevents the host from starting the GUI.
- After restarting the service, inspect the current host log and the plugin's
  debug log for post-restart load errors or unexpected warnings. Stale
  pre-reload `ENOENT` or invalid-entry warnings are historical, not proof of a
  current failure; confirm the plugin's server/TUI/manifest paths load cleanly.
- When validating against an already-running 2.6 host after the migration
  changed `package.json` `exports` or the GUI target, restart the background
  service (`opencode service restart`, or stop/start the service/app) before
  judging GUI visibility. The service caches package entrypoints from startup;
  restarting only the Desktop window leaves stale targets such as
  `.../dist/gui-experimental.cjs` in memory. The logs show
  `ignoring invalid ./gui-experimental export` or
  `Unsupported ./gui-experimental target: .../dist/gui-experimental.cjs`. A
  fresh service process is the reliable check.
- Release Desktop builds do not hot-reload local plugin files unless
  `--plugin-hot` or a debug build is active. Saving files may only update the
  trust metadata while the old VM keeps running. Reload the plugin in
  Settings; if that is unavailable or the plugin stays fatal, restart the
  app/service. Confirm the new code is active (for example a
  `plugin <id>: reloaded` line or a new UI behavior) before judging a fix.
- Exercise the largest real stored record the viewer can open and watch the
  journal for `The program ran longer than 250ms without awaiting` and
  `Stopped drawing`. Psychoscript makes a timed-out VM fatal: every later
  redraw repeats the same warning even though the expensive work did not run
  again, until Reload/restart. An absence of new warnings after a reload plus a
  successful large-payload open is the meaningful check.
- Confirm the plugin resolves through the host (`@opencode/plugin/host`
  `resolve` or the Desktop plugin inspector) to the `plugin.toml` manifest.
- In Desktop, approve the trust prompt, open a session with the GUI and verify:
  - header badge/tooltips or slots (if any);
  - panels/tabs, menus, commands and keybindings;
  - settings page load/save/reset, shared with TUI in both directions;
  - click every text field, type/edit and confirm focus, caret and validation
    work (`ui.field` needs `ctx.CreateEditor` with `editor.Version()` in the
    containing memo version; `w="full"` inside a settings row can collapse the
    field);
  - debug log path/size/copy/reveal/clear (if present), including size refresh
    after a save and reset, a reset entry when debug was on, and removal of
    rotated backups on clear;
  - About version row matches `package.json`;
  - locales and icons render;
  - no error in the plugin console/DevTools;
  - the plugin loads when served by OpenCode 2.6.7+ (remote `opencode serve`
    or OpenCode Web), without a wildcard event error, and its RPC/events stay
    scoped to its origin server (hub behaviour matches the documented
    per-server model).

If a portability blocker was reported earlier, confirm the user's decision was
implemented or the feature is explicitly deferred; do not claim parity that
was not tested.

## Documentation checklist

- README/requirements: the chosen minimum OpenCode version (for example
  `>=2.6.0`, or `>=2.6.3` when contract 1.21 features are required) and the
  matching Desktop minimum for the GUI.
- Compatibility table: last legacy release for OpenCode `<2.6` with the exact
  install pin (`<package>@<version>`); migrated line requires OpenCode `>=2.6`.
- Release notes: state the breaking GUI change and the requirement change.
- README permissions/trust: document every capability declared in
  `plugin.toml` (`capabilities = [...]`): what it grants, why the plugin needs
  it (for example `server-write` for `Server.RpcAsync` settings/debug RPCs and
  mutating requests), that the Desktop trust prompt lists folder provenance and
  asks again when the GUI folder's file hash changes, and how to disable or
  remove the plugin. List only capabilities actually used.
- README update/upgrade note: OpenCode's background service caches
  `package.json` entrypoints at startup. After installing/updating a package
  whose `exports` or GUI target changed (especially 2.5 legacy CJS →
  `plugin.toml`), restart the service (`opencode service restart` or stop/start
  the service/app), not only the Desktop window. Document the stale-cache log
  symptoms (`Unsupported ./gui-experimental target` /
  `ignoring invalid ./gui-experimental export` pointing at the old bundle).
- `docs/desktop.md` (or equivalent): Psychoscript zero-build GUI, trust prompt
  and capabilities, where the GUI loads on 2.6.7+ (local sidecar for local
  paths, active remote server in Desktop, page server in Web), per-origin
  scoping, the hub limitation (install the plugin on each server for its
  sessions; no cross-server live data in 2.6.7, #74029), differences from the
  legacy GUI/visual layout.
- Install/configuration docs: `opencode plugin add`, local checkout path,
  `--plugin-dir`/`--plugin-hot`, version sync between `package.json` and
  `plugin.toml`.
- `CONTRIBUTING`/internals: document the shared pure kernel location and its
  purity rule if one exists; no dual GUI maintenance.
- Update screenshots if the layout/theme changed.

## Release

- Bump `package.json` and `plugin.toml` versions together.
- Validate the last legacy release against an OpenCode `<2.6` host (or reuse
  existing CI evidence) before freezing its pin.
- Bump the migration release and its documentation; do not advertise 2.5 +
  2.6 dual GUI support because one `./gui-experimental` target cannot serve
  both formats.
- Run the full pre-release checklist, build a draft release without publishing,
  and let a human approve publication.
- If migration moved declarations into subdirectories, check any release
  workflow that uploads `dist/*`: directories fail and duplicate basenames
  collide. Stage flattened unique names or a dist archive, and make a retry
  reuse an existing draft branch/release (`fetch-depth: 0` plus
  `gh release upload --clobber`) without modifying a published release.
- Do not publish or tag without explicit authorization.
