import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "__ID__",
  async setup(ctx) {
    const hook = await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "bash") return
      // Inspect or mutate event.input before the tool runs.
      void event
    })

    return () => hook.dispose()
  },
})
