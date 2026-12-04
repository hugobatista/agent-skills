import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

export default defineConfig({
  plugins: [gui()],
  // `bun run scripts/build.ts` writes the server, TUI and RPC bundles first.
  // Vite must not empty dist when it writes the desktop bundle.
  build: { emptyOutDir: false },
})
