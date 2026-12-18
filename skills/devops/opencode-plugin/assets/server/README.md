# __NAME__

__DESCRIPTION__

## Development

```bash
bun install
bun run typecheck
bun test
bun run build
```

## Updating

OpenCode's background service caches package entrypoints from `package.json` at
startup. After installing an update that changes `exports`, restart the service
(`opencode service restart`, or stop/start the service or app) and reload or
reopen clients; restarting only the client window keeps the cached entrypoint.

CI is generated with the `node-ci` skill, then the OpenCode host steps are
applied. Releases follow the `draft-release` skill.
