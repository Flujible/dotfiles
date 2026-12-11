import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeClaims,
  claim,
  heartbeat,
  holdersOf,
  LEASE_MS,
  pruneClaims,
  recordTouch,
  release,
} from '../src/claims.ts';
import { openDb } from '../src/db.ts';
import { readMessages } from '../src/messages.ts';

const repo = '/repo';

describe('claim', () => {
  it('grants a path claim and announces it', () => {
    const db = openDb(':memory:');
    const result = claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['./src/components/'], now: 1 });
    assert.ok(result.ok);
    assert.deepEqual(
      result.claims.map((c) => c.pattern),
      ['src/components'],
    );
    const [message] = readMessages(db);
    assert.equal(message?.type, 'CLAIM');
    assert.deepEqual(message?.paths, ['src/components']);
  });

  it('refuses an overlapping path held by another agent', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/components/**'] });
    const result = claim(db, { repo, agent: 'ACD-2', kind: 'path', patterns: ['src/components/Table'] });
    assert.ok(!result.ok);
    assert.deepEqual(
      result.conflicts.map((c) => c.agent),
      ['ACD-1'],
    );
    assert.equal(activeClaims(db, { agent: 'ACD-2' }).length, 0);
  });

  it('allows the same path in a different repo', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src'] });
    assert.ok(claim(db, { repo: '/other', agent: 'ACD-2', kind: 'path', patterns: ['src'] }).ok);
  });

  it('is idempotent for the same agent and only announces new patterns', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a'], now: 1 });
    const result = claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a', 'src/b'], now: 2 });
    assert.ok(result.ok);
    assert.equal(activeClaims(db, { now: 2 }).length, 2);
    assert.deepEqual(
      readMessages(db).map((m) => m.body),
      ['Claimed src/a', 'Claimed src/b'],
    );
  });

  it('ignores claims whose lease has lapsed', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src'], now: 0 });
    assert.ok(claim(db, { repo, agent: 'ACD-2', kind: 'path', patterns: ['src'], now: LEASE_MS + 1 }).ok);
  });

  it('warns about files other agents have touched inside the claim', () => {
    const db = openDb(':memory:');
    recordTouch(db, { repo, agent: 'ACD-1', path: 'src/components/Table/index.tsx' });
    const result = claim(db, { repo, agent: 'ACD-2', kind: 'path', patterns: ['src/components'] });
    assert.ok(result.ok);
    assert.deepEqual(
      result.touchedByOthers.map((c) => c.pattern),
      ['src/components/Table/index.tsx'],
    );
  });

  it('records a ticket claim', () => {
    const db = openDb(':memory:');
    const result = claim(db, { repo, agent: 'ACD-1', kind: 'ticket', patterns: ['ACD-1'] });
    assert.ok(result.ok);
    assert.equal(result.claims[0]?.kind, 'ticket');
    assert.equal(readMessages(db)[0]?.body, 'Started work on ACD-1');
  });
});

describe('release', () => {
  it('releases named patterns and announces them', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a', 'src/b'] });
    const released = release(db, { repo, agent: 'ACD-1', patterns: ['src/a'] });
    assert.deepEqual(
      released.map((c) => c.pattern),
      ['src/a'],
    );
    assert.deepEqual(
      activeClaims(db).map((c) => c.pattern),
      ['src/b'],
    );
    assert.equal(readMessages(db).at(-1)?.body, 'Released src/a');
  });

  it('releases everything, including touches, when no patterns are given', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a'] });
    recordTouch(db, { repo, agent: 'ACD-1', path: 'src/z.ts' });
    assert.equal(release(db, { repo, agent: 'ACD-1' }).length, 2);
    assert.equal(activeClaims(db).length, 0);
  });

  it('does nothing when nothing is held', () => {
    const db = openDb(':memory:');
    assert.deepEqual(release(db, { repo, agent: 'ACD-1' }), []);
    assert.equal(readMessages(db).length, 0);
  });
});

describe('heartbeat', () => {
  it('extends active claims but not lapsed ones', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a'], now: 0 });
    assert.equal(heartbeat(db, 'ACD-1', { now: LEASE_MS - 1 }), 1);
    assert.equal(activeClaims(db, { now: 2 * LEASE_MS - 2 }).length, 1);
    assert.equal(heartbeat(db, 'ACD-1', { now: 3 * LEASE_MS }), 0);
    assert.equal(activeClaims(db, { now: 3 * LEASE_MS }).length, 0);
  });
});

describe('holdersOf', () => {
  it('returns other agents whose claims or touches cover the file', () => {
    const db = openDb(':memory:');
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/components/**'] });
    recordTouch(db, { repo, agent: 'ACD-2', path: 'src/components/Table.tsx' });
    claim(db, { repo, agent: 'ACD-3', kind: 'ticket', patterns: ['ACD-3'] });
    assert.deepEqual(
      holdersOf(db, { repo, path: 'src/components/Table.tsx', excludeAgent: 'ACD-2' }).map((c) => c.agent),
      ['ACD-1'],
    );
    assert.deepEqual(holdersOf(db, { repo, path: 'README.md' }), []);
  });
});

describe('recordTouch', () => {
  it('keeps one touch per file and agent', () => {
    const db = openDb(':memory:');
    recordTouch(db, { repo, agent: 'ACD-1', path: 'src/a.ts', now: 1 });
    recordTouch(db, { repo, agent: 'ACD-1', path: 'src/a.ts', now: 2 });
    const touches = activeClaims(db, { now: 2 });
    assert.equal(touches.length, 1);
    assert.equal(touches[0]?.heartbeatAt, 2);
  });
});

describe('pruneClaims', () => {
  it('marks lapsed claims released and deletes old released claims', () => {
    const db = openDb(':memory:');
    const day = 24 * 60 * 60 * 1000;
    claim(db, { repo, agent: 'ACD-1', kind: 'path', patterns: ['src/a'], now: 0 });
    assert.deepEqual(pruneClaims(db, { now: LEASE_MS + 1 }), { lapsed: 1, deleted: 0 });
    assert.deepEqual(pruneClaims(db, { now: 31 * day + LEASE_MS }), { lapsed: 0, deleted: 1 });
  });
});
