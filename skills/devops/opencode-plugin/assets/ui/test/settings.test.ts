import { expect, test } from "bun:test"
import { DEFAULT_SETTINGS, sanitizeSettings, settingsFromEnvelope } from "../gui/lib/settings"

test("falls back to defaults", () => {
  expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
})

test("keeps valid values and drops unknown fields", () => {
  expect(sanitizeSettings({ enabled: false, label: "custom", extra: true })).toEqual({
    enabled: false,
    label: "custom",
    debug: false,
  })
})

test("reads the RPC envelope", () => {
  expect(settingsFromEnvelope({ settings: { enabled: true, label: "hello" } })).toEqual({
    enabled: true,
    label: "hello",
    debug: false,
  })
})
