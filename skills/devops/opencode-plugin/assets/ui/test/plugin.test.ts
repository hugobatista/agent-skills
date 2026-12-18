import { expect, test } from "bun:test"
import plugin from "../server/index"

test("exports a plugin definition", () => {
  expect(plugin.id).toBe("__ID__")
  expect(typeof plugin.setup).toBe("function")
})
