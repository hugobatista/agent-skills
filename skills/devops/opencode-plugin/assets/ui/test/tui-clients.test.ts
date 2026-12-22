import { describe, expect, test } from "bun:test"
import type { OpenCodeClient } from "@opencode/client"
import { errorMessage } from "../gui/lib/errors"
import { createDebugClient } from "../tui/debug-client"
import { createSettingsSync } from "../tui/settings-client"

function fakeSettingsRpc() {
  const calls: Array<{ method: string; input: unknown; options: unknown }> = []
  const envelope = { settings: { enabled: true, label: "ok", debug: false } }
  const rpc = {
    get: async (input: unknown, options: unknown) => {
      calls.push({ method: "get", input, options })
      return envelope
    },
    set: async (input: unknown, options: unknown) => {
      calls.push({ method: "set", input, options })
      return envelope
    },
    reset: async (input: unknown, options: unknown) => {
      calls.push({ method: "reset", input, options })
      return envelope
    },
    events: { on: () => () => {} },
  }
  return { rpc, calls }
}

describe("TUI RPC clients", () => {
  test("settings sync passes the active location on get, set and reset", async () => {
    const fake = fakeSettingsRpc()
    const client = { rpc: () => fake.rpc } as unknown as OpenCodeClient
    const sync = createSettingsSync({
      client: () => client,
      location: () => ({ directory: "/workspace" }),
      set: () => {},
    })
    await sync.refresh()
    await sync.save({ enabled: true, label: "ok", debug: false })
    await sync.reset()
    expect(fake.calls.map((call) => call.method)).toEqual(["get", "set", "reset"])
    for (const call of fake.calls) {
      expect(call.options).toEqual({ location: { directory: "/workspace" } })
    }
  })

  test("settings sync formats object rejections instead of [object Object]", async () => {
    const rpc = {
      get: async () => {
        throw { type: "rpc", message: "settings unavailable" }
      },
      set: async () => ({}),
      reset: async () => ({}),
      events: { on: () => () => {} },
    }
    const client = { rpc: () => rpc } as unknown as OpenCodeClient
    const errors: string[] = []
    const sync = createSettingsSync({
      client: () => client,
      set: () => {},
      onLoadError: (message) => errors.push(message),
    })
    await sync.refresh()
    expect(errors).toEqual(["settings unavailable"])
  })

  test("debug client passes location and forwards object error messages", async () => {
    const writes: unknown[] = []
    const options: unknown[] = []
    const rpc = {
      write: async (input: unknown, callOptions: unknown) => {
        writes.push(input)
        options.push(callOptions)
        return {}
      },
      info: async (_input: unknown, callOptions: unknown) => {
        options.push(callOptions)
        return { path: "/tmp/debug.log", bytes: 12 }
      },
      clear: async (_input: unknown, callOptions: unknown) => {
        options.push(callOptions)
        return {}
      },
    }
    const client = { rpc: () => rpc } as unknown as OpenCodeClient
    const debug = createDebugClient(() => client, () => ({ directory: "/workspace" }))
    const original = console.error
    console.error = () => {}
    try {
      debug.error("failed", { type: "rpc", message: "boom" })
    } finally {
      console.error = original
    }
    expect(writes[0]).toEqual({
      level: "error",
      message: "failed",
      details: JSON.stringify({ error: "boom" }),
    })
    await debug.info()
    await debug.clear()
    expect(options).toEqual([
      { location: { directory: "/workspace" } },
      { location: { directory: "/workspace" } },
      { location: { directory: "/workspace" } },
    ])
  })

  test("errorMessage handles Error, object rejections and fallbacks", () => {
    expect(errorMessage(new Error("real error"))).toBe("real error")
    expect(errorMessage({ type: "rpc", message: "object error" })).toBe("object error")
    expect(errorMessage("plain")).toBe("plain")
  })
})
