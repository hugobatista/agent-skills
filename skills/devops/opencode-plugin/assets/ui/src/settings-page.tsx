import { Show, createSignal, type Accessor } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { createDebugClient, type DebugInfo } from "./debug-client"
import { DebugSection } from "./debug-section"
import type { PluginSettings } from "./settings"
import { PLUGIN_VERSION } from "./version"

export type PluginSettingsPageProps = {
  readonly settings: Accessor<PluginSettings>
  readonly error: Accessor<string | undefined>
  readonly save: (next: PluginSettings) => void
  readonly reset: () => void
  readonly refresh: () => void
}

export function PluginSettingsPage(props: PluginSettingsPageProps) {
  const plugin = usePlugin()
  const ui = plugin.ui
  const debug = createDebugClient(() => plugin.client)
  const [debugInfo, setDebugInfo] = createSignal<DebugInfo>()
  void debug.info().then(setDebugInfo)

  return (
    <ui.SettingsLayout
      title="__TITLE__"
      description="Settings are stored on the server and shared by the TUI and Desktop. Changes apply live."
    >
      <Show when={props.error()}>
        {(message) => (
          <ui.SettingsSection title="Connection">
            <ui.SettingsRow title="Server unavailable" description={message()}>
              <ui.Button size="small" onClick={props.refresh}>
                Retry
              </ui.Button>
            </ui.SettingsRow>
          </ui.SettingsSection>
        )}
      </Show>

      <ui.SettingsSection title="General">
        <ui.SettingsRow id="__ID__-enabled" title="Enabled" description="Turn the plugin on or off.">
          <ui.Switch
            label="Enabled"
            hideLabel
            checked={props.settings().enabled}
            onChange={(checked) => props.save({ ...props.settings(), enabled: checked })}
          />
        </ui.SettingsRow>
        <Show when={props.settings().enabled}>
        <ui.SettingsRow id="__ID__-label" title="Label" description="Text shown by the plugin.">
          <div style={{ width: "320px", "max-width": "100%" }}>
            <ui.TextInput
              label="Label"
              value={props.settings().label}
              onInput={(value) => props.save({ ...props.settings(), label: value })}
            />
          </div>
        </ui.SettingsRow>
        </Show>
      </ui.SettingsSection>

      <Show when={props.settings().enabled}>
        <>
      <DebugSection
        debug={() => props.settings().debug}
        onToggle={(enabled) => props.save({ ...props.settings(), debug: enabled })}
        info={debugInfo}
        onClear={async () => {
          await debug.clear()
          setDebugInfo(await debug.info())
        }}
      />

      <ui.SettingsSection title="Reset">
        <ui.SettingsRow
          id="__ID__-reset"
          title="Reset settings"
          description="Restore the built-in settings. Stored data is kept."
        >
          <ui.Button
            size="small"
            onClick={() => {
              void plugin.dialogs.confirm({
                title: "Reset settings?",
                description: "Restore the built-in settings. Stored data is kept.",
                confirm: "Reset",
                danger: true,
              }).then((confirmed) => {
                if (confirmed) props.reset()
              })
            }}
          >
            Reset
          </ui.Button>
        </ui.SettingsRow>
      </ui.SettingsSection>
        </>
      </Show>

      <ui.SettingsSection title="About">
        <ui.SettingsRow id="__ID__-version" title="Version" description="Installed __TITLE__ plugin version.">
          <span>{`v${PLUGIN_VERSION}`}</span>
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}
