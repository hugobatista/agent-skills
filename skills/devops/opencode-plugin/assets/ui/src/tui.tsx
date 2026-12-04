/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { createSignal } from "solid-js"
import { createSettingsSync } from "./settings-client"
import { sanitizeSettings, type PluginSettings } from "./settings"

export default Plugin.define({
  id: "__ID__",
  setup(ctx: Context) {
    const [settings, setSettings] = createSignal<PluginSettings>(sanitizeSettings(undefined))

    const sync = createSettingsSync({
      client: () => ctx.client,
      set: setSettings,
      onSaveError: (message) => ctx.ui.toast.show({ variant: "error", message }),
    })
    sync.connect()

    async function edit(): Promise<void> {
      const current = settings()
      const choice = await ctx.ui.dialog.select<"enabled" | "label" | "reset" | "done">({
        title: "__TITLE__ settings",
        options: [
          { title: "Enabled", value: "enabled", description: current.enabled ? "on" : "off" },
          { title: "Label", value: "label", description: current.label },
          { title: "Reset to defaults", value: "reset" },
          { title: "Done", value: "done" },
        ],
      })

      if (choice === "enabled") {
        await sync.save({ ...current, enabled: !current.enabled })
      } else if (choice === "label") {
        const value = await ctx.ui.dialog.prompt({ title: "Label", value: current.label })
        if (value !== undefined) await sync.save({ ...current, label: value })
      } else if (choice === "reset") {
        await sync.reset()
      }
    }

    // `mode: "global"` exposes the command in the palette and as a slash command.
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "__ID__.settings",
          title: "__TITLE__ settings",
          description: "Edit the shared settings",
          group: "__TITLE__",
          bind: false,
          palette: true,
          slash: { name: "__SLASH__" },
          run: () => void edit(),
        },
      ],
    }))

    return () => sync.stop()
  },
})
