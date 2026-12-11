import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { postMessage } from './messages.ts';
import { matchesPattern, normalisePattern, patternsOverlap } from './patterns.ts';
import type { Claim, ClaimKind, ClaimResult } from './types.ts';

export const LEASE_MS = 4 * 60 * 60 * 1000;

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type ClaimRow = {
  id: number;
  repo: string;
  agent: string;
  kind: ClaimKind;
  pattern: string;
  created_at: number;
  heartbeat_at: number;
  released_at: number | null;
};

type Clock = { now?: number; leaseMs?: number };

type ClaimInput = Clock & {
  repo: string;
  agent: string;
  kind: 'ticket' | 'path';
  patterns: string[];
};

type ReleaseInput = { repo: string; agent: string; patterns?: string[]; now?: number };

type TouchInput = Clock & { repo: string; agent: string; path: string };

type HoldersInput = Clock & { repo: string; path: string; excludeAgent?: string };

function toClaim(row: unknown): Claim {
  const { created_at, heartbeat_at, released_at, ...rest } = row as ClaimRow;
  return { ...rest, createdAt: created_at, heartbeatAt: heartbeat_at, releasedAt: released_at };
}

/** Claims not released and heartbeated within the lease. */
export function activeClaims(db: DatabaseSync, options: Clock & { repo?: string; agent?: string } = {}): Claim[] {
  const now = options.now ?? Date.now();
  const where = ['released_at IS NULL', 'heartbeat_at > ?'];
  const params: SQLInputValue[] = [now - (options.leaseMs ?? LEASE_MS)];
  if (options.repo !== undefined) {
    where.push('repo = ?');
    params.push(options.repo);
  }
  if (options.agent !== undefined) {
    where.push('agent = ?');
    params.push(options.agent);
  }
  return db
    .prepare(`SELECT * FROM claims WHERE ${where.join(' AND ')} ORDER BY id`)
    .all(...params)
    .map(toClaim);
}

