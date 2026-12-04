import { Command, Plugin, SettingsPage } from "@opencode/plugin/gui"
import { createSignal, onCleanup } from "solid-js"
import { createSettingsSync } from "./settings-client"
import { sanitizeSettings } from "./settings"
import { PluginSettingsPage } from "./settings-page"

export default Plugin.define({
  setup(ctx) {
    const [settings, setSettings] = createSignal(sanitizeSettings(undefined))
    const [error, setError] = createSignal<string>()

    const sync = createSettingsSync({
      client: () => ctx.client,
      set: (next) => {
        setSettings(next)
        setError(undefined)
      },
      onLoadError: setError,
      onSaveError: (message) => {
        setError(message)
        ctx.toast.show({
          title: "__TITLE__",
          description: "Could not save the shared settings.",
          variant: "error",
        })
      },
    })
    sync.connect()

    ctx.add(SettingsPage, {
      id: "__ID__",
      title: "__TITLE__ settings",
      render: () => (
        <PluginSettingsPage
          settings={settings}
          error={error}
          save={(next) => void sync.save(next)}
          reset={() => void sync.reset()}
          refresh={() => void sync.refresh(true)}
        />
      ),
    })

    ctx.add(Command, () => ({
      id: "__ID__.settings",
      title: "__TITLE__ settings",
      description: "Edit the shared settings",
      group: "__TITLE__",
      run: () => ctx.layout.settings("__ID__"),
    }))

    onCleanup(() => sync.stop())
  },
})
