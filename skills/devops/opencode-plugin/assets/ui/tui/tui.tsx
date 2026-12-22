/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { createSignal } from "solid-js"
import { createSettingsSync } from "./settings-client"
import { sanitizeSettings, type PluginSettings } from "../gui/lib/settings"
import { createDebugClient, formatBytes, type DebugInfo } from "./debug-client"
import { PLUGIN_VERSION } from "./version"

export default Plugin.define({
  id: "__ID__",
  setup(ctx: Context) {
    const [settings, setSettings] = createSignal<PluginSettings>(sanitizeSettings(undefined))

    const sync = createSettingsSync({
      client: () => ctx.client,
      location: () => ctx.location,
      set: setSettings,
      onSaveError: (message) => ctx.ui.toast.show({ variant: "error", message }),
    })
    sync.connect()

    const debug = createDebugClient(() => ctx.client, () => ctx.location)
    let debugInfo: DebugInfo | undefined
    void debug.info().then((info) => {
      debugInfo = info
    })

    async function edit(): Promise<void> {
      const current = settings()
      if (!current.enabled) {
        const choice = await ctx.ui.dialog.select<"enabled" | "done">({
          title: "__TITLE__ settings",
          options: [
            { title: "Enabled", value: "enabled", description: "off", category: "General" },
            {
              title: "Version",
              value: "done",
              description: `v${PLUGIN_VERSION}`,
              category: "About",
              disabled: true,
            },
            { title: "Done", value: "done" },
          ],
        })
        if (choice === "enabled") await sync.save({ ...current, enabled: true })
        return
      }
      const choice = await ctx.ui.dialog.select<"enabled" | "label" | "debug" | "debugInfo" | "debugClear" | "reset" | "done">({
        title: "__TITLE__ settings",
        options: [
          { title: "Enabled", value: "enabled", description: current.enabled ? "on" : "off" },
          { title: "Label", value: "label", description: current.label },
          { title: "Debug logging", value: "debug", description: current.debug ? "on" : "off", category: "Debug" },
          {
            title: "Log file",
            value: "debugInfo",
            description:
              debugInfo === undefined ? "loading…" : `${debugInfo.path} · ${formatBytes(debugInfo.bytes)}`,
            category: "Debug",
            disabled: true,
          },
          {
            title: "Clear debug log",
            value: "debugClear",
            description: "Remove the current debug log file",
            category: "Debug",
          },
          { title: "Reset settings", value: "reset" },
          {
            title: "Version",
            value: "done",
            description: `v${PLUGIN_VERSION}`,
            category: "About",
            disabled: true,
          },
          { title: "Done", value: "done" },
        ],
      })

      if (choice === "enabled") {
        await sync.save({ ...current, enabled: !current.enabled })
      } else if (choice === "label") {
        const value = await ctx.ui.dialog.prompt({ title: "Label", value: current.label })
        if (value !== undefined) await sync.save({ ...current, label: value })
      } else if (choice === "debug") {
        await sync.save({ ...current, debug: !current.debug })
      } else if (choice === "debugInfo") {
        await ctx.ui.dialog.alert({
          title: "Debug log",
          message:
            debugInfo === undefined
              ? "The log is not available yet."
              : `${debugInfo.path} · ${formatBytes(debugInfo.bytes)}`,
        })
      } else if (choice === "debugClear") {
        await debug.clear()
        debugInfo = await debug.info()
        ctx.ui.toast.show({ message: "Debug log cleared", variant: "success" })
      } else if (choice === "reset") {
        const confirmed = await ctx.ui.dialog.confirm({
          title: "Reset settings?",
          message: "Restore the built-in settings. Stored data is kept.",
          label: { confirm: "Reset", cancel: "Cancel" },
        })
        if (confirmed) await sync.reset()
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
