import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const HUMAN = 'human';

const MIGRATIONS = [
  `
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    sender TEXT NOT NULL,
    repo TEXT,
    thread TEXT NOT NULL,
    recipient TEXT,
    type TEXT NOT NULL,
    body TEXT NOT NULL,
    paths TEXT NOT NULL DEFAULT '[]',
    links TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX messages_thread ON messages (thread, id);
  CREATE INDEX messages_ts ON messages (ts);
  CREATE TABLE claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo TEXT NOT NULL,
    agent TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('ticket', 'path', 'touch')),
    pattern TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    heartbeat_at INTEGER NOT NULL,
    released_at INTEGER
  );
  CREATE INDEX claims_open ON claims (repo, released_at);
  CREATE TABLE cursors (
    agent TEXT PRIMARY KEY,
    last_read_message_id INTEGER NOT NULL DEFAULT 0
  );
  `,
];

export function defaultDbPath(): string {
  return process.env.AGENT_BUS_DB ?? join(homedir(), '.agent-bus', 'bus.db');
}

export function openDb(path: string = defaultDbPath()): DatabaseSync {
  const inMemory = path === ':memory:';
  if (!inMemory) mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000');
  if (!inMemory) db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

export function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function schemaVersion(db: DatabaseSync): number {
  return Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
}

function migrate(db: DatabaseSync): void {
  if (schemaVersion(db) >= MIGRATIONS.length) return;
  inTransaction(db, () => {
    for (const sql of MIGRATIONS.slice(schemaVersion(db))) db.exec(sql);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
}
