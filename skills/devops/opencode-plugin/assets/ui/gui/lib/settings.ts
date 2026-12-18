export type PluginSettings = {
  readonly enabled: boolean
  readonly label: string
  readonly debug: boolean
}

export const DEFAULT_SETTINGS: PluginSettings = {
  enabled: true,
  label: "__TITLE__",
  debug: false,
}

/** Normalize stored or received settings, falling back per field. */
export function sanitizeSettings(value: unknown): PluginSettings {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {}
  return {
    enabled: typeof record.enabled === "boolean" ? record.enabled : DEFAULT_SETTINGS.enabled,
    label: typeof record.label === "string" ? record.label : DEFAULT_SETTINGS.label,
    debug: typeof record.debug === "boolean" ? record.debug : DEFAULT_SETTINGS.debug,
  }
}

/** Read the `{ settings }` envelope used by the RPC methods and event. */
export function settingsFromEnvelope(value: unknown): PluginSettings {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {}
  return sanitizeSettings(record.settings)
}
