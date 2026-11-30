#!/usr/bin/env node
// Telegram sender. Reads the bot token from the skill config and never prints it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXIT_API = 1;
const EXIT_PREREQ = 2;
const MAX_TEXT = 4096;
const MAX_CAPTION = 1024;
const MAX_DOCUMENT = 50 * 1024 * 1024;
const MAX_PHOTO = 10 * 1024 * 1024;
const TIMEOUT_MS = 30000;

const isBun = Boolean(process.versions?.bun);
const nodeMajor = Number((process.versions?.node ?? '0').split('.')[0]);
const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let token = '';
let chats = {};
let chatName = 'default';
let chatId = null;
let configFile = null;
let configData = null;

const args = process.argv.slice(2);
const opts = {};
const commands = new Set(['text', 'photo', 'file', 'check', 'updates', 'set-chat', 'help']);
const booleanFlags = new Set(['silent', 'dry-run', 'plain', 'list-chats', 'help']);
const valueFlags = new Set(['chat', 'text', 'file', 'caption', 'thread', 'name', 'id']);
let command = null;

function fail(code, message) {
  process.stderr.write(`error: ${redact(message)}\n`);
  process.exit(code);
}

function warn(message) {
  process.stderr.write(`warning: ${redact(message)}\n`);
}

function redact(value) {
  const text = String(value ?? '');
  return token ? text.split(token).join('<redacted>') : text;
}

function parseArgs() {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      if (command !== null) fail(EXIT_PREREQ, `unexpected argument: ${arg}`);
      command = arg;
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (booleanFlags.has(name)) {
      opts[name] = true;
      continue;
    }
    if (!valueFlags.has(name)) fail(EXIT_PREREQ, `unknown option --${name}. Run with --help.`);
    if (eq !== -1) {
      opts[name] = arg.slice(eq + 1);
      continue;
    }
    const value = args[i + 1];
    if (value === undefined) fail(EXIT_PREREQ, `--${name} needs a value.`);
    opts[name] = value;
    i += 1;
  }
  if (command !== null && !commands.has(command)) {
    fail(EXIT_PREREQ, `unknown command "${command}". Run with --help.`);
  }
}

function printHelp() {
  process.stdout.write(`Usage: node send.mjs <command> [options]

Commands:
  text       Send a text message
  photo      Send a photo (max 10 MB)
  file       Send a document (max 50 MB)
  check      Verify runtime, config, bot, and chat access
  updates    List chats that recently messaged the bot
  set-chat   Add or update a chat id without reading the config
  help       Show this help

Options:
  --chat NAME       Chat name from the config (default: default)
  --text STRING     Message text, HTML by default
  --file PATH       File to upload
  --caption STRING  Caption for photo or file (max 1024)
  --thread ID       Forum topic thread id
  --silent          Send without a push notification
  --plain           Disable the HTML parse mode
  --dry-run         Print the request without sending it
  --list-chats      With check, list configured chat names
  --name NAME       With set-chat, the chat name
  --id ID           With set-chat, the numeric chat id

Prerequisites:
  Node.js >= 20 or Bun >= 1.0.
  Config at ~/.config/opencode/skills-config/telegram-send/config.json
  (or $TELEGRAM_CONFIG). Copy assets/config.json.example and fill it in.

Exit codes: 0 success, 1 API or network error, 2 prerequisite or config error.
`);
}

function checkRuntime() {
  if (!isBun && nodeMajor < 20) {
    fail(
      EXIT_PREREQ,
      `Node 20+ required (found ${process.versions?.node ?? 'unknown'}). Install Node 20+, or run with Bun 1.0+.`,
    );
  }
  if (
    typeof fetch !== 'function' ||
    typeof FormData !== 'function' ||
    typeof Blob !== 'function' ||
    typeof AbortSignal === 'undefined' ||
    typeof AbortSignal.timeout !== 'function'
  ) {
    fail(EXIT_PREREQ, 'This runtime lacks fetch, FormData, Blob, or AbortSignal.timeout. Use Node 20+ or Bun 1.0+.');
  }
}

