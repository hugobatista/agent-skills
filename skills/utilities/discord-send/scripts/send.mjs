#!/usr/bin/env node
// Discord webhook sender. Reads the webhook URL from the skill config and never prints it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXIT_API = 1;
const EXIT_PREREQ = 2;
const MAX_CONTENT = 2000;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_EMBEDS = 10;
const MAX_EMBED_CHARS = 6000;
const TIMEOUT_MS = 30000;

const isBun = Boolean(process.versions?.bun);
const nodeMajor = Number((process.versions?.node ?? '0').split('.')[0]);
const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let webhookUrl = '';
let webhooks = {};
let chatName = 'default';

const args = process.argv.slice(2);
const opts = { files: [] };
const commands = new Set(['text', 'embed', 'file', 'check', 'help']);
const booleanFlags = new Set(['dry-run', 'list-chats', 'help']);
const valueFlags = new Set(['chat', 'text', 'file', 'caption', 'json', 'json-file', 'thread', 'thread-name']);
let command = null;

function fail(code, message) {
  process.stderr.write(`error: ${redact(message)}\n`);
  process.exit(code);
}

function warn(message) {
  process.stderr.write(`warning: ${redact(message)}\n`);
}

function redact(value) {
  let text = String(value ?? '');
  if (webhookUrl) text = text.split(webhookUrl).join('<redacted>');
  const secret = webhookUrl.split('/').pop();
  if (secret) text = text.split(secret).join('<redacted>');
  return text;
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
    let value;
    if (eq !== -1) {
      value = arg.slice(eq + 1);
    } else {
      value = args[i + 1];
      if (value === undefined) fail(EXIT_PREREQ, `--${name} needs a value.`);
      i += 1;
    }
    if (name === 'file') opts.files.push(value);
    else opts[name] = value;
  }
  if (command !== null && !commands.has(command)) {
    fail(EXIT_PREREQ, `unknown command "${command}". Run with --help.`);
  }
}

