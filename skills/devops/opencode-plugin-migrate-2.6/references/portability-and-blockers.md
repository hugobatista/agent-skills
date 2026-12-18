# Portability and blockers

Run the audit before editing any source file. Classify every legacy GUI
feature and stop if a blocker needs a product decision.

## Native capability delta (before recreating a feature)

OpenCode 2.6 is a Desktop rewrite: the old Electron/Web UI was replaced by the
native Rune app. A legacy DOM/CSS feature may now be covered by the host itself,
or its upstream issue may have been closed as outdated rather than fixed. Check
this before treating a DOM/CSS feature as something to recreate.

1. Inspect the target 2.6.x source, docs and upstream issues/PRs for native
   equivalents. For example, Desktop 2.6 keeps and restores per-session scroll
   positions and has settings such as "Scroll to bottom on submit".
2. Compare feature by feature and classify each as **Keep**, **Adapt**, or
   **Remove (native)**. Record which native setting replaces a removed option.
3. Verify the native behavior on the target Desktop when possible. Do not
   recreate a DOM shim that duplicates it.
4. Confirm removals and behavior changes with the user before editing. Document
   the breaking change, removed settings/UI, old enum values mapped to the
   native/default option, and that data the new host no longer reads is not
   migrated or deleted.
5. Do not keep dead stores, prune UI or legacy persistence settings just to
   preserve old data. Only migrate data the host still reads (for example server
   settings through a sanitizer).

A DOM/CSS blocker report is not the end of the discussion when the host now
does the job: propose **Remove (native)** alongside redesign, move-to-server or
defer options.

## Classification

### Portable directly

These map cleanly to 2.6 Psychoscript:

- settings pages, commands, menus and settings sections;
- simple panels, lists, forms, toggles, text inputs and selects;
- buttons, dialogs, confirmations, prompts, toasts and clipboard/reveal;
- slots, titlebar items, panel tabs and session header badges;
- icons as `icons/*.svg` files and JSON locale catalogs;
- settings stored on the server in `ctx.storage` and read/written over RPC;
- data reads/writes through the server RPC or HTTP services.

### Adaptable

These need a rewrite but have a direct target in the 2.6 host API:

- `@opencode/plugin/gui` and `usePlugin()` → `plugin.defineWindow` and
  `ctx.GetService(...)`;
- Solid signals, memos, effects and lazy components → plain state,
  `ctx.CreateSignal()`, `view.Memo`, `task.defer`/`task.spawn`;
- `ctx.client`, `session.server.client`, `ctx.sessions`, `ctx.servers` →
  `Server.RpcAsync`/`RequestAsync`/`Resource`/`OnEvent`, `Sessions`, `Servers`,
  `Models`;
- JSX DOM tags such as `<div>`, `<span>`, `<button>` in legacy Solid
  components → `ui.col`, `ui.row`, `ui.text`, `ui.button`, `ui.rich`, etc.;
- CSS files and inline styles for the plugin's own layout → `ui.*` props and
  semantic tokens; if the CSS only styles the plugin's own elements, rewrite
  it to the UI node tree;
- `Store.global(Schema, ...)` with a simple serialisable shape → `Store.Value`
  with plain data and `[[stores]]` in `plugin.toml`;
- `@opencode/client` calls in the GUI → server RPC methods or documented host
  HTTP endpoints;
- icons imported with `?raw` and i18n objects → `icons/*.svg` and
  `locales/en.json`;
- `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.RelativeTimeFormat` and
  other `Intl.*` calls in the GUI or shared kernel → `I18n.Date`/`Number`/
  `RelativeTime` in the GUI, or pure `Date`/`Number` formatting in shared code
  (Psychoscript has no global `Intl`; a `try/catch` fallback hides the break);
- `ctx.dialogs`, `ctx.toast`, `ctx.system`, `ctx.desktop.reveal` → `Dialog`,
  `Toast`, `System` services;
- `SettingsPage`/`Panel`/`Slot`/`MenuItem`/`TitlebarItem` → the corresponding
  `ctx.Add*` contribution.

### Blockers — stop and ask

A blocker is a behaviour that has **no equivalent** in the confined host and
cannot be replaced mechanically. Report it before rewriting anything.

