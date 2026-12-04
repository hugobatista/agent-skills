import { Plugin } from "@opencode/plugin"
import { PluginSettingsRpc } from "./rpc"
import { sanitizeSettings, settingsFromEnvelope, type PluginSettings } from "./settings"

// The server owns the canonical settings. The TUI and the desktop app edit the
// same object through this RPC, and both receive the `updated` event.
export default Plugin.define({
  id: "__ID__",
  async setup(ctx) {
    let notify: ((settings: PluginSettings) => Promise<void>) | undefined

    const registration = await ctx.rpc.register(PluginSettingsRpc, {
      get: async () => ({ settings: sanitizeSettings(await ctx.storage.get("settings")) }),
      set: async (input) => {
        const settings = sanitizeSettings(settingsFromEnvelope(input))
        await ctx.storage.set("settings", settings)
        await notify?.(settings)
        return { settings }
      },
      reset: async () => {
        await ctx.storage.remove("settings")
        const settings = sanitizeSettings(undefined)
        await notify?.(settings)
        return { settings }
      },
    })

    notify = (settings) => registration.events.emit("updated", { settings })
  },
})