function configPath() {
  if (process.env.TELEGRAM_CONFIG) return process.env.TELEGRAM_CONFIG;
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const configDir = path.join(base, 'opencode', 'skills-config', 'telegram-send');
  if (fs.existsSync(configDir)) return path.join(configDir, 'config.json');
  return path.join(skillDir, 'config.json');
}

function loadConfig({ requireChat }) {
  configFile = configPath();
  const file = configFile;
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    fail(EXIT_PREREQ, `config not found at ${file}. Copy assets/config.json.example there and fill it in.`);
  }

  if (process.platform !== 'win32') {
    try {
      const mode = fs.statSync(file).mode;
      if (mode & 0o077) warn(`${file} is readable by group or others. Run: chmod 600 ${file}`);
    } catch {
      // Ignore stat errors; the read above already succeeded.
    }
  }

  let config;
  try {
    config = JSON.parse(raw);
  } catch (error) {
    fail(EXIT_PREREQ, `${file} is not valid JSON: ${error.message}`);
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    fail(EXIT_PREREQ, `${file} must contain a JSON object.`);
  }
  configData = config;

  token = typeof config.bot_token === 'string' ? config.bot_token.trim() : '';
  if (!token) {
    fail(EXIT_PREREQ, `bot_token is missing in ${file}. Create a bot with @BotFather (/newbot).`);
  }
  if (/example|replace/i.test(token) || !/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    fail(EXIT_PREREQ, `bot_token in ${file} does not look valid. Paste the token from @BotFather.`);
  }

  chats = config.chats && typeof config.chats === 'object' && !Array.isArray(config.chats) ? config.chats : {};
  if (requireChat) {
    chatName = opts.chat ?? 'default';
    const value = chats[chatName];
    if (value === undefined || value === null || value === '') {
      const available = Object.keys(chats).join(', ') || 'none';
      fail(EXIT_PREREQ, `chat "${chatName}" is not in ${file}. Available: ${available}. Add it to "chats".`);
    }
    chatId = String(value);
  }
}

function threadId() {
  if (opts.thread === undefined) return undefined;
  if (!/^\d+$/.test(String(opts.thread))) fail(EXIT_PREREQ, '--thread must be a numeric id.');
  return Number(opts.thread);
}

function humanSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function api(method, { payload, form } = {}) {
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const init = { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (form) {
    init.body = form;
  } else {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(payload ?? {});
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    const reason = error?.cause?.code ?? error?.message ?? error;
    fail(EXIT_API, `network error: ${reason}`);
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!data || data.ok !== true) {
    const code = data?.error_code ?? response.status;
    const description = data?.description ?? response.statusText ?? 'request failed';
    const retry = data?.parameters?.retry_after;
    fail(EXIT_API, `${code}: ${description}${retry ? ` (retry after ${retry}s)` : ''}`);
  }
  return data.result;
}

function dryRun(method, payload) {
  process.stdout.write(`dry-run: POST https://api.telegram.org/bot<redacted>/${method}\n`);
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exit(0);
}

async function sendText() {
  if (!opts.text) fail(EXIT_PREREQ, '--text is required.');
  if (opts.text.length > MAX_TEXT) {
    fail(EXIT_PREREQ, `text is ${opts.text.length} characters; max ${MAX_TEXT}. Split it into chunks.`);
  }
  const payload = { chat_id: chatId, text: opts.text };
  if (!opts.plain) payload.parse_mode = 'HTML';
  if (opts.thread !== undefined) payload.message_thread_id = threadId();
  if (opts.silent) payload.disable_notification = true;
  if (opts['dry-run']) dryRun('sendMessage', payload);
  const result = await api('sendMessage', { payload });
  process.stdout.write(`ok message_id=${result.message_id}\n`);
}

async function sendMedia(kind) {
  if (!opts.file) fail(EXIT_PREREQ, '--file is required.');
  let stat;
  try {
    stat = fs.statSync(opts.file);
  } catch {
    fail(EXIT_PREREQ, `file not found: ${opts.file}`);
  }
  if (!stat.isFile()) fail(EXIT_PREREQ, `not a file: ${opts.file}`);

  const isPhoto = kind === 'photo';
  const limit = isPhoto ? MAX_PHOTO : MAX_DOCUMENT;
  if (stat.size > limit) {
    fail(EXIT_PREREQ, `file is ${humanSize(stat.size)}; max ${humanSize(limit)} for ${kind}.`);
  }
  if (opts.caption && opts.caption.length > MAX_CAPTION) {
    fail(EXIT_PREREQ, `caption is ${opts.caption.length} characters; max ${MAX_CAPTION}.`);
  }

  const method = isPhoto ? 'sendPhoto' : 'sendDocument';
  const field = isPhoto ? 'photo' : 'document';
  const summary = { chat_id: chatId, [field]: `@${opts.file}` };
  if (opts.caption) summary.caption = opts.caption;
  if (!opts.plain) summary.parse_mode = 'HTML';
  if (opts.thread !== undefined) summary.message_thread_id = threadId();
  if (opts.silent) summary.disable_notification = true;
  if (opts['dry-run']) dryRun(method, summary);

  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append(field, new Blob([fs.readFileSync(opts.file)]), path.basename(opts.file));
  if (opts.caption) form.append('caption', opts.caption);
  if (!opts.plain) form.append('parse_mode', 'HTML');
  if (opts.thread !== undefined) form.append('message_thread_id', String(threadId()));
  if (opts.silent) form.append('disable_notification', 'true');

  const result = await api(method, { form });
  process.stdout.write(`ok message_id=${result.message_id}\n`);
}

async function check() {
  process.stdout.write(`runtime: ${isBun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`}\n`);
  process.stdout.write(`config: ok (${configPath()})\n`);

  const me = await api('getMe');
  process.stdout.write(`bot: @${me.username ?? me.first_name ?? me.id}\n`);

  if (opts['list-chats']) {
    process.stdout.write(`chats: ${Object.keys(chats).join(', ') || 'none'}\n`);
  }

  const target = opts.chat;
  if (target) {
    const id = chats[target];
    if (id === undefined || id === null || id === '') {
      const available = Object.keys(chats).join(', ') || 'none';
      fail(EXIT_PREREQ, `chat "${target}" is not in the config. Available: ${available}.`);
    }
    const info = await api('getChat', { payload: { chat_id: String(id) } });
    const label = info.title ?? info.username ?? info.first_name ?? String(info.id);
    process.stdout.write(`chat ${target}: ${info.type} "${label}"\n`);
  }
}

function setChat() {
  const name = opts.name ?? opts.chat;
  const id = opts.id;
  if (!name) fail(EXIT_PREREQ, '--name is required.');
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    fail(EXIT_PREREQ, '--name may contain letters, digits, underscore, and hyphen only.');
  }
  if (!id || !/^-?\d+$/.test(String(id))) {
    fail(EXIT_PREREQ, '--id must be a numeric chat id. Groups and channels are negative.');
  }

  const next = { ...configData, chats: { ...chats, [name]: String(id) } };
  fs.writeFileSync(configFile, `${JSON.stringify(next, null, 2)}\n`);
  process.stdout.write(`ok chat "${name}" saved\n`);
}

async function updates() {
  const result = await api('getUpdates');
  const seen = new Map();
  for (const update of result ?? []) {
    const message = update.message ?? update.channel_post ?? update.edited_message;
    const chat = message?.chat;
    if (!chat) continue;
    seen.set(String(chat.id), chat);
  }
  if (seen.size === 0) {
    process.stdout.write('no updates found. Send a message to the bot, then run this again.\n');
    return;
  }
  for (const chat of seen.values()) {
    const label = chat.title ?? chat.username ?? chat.first_name ?? '';
    process.stdout.write(`chat ${chat.id} ${chat.type} "${label}"\n`);
  }
}

parseArgs();
checkRuntime();
if (opts.help || command === null || command === 'help') {
  printHelp();
  process.exit(0);
}

if (command === 'updates') {
  loadConfig({ requireChat: false });
  await updates();
} else if (command === 'set-chat') {
  loadConfig({ requireChat: false });
  setChat();
} else if (command === 'check') {
  loadConfig({ requireChat: false });
  await check();
} else if (command === 'text') {
  loadConfig({ requireChat: true });
  await sendText();
} else if (command === 'photo' || command === 'file') {
  loadConfig({ requireChat: true });
  await sendMedia(command);
}
