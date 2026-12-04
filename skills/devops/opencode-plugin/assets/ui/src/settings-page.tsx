import { Show, type Accessor } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import type { PluginSettings } from "./settings"

export type PluginSettingsPageProps = {
  readonly settings: Accessor<PluginSettings>
  readonly error: Accessor<string | undefined>
  readonly save: (next: PluginSettings) => void
  readonly reset: () => void
  readonly refresh: () => void
}

export function PluginSettingsPage(props: PluginSettingsPageProps) {
  const ui = usePlugin().ui

  return (
    <ui.SettingsLayout
      title="__TITLE__"
      description="Shared with the TUI. Settings are stored on this server and apply live."
    >
      <Show when={props.error()}>
        {(message) => (
          <ui.SettingsSection title="Connection">
            <ui.SettingsRow title="Shared settings unavailable" description={message()}>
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
        <ui.SettingsRow id="__ID__-label" title="Label" description="Text shown by the plugin.">
          <div style={{ width: "320px", "max-width": "100%" }}>
            <ui.TextInput
              label="Label"
              value={props.settings().label}
              onInput={(value) => props.save({ ...props.settings(), label: value })}
            />
          </div>
        </ui.SettingsRow>
      </ui.SettingsSection>

      <ui.SettingsSection title="Reset">
        <ui.SettingsRow id="__ID__-reset" title="Reset to defaults" description="Remove the stored settings.">
          <ui.Button size="small" onClick={props.reset}>
            Reset
          </ui.Button>
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}