function insertClaim(db: DatabaseSync, repo: string, agent: string, kind: ClaimKind, pattern: string, now: number): Claim {
  const row = db
    .prepare(
      `INSERT INTO claims (repo, agent, kind, pattern, created_at, heartbeat_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(repo, agent, kind, pattern, now, now);
  return toClaim(row);
}

function touchHeartbeat(db: DatabaseSync, id: number, now: number): void {
  db.prepare('UPDATE claims SET heartbeat_at = ? WHERE id = ?').run(now, id);
}

export function claim(db: DatabaseSync, input: ClaimInput): ClaimResult {
  const now = input.now ?? Date.now();
  const patterns = input.kind === 'path' ? input.patterns.map(normalisePattern) : input.patterns;
  if (!patterns.length) throw new Error('Nothing to claim');
  const overlaps = (pattern: string, held: Claim): boolean =>
    input.kind === 'path' ? patternsOverlap(pattern, held.pattern) : pattern === held.pattern;

  return inTransaction(db, () => {
    const active = activeClaims(db, { repo: input.repo, now, leaseMs: input.leaseMs });
    const others = active.filter((held) => held.agent !== input.agent);
    const conflicts = others.filter(
      (held) => held.kind === input.kind && patterns.some((pattern) => overlaps(pattern, held)),
    );
    if (conflicts.length) return { ok: false, conflicts };

    const own = active.filter((held) => held.agent === input.agent && held.kind === input.kind);
    const claims: Claim[] = [];
    const added: string[] = [];
    for (const pattern of patterns) {
      const existing = own.find((held) => held.pattern === pattern);
      if (existing) {
        touchHeartbeat(db, existing.id, now);
        claims.push({ ...existing, heartbeatAt: now });
      } else {
        claims.push(insertClaim(db, input.repo, input.agent, input.kind, pattern, now));
        added.push(pattern);
      }
    }
    if (added.length) {
      postMessage(db, {
        from: input.agent,
        repo: input.repo,
        thread: input.agent,
        type: 'CLAIM',
        body: input.kind === 'ticket' ? `Started work on ${added.join(', ')}` : `Claimed ${added.join(', ')}`,
        paths: input.kind === 'path' ? added : [],
        now,
      });
    }

    const touchedByOthers =
      input.kind === 'path'
        ? others.filter((held) => held.kind === 'touch' && patterns.some((p) => matchesPattern(held.pattern, p)))
        : [];
    return { ok: true, claims, touchedByOthers };
  });
}

/** Releases the agent's matching claims in the repo, or all of them, including touches, when no patterns are given. */
export function release(db: DatabaseSync, input: ReleaseInput): Claim[] {
  const now = input.now ?? Date.now();
  const patterns = input.patterns?.map(normalisePattern);
  return inTransaction(db, () => {
    const open = db
      .prepare('SELECT * FROM claims WHERE repo = ? AND agent = ? AND released_at IS NULL ORDER BY id')
      .all(input.repo, input.agent)
      .map(toClaim)
      .filter((held) => !patterns || (held.kind !== 'touch' && patterns.includes(held.pattern)));
    const releaseStatement = db.prepare('UPDATE claims SET released_at = ? WHERE id = ?');
    for (const held of open) releaseStatement.run(now, held.id);

    const announced = open.filter((held) => held.kind !== 'touch');
    if (announced.length) {
      postMessage(db, {
        from: input.agent,
        repo: input.repo,
        thread: input.agent,
        type: 'RELEASE',
        body: `Released ${announced.map((held) => held.pattern).join(', ')}`,
        paths: announced.filter((held) => held.kind === 'path').map((held) => held.pattern),
        now,
      });
    }
    return open.map((held) => ({ ...held, releasedAt: now }));
  });
}

/** Extends the agent's active claims. Lapsed claims stay lapsed so a returning agent can't silently reclaim. */
export function heartbeat(db: DatabaseSync, agent: string, clock: Clock = {}): number {
  const now = clock.now ?? Date.now();
  return Number(
    db
      .prepare(
        'UPDATE claims SET heartbeat_at = ? WHERE agent = ? AND released_at IS NULL AND heartbeat_at > ?',
      )
      .run(now, agent, now - (clock.leaseMs ?? LEASE_MS)).changes,
  );
}

export function recordTouch(db: DatabaseSync, input: TouchInput): Claim {
  const now = input.now ?? Date.now();
  const path = normalisePattern(input.path);
  return inTransaction(db, () => {
    const existing = activeClaims(db, { repo: input.repo, agent: input.agent, now, leaseMs: input.leaseMs }).find(
      (held) => held.kind === 'touch' && held.pattern === path,
    );
    if (!existing) return insertClaim(db, input.repo, input.agent, 'touch', path, now);
    touchHeartbeat(db, existing.id, now);
    return { ...existing, heartbeatAt: now };
  });
}

/** Active path claims and touches by other agents that cover a repo-relative file path. */
export function holdersOf(db: DatabaseSync, input: HoldersInput): Claim[] {
  const path = normalisePattern(input.path);
  return activeClaims(db, { repo: input.repo, now: input.now, leaseMs: input.leaseMs }).filter(
    (held) =>
      held.kind !== 'ticket' && held.agent !== input.excludeAgent && matchesPattern(path, held.pattern),
  );
}

/** Marks lapsed claims released and deletes claims released more than 30 days ago. */
export function pruneClaims(db: DatabaseSync, clock: Clock = {}): { lapsed: number; deleted: number } {
  const now = clock.now ?? Date.now();
  const leaseMs = clock.leaseMs ?? LEASE_MS;
  return inTransaction(db, () => ({
    lapsed: Number(
      db
        .prepare('UPDATE claims SET released_at = heartbeat_at + ? WHERE released_at IS NULL AND heartbeat_at <= ?')
        .run(leaseMs, now - leaseMs).changes,
    ),
    deleted: Number(db.prepare('DELETE FROM claims WHERE released_at < ?').run(now - RETENTION_MS).changes),
  }));
}
