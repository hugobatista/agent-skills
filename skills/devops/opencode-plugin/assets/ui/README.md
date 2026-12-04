# __NAME__

__DESCRIPTION__

This plugin has a TUI and a Desktop surface. Both edit the same settings,
stored by the server in the plugin's SDK storage.

## Development

```bash
bun install
bun run typecheck
bun test
bun run build
bun run check:package
```

CI is generated with the `node-ci` skill, then the OpenCode host steps are
applied. Releases follow the `draft-release` skill.