Typical blockers:

1. **Direct DOM or browser APIs**: `document`, `window`, `HTMLElement`,
   `querySelector(All)`, `getElementById`, `addEventListener`, event dispatch,
   `history.pushState/replaceState`, `PopStateEvent`, `WheelEvent`,
   `ResizeObserver`, `MutationObserver`, `IntersectionObserver`,
   `requestAnimationFrame`, `getComputedStyle`, refs to host DOM nodes,
   scrolling host elements, focus manipulation through DOM nodes.
2. **CSS targeting host internals**: selectors on host attributes
   (`[data-component="settings-row"]`, `[data-slot="…"]`), host class names,
   `:has(...)`, injected `<style>`/`Style` rules that alter host layout.
   CSS that only styles the plugin's own legacy elements is an adaptation, not
   a blocker — rewrite it with `ui.*`.
3. **`effect` Schema stores or complex client-only persistence**: Psychoscript
   `Store.Value` stores plain JSON data. `Store.global(Schema...)` and other
   `effect`-driven state need a redesign; if the persisted shape or validation
   is non-trivial, treat it as a blocker until the user approves the new plain
   data model.
4. **Electron/desktop-specific APIs** with no service equivalent (for example
   private browser/Electron hooks, native menus not exposed by the host).
5. **Arbitrary npm packages or Node/Bun APIs used in the GUI**: no host
   replacement; either move the work to the server or redesign the feature.
6. **Direct network/browser globals**: `fetch`, `WebSocket`,
   `XMLHttpRequest`, storage APIs, service workers; move to server RPC or a
   host service and declare capabilities only when needed.
7. **Features that depend on unsupported native surfaces** (for example
   custom canvas rendering, raw audio/video, or browser-only layouts) until a
   host service or UI node exists.

`dom-markup` in a legacy `.tsx` file is usually an adaptation (host UI
components are replaced by `ui.*` nodes). It is not a blocker by itself, but
it is a large rewrite. Keep the distinction: **DOM markup → rewrite; DOM
API/CSS host selectors/effect stores → blocker**.

## Gate procedure

1. Run the audit script:
   ```sh
   node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir>
   ```
2. Read the **PORTABILITY GATE** section.
3. If there are blockers:
   - do not edit the plugin yet;
   - send a short report to the user with blocker kind, file, line and
     evidence;
   - propose options: redesign with `ui.*`/services, move behaviour to the
     server RPC, drop or defer the feature with explicit user approval, or
     leave the legacy GUI behind (2.6 ignores it);
   - wait for a decision before continuing.
4. If there are no blockers, proceed to the layout decision and migration
   plan. Record the adaptation list so nothing is silently dropped.

## Report template

```text
Migration audit — <package>@<version>
Portability gate: BLOCKED / CLEAR

Git branch: <branch> (dedicated / default / unrelated / detached)
Branch action: reuse / propose feat/<plugin-slug>[-2.6] after approval

Blockers:
- <kind> — <file>:<line>: <evidence>
  Impact: <what feature/behaviour is affected>
  Options: <redesign / server RPC / defer / other>

Adaptations:
- <kind> — count and main files

Native coverage removals/adaptations:
- <feature> — Remove (native) / Adapt / Keep; replacement native setting: ...

Shared pure modules imported by GUI:
- ...

RPC/settings/version present:
- ...

Why a shared-code decision is needed:
- <short explanation of manifest-folder confinement and server/TUI sharing>

Shared-code strategies considered:
- A (default): ... / B: ... / C: ... / E (avoid): ...
Recommendation: A because ...

Baseline plan / tree: ...

Optional later phase (not required for 2.6; ask only with context above):
- split src/ into server/ and tui/ (+ optional protocol/)
- benefit: clearer dependency boundaries
- cost: larger refactor touching exports/build/tsconfig/tests
```

Do not print a strategy tree or ask a strategy/layout question before the
"Why a shared-code decision is needed" and strategy summary have been shown to
the user.

A blocker report is a valid outcome of the skill. Do not pretend that DOM
scrolling, host layout hacks or `effect` schemas have a Psychoscript
equivalent. When OpenCode 2.6 now covers the behavior natively, removing the
legacy feature with the user's approval is a valid migration outcome.
