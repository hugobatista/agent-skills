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
- If `set` sends a full settings object, mark every field `required` in the
  closed schema, or merge a partial payload into `current` before sanitising.
  Sanitising a partial object with defaults silently resets omitted fields.
- Serialize `set`/`reset` mutations. Write `ctx.storage` before updating the
  in-memory `current` value and emitting `updated`; if storage fails, leave the
  previous state and emit nothing. Log the committed settings value rather than
  a shared mutable variable. `get` can await pending mutations.
- Emit `updated` after every write/reset with the canonical envelope so every
  open TUI/Desktop window follows.
- Validate server policy separately if some actions are environment-gated
  (`OPENCODE_*` variables); do not expose policy switches as editable settings.
- If the plugin has a debug log, provide a debug RPC (`info` with path/bytes,
  `write`, `clear`) and surface it in the GUI Debug section. Never log prompt
  content, credentials or request bodies.

## RPC responses and event payloads

`Server.RpcAsync` resolves to an HTTP-like response, not directly to the RPC
output. Check the success flag and unwrap the body, accepting the shapes the
host can return:

```ts
type RpcResponse = {
  ok?: unknown
  status?: unknown
  json?: unknown
  text?: unknown
  error?: unknown
}

function unwrapRpcOutput(json: unknown): unknown {
  if (json === null || typeof json !== "object") return json
  const record = json as Record<string, unknown>
  if ("data" in record) {
    const data = record.data
    if (data !== null && typeof data === "object" && "output" in data) {
      return (data as Record<string, unknown>).output
    }
    if ("output" in record) return record.output
    return data
  }
  if ("output" in record) return record.output
  return json
}
```

- The output can be `{ output }`, `{ data: { output } }`, `{ data }` or the body
  itself depending on the host response.
- When `ok !== true`, extract the message in this order: `json.message`,
  `json.error`, `text`, `HTTP <status>`, then a generic fallback. Preferring the
  JSON error avoids surfacing raw serialized bodies or bare status codes.
- Treat an unexpected or missing `output` as an error instead of coercing
  `undefined` into UI state.

