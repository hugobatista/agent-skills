---
name: discord-send
description: Send messages to Discord channels via webhooks. Covers text, embeds, file attachments, threads.
author: hugobatista
---

## Prerequisites

Verify these before starting. If a check fails, report it and stop.

| Requirement | Check | If missing |
|---|---|---|
| Node.js >= 20, or Bun >= 1.0 | `node --version` or `bun --version` | Install Node 20+ from nodejs.org, or use Bun |
| Config file | `node ~/.agents/skills/discord-send/scripts/send.mjs check` | Copy `assets/webhooks.json.example` to `~/.config/opencode/skills-config/discord-send/webhooks.json` and fill it in |
| Valid webhook | same `check` command (GET, does not post) | Create a webhook in the channel settings and paste its URL |

Adjust the path if the skill is installed elsewhere. Replace `node` with `bun` if Node is absent.

The script exits `2` on a failed prerequisite or config, `1` on an API or network error, and `0` on success.

## Security model

The webhook URL is a write credential: anyone who has it can post to the channel. The script reads it from the config and never prints it or the request URL. Never read the config file yourself, never echo the webhook, and do not call the endpoint with raw `curl`.

This keeps the secret out of the conversation, the session history, and logs. It is not a security boundary: an agent with shell access can still read the file on purpose. If the webhook may have leaked, delete it in the channel settings and create a new one.

## Setup

Config path: `~/.config/opencode/skills-config/discord-send/webhooks.json` when that directory exists, otherwise the skill directory. See `assets/webhooks.json.example`:

```json
{"webhooks": {"default": "https://discord.com/api/webhooks/...", "alerts": "https://discord.com/api/webhooks/..."}}
```

Reference webhooks by name. If a name is missing, ask the user to add it to the config themselves. The URL is a credential and must not pass through the conversation.

## Text

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs text \
  --chat default --text "Build 42 passed"
```

Supports Discord-flavoured Markdown (bold, code, spoilers, quotes, lists). Max 2000 characters.

## Embed

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs embed --chat alerts \
  --json '{"title":"Build #42 — Success","description":"CI passed","color":5763719}'
```

For larger payloads use `--json-file path/to/embed.json`. An object without `embeds` or `content` is wrapped as a single embed.

Fields: `title`, `description`, `color` (decimal), `fields` (name/value/inline, max 25), `author` (name/url/icon_url), `footer` (text/icon_url), `image`/`thumbnail` (url), `timestamp` (ISO 8601). Max 10 embeds and 6000 characters total.

## File

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs file \
  --chat logs --file build.log --caption "Logs"
```

Repeat `--file` for up to 10 attachments. Default server limit is 10 MB total; boosted servers allow more, but the script keeps the conservative limit.

## Threads

Post into an existing thread:

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs text \
  --chat default --text "Reply" --thread 1234567890
```

Create a thread from the message:

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs text \
  --chat default --text "First post" --thread-name "Topic"
```

## Check before sending

```bash
node ~/.agents/skills/discord-send/scripts/send.mjs check --chat default --list-chats
```

The check uses `GET` and does not post a message. `--dry-run` prints the payload with the webhook redacted and sends nothing.

## Errors

The script prints `ok message_id=...` or `error <code>: <description>`.

| Code | Meaning |
|------|---------|
| 400  | Bad payload — malformed JSON, embed too large, content too long |
| 401  | Invalid webhook token |
| 403  | Webhook disabled or missing permissions |
| 404  | Unknown webhook — it was deleted |
| 429  | Rate limited — wait `retry_after` seconds |
| 5xx  | Discord error — retry after a moment |

Do not re-run a send to "check" delivery — that duplicates the message.
