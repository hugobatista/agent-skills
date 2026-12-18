import { Rpc } from "@opencode/plugin/rpc"
import { debugContract, settingsContract } from "../gui/lib/contracts"

/** TUI-local host bindings for the shared pure contracts. */
export const PluginSettingsRpc = Rpc.define(settingsContract)
export const PluginDebugRpc = Rpc.define(debugContract)
