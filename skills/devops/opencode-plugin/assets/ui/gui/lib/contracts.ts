/**
 * Pure RPC contracts shared by the Desktop GUI, server and TUI.
 *
 * This module must stay importable from inside the Psychoscript GUI folder:
 * no host imports, only plain JSON Schema and contract data. Host-bound
 * `Rpc.define(...)` bindings live in server/rpc.ts, server/debug-rpc.ts and
 * tui/rpc.ts.
 */

const Settings = {
  type: "object",
  properties: {
    enabled: { type: "boolean" },
    label: { type: "string" },
    debug: { type: "boolean" },
  },
  required: ["enabled", "label", "debug"],
  additionalProperties: false,
} as const

const Envelope = {
  type: "object",
  properties: { settings: Settings },
  required: ["settings"],
  additionalProperties: false,
} as const

const Empty = { type: "object", additionalProperties: false } as const

const Version = {
  type: "object",
  properties: { version: { type: "string" } },
  required: ["version"],
  additionalProperties: false,
} as const

export const settingsContract = {
  id: "__ID__.settings",
  methods: {
    get: { input: Empty, output: Envelope },
    set: { input: Envelope, output: Envelope },
    reset: { input: Empty, output: Envelope },
    version: { input: Empty, output: Version },
  },
  events: {
    updated: { schema: Envelope },
  },
} as const

const DebugWrite = {
  type: "object",
  properties: {
    level: { type: "string", enum: ["debug", "warn", "error"] },
    message: { type: "string" },
    details: { type: "string" },
  },
  required: ["level", "message"],
  additionalProperties: false,
} as const

const InfoOutput = {
  type: "object",
  properties: {
    path: { type: "string" },
    bytes: { type: "number" },
  },
  required: ["path", "bytes"],
  additionalProperties: false,
} as const

export const debugContract = {
  id: "__ID__.debug",
  methods: {
    info: { input: Empty, output: InfoOutput },
    write: { input: DebugWrite, output: Empty },
    clear: { input: Empty, output: Empty },
  },
  events: {},
} as const
