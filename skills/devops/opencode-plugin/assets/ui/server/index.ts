import { Plugin } from "@opencode/plugin"
import { PluginDebugRpc } from "./debug-rpc"
import { clearDebug, debugPath, debugSize, writeDebug } from "./debug"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "../gui/lib/settings"
import { PLUGIN_VERSION } from "./version"

// The server owns the canonical settings. The TUI and the desktop app edit the
// same object through this RPC, and both receive the `updated` event.
export default Plugin.define({
  id: "__ID__",
  async setup(ctx) {
    let settings = sanitizeSettings(await ctx.storage.get("settings"))
    let notify: ((settings: PluginSettings) => Promise<void>) | undefined

    const registration = await ctx.rpc.register(PluginSettingsRpc, {
      get: async () => ({ settings }),
      set: async (input) => {
        settings = sanitizeSettings(settingsFromEnvelope(input))
        await ctx.storage.set("settings", settings)
        await notify?.(settings)
        if (settings.debug) writeDebug("debug", "settings saved", `enabled=${settings.enabled} debug=${settings.debug}`)
        return { settings }
      },
      reset: async () => {
        const wasDebug = settings.debug
        await ctx.storage.remove("settings")
        settings = sanitizeSettings(undefined)
        await notify?.(settings)
        if (wasDebug) writeDebug("debug", "settings reset")
        return { settings }
      },
      version: async () => ({ version: PLUGIN_VERSION }),
    })

    notify = (next) => registration.events.emit("updated", { settings: next })

    await ctx.rpc.register(PluginDebugRpc, {
      info: async () => ({ path: debugPath(), bytes: debugSize() }),
      write: async (input) => {
        const value = input as { level?: unknown; message?: unknown; details?: unknown }
        if (value.level === "debug" || value.level === "warn" || value.level === "error") {
          if (typeof value.message === "string") {
            writeDebug(value.level, value.message, typeof value.details === "string" ? value.details : undefined)
          }
        }
        return {}
      },
      clear: async () => {
        clearDebug()
        return {}
      },
    })
  },
})
