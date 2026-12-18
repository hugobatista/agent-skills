# Settings, RPC and events

Use this pattern when a migrated plugin stores user settings on the server
(`ctx.storage`) and shares them between the TUI and Desktop GUI. Keep the
server as the single source of truth.

## Pure contract versus host binding

Put the pure contract (JSON Schemas, method/event IDs and TypeScript types) in
a module the GUI can import, normally `<manifest-dir>/lib/contracts.ts`.

```ts
// <manifest-dir>/lib/contracts.ts (pure, no host imports)
export const settingsContract = {
  id: "acme.settings",
  methods: {
    get: { input: { type: "object", properties: {}, additionalProperties: false }, output: envelopeSchema },
    set: { input: patchInputSchema, output: envelopeSchema },
    reset: { input: { type: "object", properties: {}, additionalProperties: false }, output: envelopeSchema },
    version: { input: { type: "object", properties: {}, additionalProperties: false }, output: versionSchema },
  },
  events: { updated: envelopeSchema },
} as const
```

`Rpc.define(...)` needs the host module `@opencode/plugin/rpc`, which the
Desktop GUI does not have. Bind it separately in each host:

```ts
// server/rpc.ts
import { Rpc } from "@opencode/plugin/rpc"
import { settingsContract } from "../gui/lib/contracts"
export const AcmeSettingsRpc = Rpc.define(settingsContract)
```

```ts
// tui/rpc.ts (or inside the TUI client module)
import { Rpc } from "@opencode/plugin/rpc"
import { settingsContract } from "../gui/lib/contracts"
export const AcmeSettingsRpc = Rpc.define(settingsContract)
```

```ts
// gui/api.ts (Psychoscript)
import { settingsContract } from "./lib/contracts"
const res = await Server.RpcAsync(settingsContract.id, "get", {})
```

A separate `protocol/` folder is optional. The important rule is that pure
contract data lives where the GUI can import it, and host-bound
`Rpc.define(...)` bindings live where `@opencode/plugin/rpc` is available.

## Server settings RPC

- Store the canonical value with `ctx.storage.get/set/remove`; use one storage
  key (for example `settings`).
- Validate/default/sanitise on every read and write. The RPC input must be a
  closed JSON Schema (bounded strings/numbers, enums, `additionalProperties:
  false`).
- Provide `get`, `set` (partial patch), `reset` (removes the stored key) and a
  read-only `version` method that returns the plugin version from
  `package.json` (never hardcode it in the GUI).
- Emit `updated` after every write/reset with the canonical envelope so every
  open TUI/Desktop window follows.
- Validate server policy separately if some actions are environment-gated
  (`OPENCODE_*` variables); do not expose policy switches as editable settings.
- If the plugin has a debug log, provide a debug RPC (`info` with path/bytes,
  `write`, `clear`) and surface it in the GUI Debug section. Never log prompt
  content, credentials or request bodies.

## GUI settings sync

Psychoscript cannot use the legacy `@opencode/client` settings sync. Implement
a small sync helper inside the GUI folder:

1. Call `get` with `Server.RpcAsync(id, "get", {})` and unwrap the response
   (`res.json.output`, or `res.json.data.output` depending on host response).
2. Subscribe with `Server.OnEvent("rpc.<id>.updated")` (this is the full event
   name; a partial `"rpc.<id>"` prefix is less explicit and should not be used
   when the event name is known).
3. Update local state first (optimistic update), then debounce `set` patches;
   merge queued patches before sending.
4. While a save is pending or in flight, ignore incoming `updated` events; if an
   event was skipped, refresh after the queue drains.
5. Ignore an event whose payload compares equal to the local value (own echo).
6. On load/save/reset failure, store an error message and show a Connection
   section with Retry rather than crashing the page.
7. Re-read settings on `Server.Connected.Connect` (or reconnect the event
   stream) when available.
8. Track settings per server: follow the routed session server (`Sessions`,
   `Server` options `{ server }`) and clear stale reads from another server
   with a generation token.
9. Call `changed.Fire()` after every state mutation read by a `view.Memo`.

`Server.OnEvent` delivers a `ServerEvent`; inspect `event.data` (some payloads
are nested under `data` or `output`). Handle both shapes defensively and add a
test/fixture for the payload.

## Capabilities and trust

- `plugin.toml` must declare `capabilities = ["server-write"]` when the GUI
  calls `Server.RpcAsync`, `Server.PairAsync`, or a mutating
  `Server.RequestAsync` request (non-GET).
- Declare only capabilities the plugin actually uses.
- The Desktop asks the user to enable the plugin and displays the manifest
  folder provenance and every requested capability; the approval is tied to the
  SHA-256 hash of the manifest folder's files, so editing GUI files asks again.
- Document every capability from `plugin.toml` in the plugin README (not only
  release notes): the exact list, what each grants, why the plugin needs it
  (for example `server-write` is required for `Server.RpcAsync` calls to the
  settings/debug RPCs and mutating requests), the trust prompt/hash re-approval
  behaviour and how to disable or remove the plugin in Settings → Extensions →
  Plugins.
- The Desktop GUI loads from the local sidecar only. A plugin installed only
  on a remote server still provides server/TUI parts but has no Desktop GUI on
  that remote session; document this limitation.
- Upgrading a package that changes `package.json` `exports` (notably legacy
  `dist/gui-experimental.cjs` → `gui/plugin.toml`) requires restarting the
  OpenCode background service (`opencode service restart` or stop/start the
  service/app); the running service caches package entrypoints and a Desktop
  window restart alone does not re-resolve them. Document this in the README
  upgrade note with the stale-target log symptoms.

## Version display

- The server returns the installed version via the settings `version` method (or
  a dedicated RPC).
- The TUI shows `PLUGIN_VERSION` from its own `version.ts` in the TUI settings
  dialog.
- The Desktop GUI reads the `version` RPC in its About section; do not import
  `package.json` or `version.ts` from the GUI folder.
- Keep `plugin.toml` `version` equal to `package.json`; add a package check
  that fails when they drift.

## Debug surface

The common GUI checks are:

- Debug logging switch writes the `debug` setting through the settings patch.
- Log file row shows `<path> · <size>` from the debug `info` method.
- Copy calls `System.CopyText(path)`; Reveal calls `System.Reveal(path)`.
- Clear calls the debug `clear` method, refreshes info and shows a toast.
- Debug lines contain only event names, decisions, counts and safe metadata.

## Events and HTTP reads

- `Server.OnEvent(prefix)` fires for every event type starting with `prefix`.
  RPC events are `rpc.<rpcId>.<eventName>`; subscribe to the specific prefix.
- `Server.Resource(path, version, items?, options?)` is a cached GET read that
  is safe inside render. Include its `generation` in the surrounding memo
  version.
- For dynamic requests from handlers use `Server.RequestAsync(method, path,
  body, { server?, directory?, timeout? })`. Use `server` when reading a
  session that belongs to another server; the default is the window's active
  server.
- For server RPC calls from event handlers use `Server.RpcAsync(rpcId, method,
  input, { server?, directory? })`.