`Server.OnEvent` delivers a `ServerEvent`. Check `event.serverId` against the
active server before applying a payload. Now that OpenCode 2.6.7 serves GUI
plugins from the active server (Desktop remote servers and OpenCode Web), do
not pass `{ server: "*" }` or `allServers: true` in the GUI: the host rejects
wildcard subscriptions for server-delivered plugins during setup. Omit the
filter (it follows the active window server for local plugins and is pinned to
the plugin's origin for server-delivered plugins) and filter `event.serverId`.
Inspect `event.data` and peel only wrapper keys (`data`, `output`, possibly
nested) while preserving domain keys such as `settings` or `running`. Add
fixtures for every wrapper shape.

## TUI RPC location and rejection shape

Plugin TUI code calls its server RPC through the promise `@opencode/client`
binding (`ctx.client.rpc(Definition)`), not through `Server.RpcAsync` (that is
the Desktop Psychoscript API). In OpenCode 2.6 every method call is
location-scoped and takes a second options argument:

```ts
const rpc = client.rpc(AcmeSettingsRpc)
await rpc.get({}, { location: { directory } })
await rpc.set({ settings }, { location: { directory } })
await rpc.reset({}, { location: { directory } })
```

- `ctx.location` is `LocationRef | undefined` (`{ directory, workspaceID? }`).
  Read it through a getter (`() => ctx.location`) like the client, because the
  active location/client can change after a server restart. Build the options
  dynamically and include `location` only when a directory is known (or pass
  `{ location: ctx.location }` if the helper accepts it):
  ```ts
  export type RpcLocation = { readonly directory?: string }

  function callOptions(
    location?: () => RpcLocation | undefined,
    signal?: AbortSignal,
  ) {
    const directory = location?.()?.directory
    return {
      ...(directory === undefined ? {} : { location: { directory } }),
      ...(signal === undefined ? {} : { signal }),
    }
  }
  ```
- Pass the options to **every** method call, including settings
  `get`/`set`/`reset`, debug `write`/`info`/`clear`, approvals
  `stats`/`owners`/`entries`/`search`/`remove*`/`purge`, status/play/stop
  actions and diagnostics. Omitting the options returns HTTP 400 from the host.
- Event subscriptions (`.events.on(name, handler, options)`) accept only
  `{ signal }`; do not pass `location` there.
- Promise RPC rejections are plain objects, not `Error` instances:
  ```ts
  type RpcRejection = { type: string; message: string; data?: unknown }
  ```
  `String(cause)` and `cause instanceof Error ? cause.message : String(cause)`
  both display `[object Object]` for these rejects. Use one shared helper for
  TUI settings/debug/approvals/dialog errors, Desktop GUI errors and debug log
  details:
  ```ts
  // gui/lib/errors.ts (pure, shared by GUI, server and TUI)
  export function errorMessage(cause: unknown): string {
    if (cause instanceof Error && cause.message !== "") return cause.message
    if (cause !== null && typeof cause === "object" && "message" in cause) {
      const message = (cause as { message?: unknown }).message
      if (message !== undefined && message !== null && String(message) !== "") {
        return String(message)
      }
    }
    return String(cause)
  }
  ```
- Regression tests should use a fake `client.rpc` that records `(input, options)`
  for each method and assert `{ location: { directory } }`, plus reject with
  `{ type: "rpc", message: "..." }` and assert the UI/error callback receives
  the message rather than `[object Object]`.

## GUI settings sync

Psychoscript cannot use the legacy `@opencode/client` settings sync. Implement
a small sync helper inside the GUI folder:

1. Call `get` with `Server.RpcAsync(id, "get", {})` and unwrap the response as
   described above. Disable editing/actions until the first successful load and
   ignore `save`/`reset` before `loaded`, so defaults cannot overwrite unloaded
   server fields. Mark loaded on the first authoritative refresh, event, save
   or reset and start dependent controllers then.
2. Subscribe with `Server.OnEvent("rpc.<id>.updated")` (the full event name; a
   partial `"rpc.<id>"` prefix is less explicit and should not be used when the
   event name is known). Do not pass `{ server: "*" }` or `allServers: true`:
   a server-delivered plugin throws
   `"Remote plugin cannot subscribe to events from another server"` during
   setup. The host follows the active window server for local plugins and pins
   server-delivered plugins to their origin. Ignore events whose
   `event.serverId` is not the active/origin server. Keep one subscription per
   client lifetime rather than calling `Server.OnEvent` again on every
   reconnect/switch, which can accumulate host signal registrations.
3. Update local state first (optimistic update), then debounce `set` patches;
   merge queued patches before sending.
4. While a save is pending or in flight, ignore incoming `updated` events; if an
   event was skipped, refresh after the queue drains.
5. Ignore an event whose payload compares equal to the local value (own echo).
6. Keep a revision/generation for local edits and loads. If a refresh resolves
   after a newer local edit or save, discard the stale result instead of
   overwriting the newer optimistic state.
7. If a save fails, report the error and refresh only when the current revision
   is still the failed one and no newer edit or reset is pending. A forced
   reload while a newer debounce/save is queued would discard that edit.
8. On load/save/reset failure, store an error message and show a Connection
   section with Retry rather than crashing the page.
9. Re-read settings on `Server.Connected.Connect` (or reconnect the event
   stream) when available.
10. Track settings per server: follow the routed session server (`Sessions`,
    `Server` options `{ server }`). On an active-server switch, increment a
    server epoch/generation, cancel the pending debounce timer, clear server
    scoped state, and ignore in-flight saves, resets and refreshes from the old
    epoch. Scope pending counters/queues by epoch so an old server's operation
    cannot block the new server.
11. Async actions that touch per-server state (start/stop, reset, status,
    diagnostics, debug info/clear, version) must capture the server generation
    and drop completions from an old server. Reset shared loading/busy flags on
    switch so the page cannot remain disabled.
12. Call `changed.Fire()` after every state mutation read by a `view.Memo`.
13. Compare an incoming event with local state before checking pending state:
    a matching own echo must be ignored without marking a skipped event or
    triggering an extra refresh. Only a differing external event while a save
    is pending sets the pending-refresh flag.
14. Serialize client `set` and `reset` operations and guard late responses.
    `reset()` must return a real success/result used for its toast; a rollback
    refresh that clears the displayed error must not turn a failed reset into
    success. Preserve edits queued during a reset and flush them after it.
15. Guard version/status/action refreshes with a request sequence id in addition
    to the server epoch so an older failure cannot clear a newer value.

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
- OpenCode 2.6.7+ serves GUI plugins from the active server: Desktop reads
  local-path plugins from its local sidecar and server-delivered plugins from
  the active server (including remote `opencode serve`), and OpenCode Web uses
  the server that serves the page. On 2.6.0–2.6.6 only the local sidecar loads
  GUI plugins; state the version requirement when documenting Web/remote GUIs.
- Server-delivered plugins are isolated per originating server: trust,
  settings/`Store`, secrets, RPC/HTTP requests, sessions/servers/tabs and
  events stay on that server. The hub/page server's plugin stays mounted while
  another server is active but is still confined to its origin
  (`Sessions.Routed()` and `Servers.Current()` return `null`, and it cannot
  read/observe the other server). For sessions on another server, install the
  plugin on that server; its copy is used when that server is active. Document
  this; cross-server live data is not supported in 2.6.7 (#74029 open, keeps
  RPC/events pinned). Local-path plugins configured in Desktop's local
  `opencode.json(c)` are not server-scoped and keep access across the window's
  servers.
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
- Keep the last successful version/status when a transient refresh fails and
  show the error; do not clear the displayed value.
- Keep `plugin.toml` `version` equal to `package.json`; add a package check
  that fails when they drift.

## Debug surface

The common GUI checks are:

- Debug logging switch writes the `debug` setting through the settings patch.
- Log file row shows `<path> · <size>` from the debug `info` method.
- Copy calls `System.CopyText(path)`; Reveal calls `System.Reveal(path)`.
- Clear calls the debug `clear` method, refreshes info and shows a toast.
- Refresh `info` after confirmed settings saves and resets (they can append log
  lines), on reconnect, and after clear. TUI dialogs that show path/size should
  refresh after save, reset and clear too.
- A server reset restores defaults, often `debug: false`: capture whether debug
  was enabled before resetting if the reset itself should be logged.
- Clear removes the active log and rotated backups (for example
  `debug.log.1`) and resets cached sizes; a new log line recreates the file.
- Debug lines contain only event names, decisions, counts and safe metadata.

## Events and HTTP reads

- `Server.OnEvent(prefix)` fires for every event type starting with `prefix`.
  RPC events are `rpc.<rpcId>.<eventName>`; subscribe to the specific prefix.
  Never use `{ server: "*" }` or `allServers: true` in the GUI: the 2.6.7 host
  rejects them for server-delivered plugins (`"Remote plugin cannot subscribe
  to events from another server"`), aborting `defineWindow`; without options
  the host follows the active window server for local plugins and pins
  server-delivered plugins to their origin. Filter `event.serverId` and avoid
  re-calling `OnEvent` on every reconnect/server switch.
- The server half runs once per open location. `ctx.event.subscribe` can
  deliver a location event to every instance, even though storage is shared.
  For listeners with side effects (approval mirrors, counters, cleanup), compare
  `event.location` (`directory` and `workspaceID`) with `ctx.location` before
  acting, and verify the session's location when `event.location` is absent.
  Keep in-memory locks/maps per instance in mind: they do not serialize writes
  from another location instance.
- `Server.Resource(path, version, items?, options?)` is a cached GET read that
  is safe inside render. Include its `generation` in the surrounding memo
  version.
- For dynamic requests from handlers use `Server.RequestAsync(method, path,
  body, { server?, directory?, timeout? })`. The default is the window's active
  server. For a server-delivered plugin all requests are confined to its origin
  server; passing `"local"`, `local:` or another server throws. A local-path
  plugin can pass `server` when reading a session on another server. Never use
  `Sessions.List({ server: "*" })` from a server-delivered GUI: the host
  returns `[]`; omit the filter or pass the active/origin server.
- Raw HTTP route payloads may be wrapped (`{ location, data }`, `{ data }`)
  and location-scoped unlike SDK results; centralise route-specific unwrapping
  and pass `directory` only for workspace/location-scoped routes (see
  `2.5-to-2.6-mapping.md`).
- For server RPC calls from event handlers use `Server.RpcAsync(rpcId, method,
  input, { server?, directory? })`.
- Filter `Server.OnEvent` payloads by `event.serverId` when the host supplies
  it and the plugin follows the active/origin server. Wrap
  `System.OpenExternal`, clipboard and reveal actions in `try/catch`: they are
  gated to the active server for server-delivered plugins and a hub plugin
  mounted on another server can otherwise throw uncaught.
