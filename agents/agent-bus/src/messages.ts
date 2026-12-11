import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Message, MessageType } from './types.ts';

export const MESSAGE_TYPES: readonly MessageType[] = [
  'CLAIM',
  'RELEASE',
  'DECISION',
  'FINDING',
  'OVERLAP',
  'NEEDS_HUMAN',
  'DONE',
  'NOTE',
];

export const MAX_BODY_LENGTH = 1000;

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type MessageRow = {
  id: number;
  ts: number;
  sender: string;
  repo: string | null;
  thread: string;
  recipient: string | null;
  type: MessageType;
  body: string;
  paths: string;
  links: string;
};

type PostInput = {
  from: string;
  repo: string | null;
  thread: string;
  to?: string | null;
  type: MessageType;
  body: string;
  paths?: string[];
  links?: string[];
  now?: number;
};

type ReadOptions = {
  repo?: string;
  thread?: string;
  type?: MessageType;
  afterId?: number;
  since?: number;
  limit?: number;
};

function toMessage(row: unknown): Message {
  const { sender, recipient, paths, links, ...rest } = row as MessageRow;
  return { ...rest, from: sender, to: recipient, paths: JSON.parse(paths), links: JSON.parse(links) };
}

export function isMessageType(value: string): value is MessageType {
  return (MESSAGE_TYPES as readonly string[]).includes(value);
}

export function postMessage(db: DatabaseSync, input: PostInput): Message {
  const body = input.body.trim();
  if (!body) throw new Error('Message body is empty');
  if (body.length > MAX_BODY_LENGTH) {
    throw new Error(
      `Message body is ${body.length} characters; the limit is ${MAX_BODY_LENGTH}. Link to the detail instead of pasting it.`,
    );
  }
  const row = db
    .prepare(
      `INSERT INTO messages (ts, sender, repo, thread, recipient, type, body, paths, links)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(
      input.now ?? Date.now(),
      input.from,
      input.repo,
      input.thread,
      input.to ?? null,
      input.type,
      body,
      JSON.stringify(input.paths ?? []),
      JSON.stringify(input.links ?? []),
    );
  return toMessage(row);
}

/** Returns the latest `limit` matching messages, oldest first. Messages without a repo match every repo. */
export function readMessages(db: DatabaseSync, options: ReadOptions = {}): Message[] {
  const where: string[] = [];
  const params: SQLInputValue[] = [];
  if (options.repo !== undefined) {
    where.push('(repo = ? OR repo IS NULL)');
    params.push(options.repo);
  }
  if (options.thread !== undefined) {
    where.push('thread = ?');
    params.push(options.thread);
  }
  if (options.type !== undefined) {
    where.push('type = ?');
    params.push(options.type);
  }
  if (options.afterId !== undefined) {
    where.push('id > ?');
    params.push(options.afterId);
  }
  if (options.since !== undefined) {
    where.push('ts >= ?');
    params.push(options.since);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM (SELECT * FROM messages ${clause} ORDER BY id DESC LIMIT ?) ORDER BY id ASC`)
    .all(...params, options.limit ?? 50)
    .map(toMessage);
}

export function latestRepoForThread(db: DatabaseSync, thread: string): string | null {
  const row = db
    .prepare('SELECT repo FROM messages WHERE thread = ? AND repo IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get(thread);
  return typeof row?.repo === 'string' ? row.repo : null;
}

export function pruneMessages(db: DatabaseSync, now: number = Date.now()): number {
  return Number(db.prepare('DELETE FROM messages WHERE ts < ?').run(now - RETENTION_MS).changes);
}
