import pkg from "../package.json"

/** The installed package version, inlined by the Bun build and the server RPC. */
export const PLUGIN_VERSION: string = pkg.version
