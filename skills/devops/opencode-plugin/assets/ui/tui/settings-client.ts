import type { OpenCodeClient } from "@opencode/client"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "../gui/lib/settings"
import { errorMessage } from "../gui/lib/errors"

export type RpcLocation = { readonly directory?: string }

/** RPC plumbing used by the TUI settings dialog. */
export type SettingsSync = {
  connect(): void
  refresh(force?: boolean): Promise<void>
  save(next: PluginSettings): Promise<void>
  reset(): Promise<void>
  stop(): void
}

export type SettingsSyncOptions = {
  /** Read the client where it is used: it changes after a server restart. */
  readonly client: () => OpenCodeClient
  /** Read the active location where it is used: TUI RPCs are location-scoped. */
  readonly location?: () => RpcLocation | undefined
  readonly set: (next: PluginSettings) => void
  /** Skip an incoming value while the caller has a local edit pending. */
  readonly canApply?: (next: PluginSettings) => boolean
  readonly onLoadError?: (message: string) => void
  readonly onSaveError?: (message: string) => void
}

function callOptions(options: SettingsSyncOptions) {
  const directory = options.location?.()?.directory
  return directory === undefined ? {} : { location: { directory } }
}

export function createSettingsSync(options: SettingsSyncOptions): SettingsSync {
  let stopEvents: (() => void) | undefined
  let stopped = false

  function rpc() {
    const client = options.client()
    if (typeof client.rpc !== "function") return undefined
    return client.rpc(PluginSettingsRpc)
  }

  async function refresh(force = false): Promise<void> {
    const client = rpc()
    if (!client) return
    try {
      const next = settingsFromEnvelope(await client.get({}, callOptions(options)))
      if (stopped) return
      if (!force && options.canApply && !options.canApply(next)) return
      options.set(next)
    } catch (cause) {
      if (!stopped) options.onLoadError?.(errorMessage(cause))
    }
  }

  function connect(): void {
    stopped = false
    stopEvents?.()
    stopEvents = undefined
    const client = rpc()
    if (client) {
      try {
        stopEvents = client.events.on("updated", (event) => {
          if (stopped) return
          const next = settingsFromEnvelope(event.data)
          if (options.canApply && !options.canApply(next)) return
          if (!stopped) options.set(next)
        })
      } catch (cause) {
        options.onLoadError?.(errorMessage(cause))
      }
    }
    void refresh()
  }

  async function save(next: PluginSettings): Promise<void> {
    const value = sanitizeSettings(next)
    options.set(value)
    const client = rpc()
    if (!client) return
    try {
      const saved = settingsFromEnvelope(await client.set({ settings: value }, callOptions(options)))
      if (!stopped) options.set(saved)
    } catch (cause) {
      if (stopped) return
      options.onSaveError?.(errorMessage(cause))
      await refresh(true)
    }
  }

  async function reset(): Promise<void> {
    const client = rpc()
    if (!client) {
      options.set(sanitizeSettings(undefined))
      return
    }
    try {
      const saved = settingsFromEnvelope(await client.reset({}, callOptions(options)))
      if (!stopped) options.set(saved)
    } catch (cause) {
      if (stopped) return
      options.onSaveError?.(errorMessage(cause))
      await refresh(true)
    }
  }

  return {
    connect,
    refresh,
    save,
    reset,
    stop: () => {
      stopped = true
      stopEvents?.()
      stopEvents = undefined
    },
  }
}
