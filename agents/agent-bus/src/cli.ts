#!/usr/bin/env node
import { basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseArgs, styleText } from 'node:util';
import { activeClaims, claim, pruneClaims, release } from './claims.ts';
import { HUMAN, openDb } from './db.ts';
import { resolveIdentity } from './identity.ts';
import {
  isMessageType,
  latestRepoForThread,
  MESSAGE_TYPES,
  postMessage,
  pruneMessages,
  readMessages,
} from './messages.ts';
import { normalisePattern } from './patterns.ts';
import type { Claim, Message, MessageType } from './types.ts';

const USAGE = `Usage: agent-bus <command> [options]

Commands:
  post --type <TYPE> [--thread <KEY>] [--to <KEY>] [--path <glob>]... [--link <url>]... <body>
  read [--thread <KEY>] [--since <id|30m|2h|1d>] [--type <TYPE>] [--limit <n>] [--all] [--json]
  claim --path <glob>... | --ticket
  release [--path <glob>]...
  claims [--all] [--json]
  watch [--all]
  reply <KEY> <body>
  prune

Message types: ${MESSAGE_TYPES.join(', ')}
Paths are relative to the repo root. Run claim, release and agent posts from a ticket worktree
(branch named after the ticket, e.g. ACD-1234). Without --all, read, claims and watch show the
current repo, or every repo when run outside one.
Database: $AGENT_BUS_DB, or ~/.agent-bus/bus.db`;

const WATCH_INTERVAL_MS = 2000;

const TYPE_STYLES = new Map<MessageType, Parameters<typeof styleText>[0]>([
  ['CLAIM', 'gray'],
  ['RELEASE', 'gray'],
  ['DECISION', 'cyan'],
  ['FINDING', 'magenta'],
  ['OVERLAP', 'yellow'],
  ['NEEDS_HUMAN', ['red', 'bold']],
  ['DONE', 'green'],
  ['NOTE', 'blue'],
]);

class UsageError extends Error {}

type Handler = (args: string[]) => number | Promise<number>;

let database: DatabaseSync | undefined;

function db(): DatabaseSync {
  database ??= openDb();
  return database;
}

function currentRepo(all: boolean | undefined): string | undefined {
  return all ? undefined : resolveIdentity(process.cwd())?.repo;
}

function requireAgent(): { repo: string; agent: string } {
  const identity = resolveIdentity(process.cwd());
  if (!identity?.agent) {
    throw new UsageError('Run this from a ticket worktree (a branch named after the ticket, e.g. ACD-1234)');
  }
  return { repo: identity.repo, agent: identity.agent };
}

function requireType(value: string | undefined): MessageType {
  if (!value) throw new UsageError('--type is required');
  const type = value.toUpperCase();
  if (!isMessageType(type)) throw new UsageError(`Unknown type ${value}. Use one of: ${MESSAGE_TYPES.join(', ')}`);
  return type;
}

function parseSince(value: string, now: number): { afterId?: number; since?: number } {
  if (/^\d+$/.test(value)) return { afterId: Number(value) };
  const match = value.match(/^(\d+)([mhd])$/);
  if (!match) throw new UsageError(`--since takes a message id or a duration such as 30m, 2h or 1d, not ${value}`);
  const unitMs = { m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 'm' | 'h' | 'd'];
  return { since: now - Number(match[1]) * unitMs };
}

function parseLimit(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError(`--limit must be a positive whole number, not ${value}`);
  return limit;
}

function formatTime(ts: number): string {
  const date = new Date(ts);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(
    'en-GB',
    today ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' },
  );
}

function formatAgo(ts: number, now: number): string {
  const minutes = Math.floor((now - ts) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function formatMessage(message: Message, showRepo: boolean): string {
  const route = message.to && message.to !== message.thread ? `${message.from} → ${message.to}` : message.from;
  const header = [
    styleText('dim', `#${message.id} ${formatTime(message.ts)}`),
    showRepo && message.repo ? styleText('dim', basename(message.repo)) : '',
    styleText('bold', `[${message.thread}]`),
    route,
    styleText(TYPE_STYLES.get(message.type) ?? 'reset', message.type),
  ]
    .filter(Boolean)
    .join(' ');
  const lines = [header, ...message.body.split('\n').map((line) => `  ${line}`)];
  if (message.paths.length) lines.push(styleText('dim', `  paths: ${message.paths.join(', ')}`));
  for (const link of message.links) lines.push(styleText('dim', `  link: ${link}`));
  return lines.join('\n');
}

function formatClaim(held: Claim, now: number, showRepo: boolean): string {
  return [
    showRepo ? styleText('dim', basename(held.repo)) : '',
    styleText('bold', held.agent),
    held.kind.padEnd(6),
    held.pattern,
    styleText('dim', `since ${formatTime(held.createdAt)}, active ${formatAgo(held.heartbeatAt, now)}`),
  ]
    .filter(Boolean)
    .join('  ');
}

const post: Handler = (args) => {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      type: { type: 'string' },
      thread: { type: 'string' },
      to: { type: 'string' },
      from: { type: 'string' },
      path: { type: 'string', multiple: true },
      link: { type: 'string', multiple: true },
    },
  });
  const identity = resolveIdentity(process.cwd());
  const thread = values.thread ?? identity?.agent;
  if (!thread) throw new UsageError('--thread is required outside a ticket worktree');
  const message = postMessage(db(), {
    from: values.from ?? identity?.agent ?? HUMAN,
    repo: identity?.repo ?? null,
    thread,
    to: values.to ?? null,
    type: requireType(values.type),
    body: positionals.join(' '),
    paths: (values.path ?? []).map(normalisePattern),
    links: values.link ?? [],
  });
  console.log(formatMessage(message, false));
  return 0;
};

