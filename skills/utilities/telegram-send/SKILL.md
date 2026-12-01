---
name: telegram-send
description: Send messages to Telegram chats via bot API. Covers text, HTML formatting, files, photos, topics.
author: hugobatista
disable-model-invocation: true
metadata:
  opencode/autoinvoke: false
---

## Prerequisites

Verify these before starting. If a check fails, report it and stop.

| Requirement | Check | If missing |
|---|---|---|
| Node.js >= 20, or Bun >= 1.0 | `node --version` or `bun --version` | Install Node 20+ from nodejs.org, or use Bun |
| Config file | `node ~/.agents/skills/telegram-send/scripts/send.mjs check` | Copy `assets/config.json.example` to `~/.config/opencode/skills-config/telegram-send/config.json` and fill it in |
| Valid bot token | same `check` command (calls `getMe`) | Create a bot with @BotFather (`/newbot`) and paste the token |
| Bot access to the chat | `send.mjs check --chat default` (calls `getChat`) | Add the bot to the group, or as a channel admin with post rights |

Adjust the path if the skill is installed elsewhere. Replace `node` with `bun` if Node is absent.

The script exits `2` on a failed prerequisite or config, `1` on an API or network error, and `0` on success.

## Security model

The script reads the token from the config and never prints the token or the request URL. Never read the config file yourself, never echo the token, and do not call the Bot API with raw `curl`.

This keeps the secret out of the conversation, the session history, and logs. It is not a security boundary: an agent with shell access can still read the file on purpose. If the token may have leaked, revoke it with @BotFather `/revoke` and update the config.

## Setup

Config path: `~/.config/opencode/skills-config/telegram-send/config.json` when that directory exists, otherwise the skill directory. See `assets/config.json.example`:

```json
{"bot_token": "123456789:AA...", "chats": {"default": "123456789", "alerts": "-1001234567890"}}
```

Reference chats by name. If a name is missing, ask the user for the `chat_id` and run `send.mjs set-chat --name NAME --id ID`; it updates the config without reading it. Do not edit the file yourself.

To discover an id, send a message to the bot and run `send.mjs updates`. Groups and channels have negative ids.

## Text

```bash
node ~/.agents/skills/telegram-send/scripts/send.mjs text \
  --chat default --text "<b>Done</b> — build 42 passed"
```

HTML is the default. Only `<`, `>`, and `&` need escaping (`&lt;`, `&gt;`, `&amp;`). Supported tags: `b`, `i`, `u`, `s`, `a href`, `code`, `pre`, `blockquote`, `span class="tg-spoiler"`. Use `--plain` for literal text.

Max 4096 characters per message. Split longer text into chunks and send them in order.

## Photo and file

```bash
node ~/.agents/skills/telegram-send/scripts/send.mjs photo \
  --chat default --file screenshot.png --caption "Screenshot"

node ~/.agents/skills/telegram-send/scripts/send.mjs file \
  --chat default --file build.log --caption "Logs"
```

Limits: 10 MB for photos, 50 MB for documents.

## Topics

Forum groups need a thread id:

```bash
node ~/.agents/skills/telegram-send/scripts/send.mjs text \
  --chat ops --text "Reply" --thread 42
```

## Silent

Add `--silent` to send without a push notification.

## Check before sending

```bash
node ~/.agents/skills/telegram-send/scripts/send.mjs check --chat default --list-chats
```

The output confirms the runtime, config, bot, and chat access without sending anything. `--dry-run` prints the request body with the token redacted and sends nothing.

## Errors

The script prints `ok message_id=...` or `error <code>: <description>`.

| Code | Meaning |
|------|---------|
| 400  | Bad request — wrong `chat_id`, bad HTML, text too long |
| 401  | Invalid bot token |
| 403  | Bot blocked, removed from the chat, or not a member |
| 429  | Rate limited — wait `retry_after` seconds |
| 5xx  | Telegram error — retry after a moment |

Do not re-run a send to "check" delivery — that duplicates the message.