function printHelp() {
  process.stdout.write(`Usage: node send.mjs <command> [options]

Commands:
  text    Send a text message (max 2000 characters)
  embed   Send an embed from JSON
  file    Send a file attachment
  check   Verify runtime, config, and webhook
  help    Show this help

Options:
  --chat NAME        Webhook name from the config (default: default)
  --text STRING      Message content
  --file PATH        File to upload (repeatable, max 10)
  --caption STRING   Content to send with the files
  --json STRING      Embed object as JSON (embed command)
  --json-file PATH   Read the embed object from a file
  --thread ID        Post into an existing thread
  --thread-name NAME Create a thread from this message
  --dry-run          Print the request without sending it
  --list-chats       With check, list configured webhook names

Prerequisites:
  Node.js >= 20 or Bun >= 1.0.
  Config at ~/.config/opencode/skills-config/discord-send/webhooks.json
  (or $DISCORD_CONFIG). Copy assets/webhooks.json.example and fill it in.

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
  if (process.env.DISCORD_CONFIG) return process.env.DISCORD_CONFIG;
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const configDir = path.join(base, 'opencode', 'skills-config', 'discord-send');
  if (fs.existsSync(configDir)) return path.join(configDir, 'webhooks.json');
  return path.join(skillDir, 'webhooks.json');
}

function validateUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const allowedHost = host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com');
  return url.protocol === 'https:' && allowedHost && url.pathname.startsWith('/api/webhooks/');
}

function loadConfig({ requireWebhook }) {
  const file = configPath();
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    fail(EXIT_PREREQ, `config not found at ${file}. Copy assets/webhooks.json.example there and fill it in.`);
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

  webhooks =
    config && typeof config.webhooks === 'object' && !Array.isArray(config.webhooks) ? config.webhooks : {};
  if (Object.keys(webhooks).length === 0) {
    fail(EXIT_PREREQ, `no webhooks in ${file}. Add one under "webhooks".`);
  }

  if (requireWebhook) {
    chatName = opts.chat ?? 'default';
    const value = webhooks[chatName];
    if (typeof value !== 'string' || !value) {
      const available = Object.keys(webhooks).join(', ') || 'none';
      fail(EXIT_PREREQ, `webhook "${chatName}" is not in ${file}. Available: ${available}.`);
    }
    if (!validateUrl(value)) {
      fail(EXIT_PREREQ, `webhook "${chatName}" is not a valid Discord webhook URL.`);
    }
    webhookUrl = value;
  }
}

function threadId() {
  if (opts.thread === undefined) return undefined;
  if (!/^\d+$/.test(String(opts.thread))) fail(EXIT_PREREQ, '--thread must be a numeric id.');
  return String(opts.thread);
}

function humanSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function dryRun(method, payload, files = []) {
  process.stdout.write(`dry-run: POST https://discord.com/api/webhooks/<redacted> (wait=true)\n`);
  if (opts.thread !== undefined) process.stdout.write(`thread_id: ${threadId()}\n`);
  for (const file of files) process.stdout.write(`file: ${file}\n`);
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exit(0);
}

async function request(url, init) {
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

  if (!response.ok) {
    const code = data?.code ?? response.status;
    const description = data?.message ?? response.statusText ?? 'request failed';
    const retry = data?.retry_after;
    fail(EXIT_API, `${code}: ${description}${retry ? ` (retry after ${retry}s)` : ''}`);
  }
  return data;
}

function targetUrl() {
  const url = new URL(webhookUrl);
  url.searchParams.set('wait', 'true');
  if (opts.thread !== undefined) url.searchParams.set('thread_id', threadId());
  return url;
}

async function send(payload, files = []) {
  const url = targetUrl();
  const init = { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (files.length > 0) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    files.forEach((file, index) => {
      form.append(`files[${index}]`, new Blob([fs.readFileSync(file)]), path.basename(file));
    });
    init.body = form;
  } else {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(payload);
  }
  const data = await request(url, init);
  if (data?.id) process.stdout.write(`ok message_id=${data.id}\n`);
  else process.stdout.write('ok\n');
}

function basePayload() {
  const payload = {};
  if (opts.text) payload.content = opts.text;
  if (opts['thread-name']) payload.thread_name = opts['thread-name'];
  return payload;
}

async function sendText() {
  if (!opts.text) fail(EXIT_PREREQ, '--text is required.');
  if (opts.text.length > MAX_CONTENT) {
    fail(EXIT_PREREQ, `text is ${opts.text.length} characters; max ${MAX_CONTENT}.`);
  }
  const payload = basePayload();
  if (opts['dry-run']) dryRun('POST', payload);
  await send(payload);
}

async function sendEmbed() {
  let raw = opts.json;
  if (opts['json-file']) {
    try {
      raw = fs.readFileSync(opts['json-file'], 'utf8');
    } catch {
      fail(EXIT_PREREQ, `file not found: ${opts['json-file']}`);
    }
  }
  if (!raw) fail(EXIT_PREREQ, '--json or --json-file is required.');

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    fail(EXIT_PREREQ, `invalid embed JSON: ${error.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(EXIT_PREREQ, 'embed JSON must be an object.');
  }

  const payload = 'embeds' in parsed || 'content' in parsed ? { ...parsed } : { embeds: [parsed] };
  if (opts.text) payload.content = opts.text;
  if (opts['thread-name']) payload.thread_name = opts['thread-name'];
  if (typeof payload.content === 'string' && payload.content.length > MAX_CONTENT) {
    fail(EXIT_PREREQ, `content is ${payload.content.length} characters; max ${MAX_CONTENT}.`);
  }

  const embeds = Array.isArray(payload.embeds) ? payload.embeds : [];
  if (embeds.length === 0 && !payload.content) fail(EXIT_PREREQ, 'embed JSON has no embeds or content.');
  if (embeds.length > MAX_EMBEDS) fail(EXIT_PREREQ, `too many embeds (${embeds.length}); max ${MAX_EMBEDS}.`);
  const total = JSON.stringify(embeds).length;
  if (total > MAX_EMBED_CHARS) {
    fail(EXIT_PREREQ, `embeds are ${total} characters; max ${MAX_EMBED_CHARS}.`);
  }

  if (opts['dry-run']) dryRun('POST', payload);
  await send(payload);
}

async function sendFile() {
  const files = opts.files;
  if (files.length === 0) fail(EXIT_PREREQ, '--file is required.');
  if (files.length > 10) fail(EXIT_PREREQ, `too many files (${files.length}); max 10 per message.`);

  let total = 0;
  for (const file of files) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      fail(EXIT_PREREQ, `file not found: ${file}`);
    }
    if (!stat.isFile()) fail(EXIT_PREREQ, `not a file: ${file}`);
    total += stat.size;
  }
  if (total > MAX_FILE) {
    fail(EXIT_PREREQ, `attachments total ${humanSize(total)}; max ${humanSize(MAX_FILE)} on a default server.`);
  }

  const payload = basePayload();
  if (opts.caption) payload.content = opts.caption;
  if (typeof payload.content === 'string' && payload.content.length > MAX_CONTENT) {
    fail(EXIT_PREREQ, `caption is ${payload.content.length} characters; max ${MAX_CONTENT}.`);
  }
  if (opts['dry-run']) dryRun('POST', payload, files);
  await send(payload, files);
}

async function check() {
  process.stdout.write(`runtime: ${isBun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`}\n`);
  process.stdout.write(`config: ok (${configPath()})\n`);

  const name = opts.chat ?? 'default';
  const value = webhooks[name];
  const available = Object.keys(webhooks).join(', ') || 'none';
  if (typeof value !== 'string' || value.length === 0) {
    fail(EXIT_PREREQ, `webhook "${name}" is empty or missing. Available: ${available}.`);
  }
  if (!validateUrl(value)) {
    fail(EXIT_PREREQ, `webhook "${name}" is not a valid Discord webhook URL. Available: ${available}.`);
  }

  const data = await request(value, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) });
  process.stdout.write(`webhook ${name}: "${data?.name ?? 'unnamed'}" channel ${data?.channel_id ?? 'unknown'}\n`);

  if (opts['list-chats']) {
    process.stdout.write(`webhooks: ${Object.keys(webhooks).join(', ') || 'none'}\n`);
  }
}

parseArgs();
checkRuntime();
if (opts.help || command === null || command === 'help') {
  printHelp();
  process.exit(0);
}

if (command === 'check') {
  loadConfig({ requireWebhook: false });
  await check();
} else if (command === 'text') {
  loadConfig({ requireWebhook: true });
  await sendText();
} else if (command === 'embed') {
  loadConfig({ requireWebhook: true });
  await sendEmbed();
} else if (command === 'file') {
  loadConfig({ requireWebhook: true });
  await sendFile();
}