const read: Handler = (args) => {
  const { values } = parseArgs({
    args,
    options: {
      thread: { type: 'string' },
      since: { type: 'string' },
      type: { type: 'string' },
      limit: { type: 'string' },
      all: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  const repo = currentRepo(values.all);
  const messages = readMessages(db(), {
    repo,
    thread: values.thread,
    type: values.type === undefined ? undefined : requireType(values.type),
    limit: parseLimit(values.limit),
    ...(values.since === undefined ? {} : parseSince(values.since, Date.now())),
  });
  if (values.json) console.log(JSON.stringify(messages, null, 2));
  else for (const message of messages) console.log(formatMessage(message, repo === undefined));
  return 0;
};

const claimCommand: Handler = (args) => {
  const { values } = parseArgs({
    args,
    options: { path: { type: 'string', multiple: true }, ticket: { type: 'boolean' } },
  });
  if (Boolean(values.ticket) === Boolean(values.path?.length)) throw new UsageError('Use either --ticket or --path');
  const { repo, agent } = requireAgent();
  const result = values.ticket
    ? claim(db(), { repo, agent, kind: 'ticket', patterns: [agent] })
    : claim(db(), { repo, agent, kind: 'path', patterns: values.path ?? [] });
  const now = Date.now();
  if (!result.ok) {
    console.error('Not claimed. Already held by another agent:');
    for (const held of result.conflicts) console.error(`  ${formatClaim(held, now, false)}`);
    console.error('Post an OVERLAP message to coordinate, or claim something narrower.');
    return 1;
  }
  for (const held of result.claims) console.log(`Claimed  ${formatClaim(held, now, false)}`);
  if (result.touchedByOthers.length) {
    console.log('Note: other agents have edited files inside this claim:');
    for (const held of result.touchedByOthers) console.log(`  ${formatClaim(held, now, false)}`);
  }
  return 0;
};

const releaseCommand: Handler = (args) => {
  const { values } = parseArgs({ args, options: { path: { type: 'string', multiple: true } } });
  const { repo, agent } = requireAgent();
  const released = release(db(), { repo, agent, patterns: values.path });
  if (!released.length) console.log('Nothing to release');
  for (const held of released) console.log(`Released ${held.kind} ${held.pattern}`);
  return 0;
};

const claimsCommand: Handler = (args) => {
  const { values } = parseArgs({ args, options: { all: { type: 'boolean' }, json: { type: 'boolean' } } });
  const repo = currentRepo(values.all);
  const now = Date.now();
  const held = activeClaims(db(), { repo, now });
  if (values.json) console.log(JSON.stringify(held, null, 2));
  else if (!held.length) console.log('No active claims');
  else for (const item of held) console.log(formatClaim(item, now, repo === undefined));
  return 0;
};

const watch: Handler = (args) => {
  const { values } = parseArgs({ args, options: { all: { type: 'boolean' } } });
  const repo = currentRepo(values.all);
  console.error(styleText('dim', `Watching ${repo ? basename(repo) : 'all repos'}. Ctrl-C to stop.`));
  let lastId: number | undefined;
  const poll = (): void => {
    const messages = readMessages(db(), { repo, afterId: lastId, limit: lastId === undefined ? 20 : 1000 });
    for (const message of messages) console.log(formatMessage(message, repo === undefined));
    lastId = messages.at(-1)?.id ?? lastId ?? 0;
  };
  poll();
  setInterval(poll, WATCH_INTERVAL_MS);
  return new Promise<number>(() => {});
};

const reply: Handler = (args) => {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [thread, ...body] = positionals;
  if (!thread || !body.length) throw new UsageError('Usage: agent-bus reply <KEY> <body>');
  const message = postMessage(db(), {
    from: HUMAN,
    repo: latestRepoForThread(db(), thread),
    thread,
    to: thread,
    type: 'NOTE',
    body: body.join(' '),
  });
  console.log(formatMessage(message, false));
  return 0;
};

const prune: Handler = () => {
  const { lapsed, deleted } = pruneClaims(db());
  const messages = pruneMessages(db());
  console.log(`Lapsed ${lapsed} claims, deleted ${deleted} old claims and ${messages} old messages`);
  return 0;
};

const COMMANDS = new Map<string, Handler>([
  ['post', post],
  ['read', read],
  ['claim', claimCommand],
  ['release', releaseCommand],
  ['claims', claimsCommand],
  ['watch', watch],
  ['reply', reply],
  ['prune', prune],
]);

async function main(argv: string[]): Promise<number> {
  const [command, ...args] = argv;
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(USAGE);
    return 0;
  }
  const handler = command === undefined ? undefined : COMMANDS.get(command);
  if (!handler) {
    console.error(USAGE);
    return 1;
  }
  try {
    return await handler(args);
  } catch (error) {
    console.error(`agent-bus ${command}: ${error instanceof Error ? error.message : String(error)}`);
    const parseError = error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
    if (error instanceof UsageError || parseError) console.error('Run `agent-bus help` for usage.');
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
