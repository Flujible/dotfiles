import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openDb } from '../src/db.ts';
import { latestRepoForThread, MAX_BODY_LENGTH, postMessage, pruneMessages, readMessages } from '../src/messages.ts';

const base = { from: 'ACD-1', repo: '/repo', thread: 'ACD-1' } as const;

describe('postMessage', () => {
  it('stores and returns the message', () => {
    const db = openDb(':memory:');
    const message = postMessage(db, {
      ...base,
      to: 'ACD-2',
      type: 'DECISION',
      body: '  Use the devices API  ',
      paths: ['src/api'],
      links: ['https://example.com/pr/1'],
      now: 1000,
    });
    assert.deepEqual(message, {
      id: 1,
      ts: 1000,
      from: 'ACD-1',
      repo: '/repo',
      thread: 'ACD-1',
      to: 'ACD-2',
      type: 'DECISION',
      body: 'Use the devices API',
      paths: ['src/api'],
      links: ['https://example.com/pr/1'],
    });
    assert.deepEqual(readMessages(db), [message]);
  });

  it('rejects empty and oversized bodies', () => {
    const db = openDb(':memory:');
    assert.throws(() => postMessage(db, { ...base, type: 'NOTE', body: '   ' }), /empty/);
    assert.throws(
      () => postMessage(db, { ...base, type: 'NOTE', body: 'x'.repeat(MAX_BODY_LENGTH + 1) }),
      /limit/,
    );
  });
});

describe('readMessages', () => {
  it('filters by repo, keeping messages without a repo', () => {
    const db = openDb(':memory:');
    postMessage(db, { ...base, type: 'NOTE', body: 'here' });
    postMessage(db, { ...base, repo: '/other', type: 'NOTE', body: 'elsewhere' });
    postMessage(db, { ...base, repo: null, type: 'NOTE', body: 'anywhere' });
    assert.deepEqual(
      readMessages(db, { repo: '/repo' }).map((m) => m.body),
      ['here', 'anywhere'],
    );
  });

  it('filters by thread, type, id and time', () => {
    const db = openDb(':memory:');
    postMessage(db, { ...base, type: 'NOTE', body: 'one', now: 100 });
    postMessage(db, { ...base, thread: 'ACD-2', type: 'FINDING', body: 'two', now: 200 });
    postMessage(db, { ...base, type: 'FINDING', body: 'three', now: 300 });
    assert.deepEqual(readMessages(db, { thread: 'ACD-1' }).map((m) => m.body), ['one', 'three']);
    assert.deepEqual(readMessages(db, { type: 'FINDING' }).map((m) => m.body), ['two', 'three']);
    assert.deepEqual(readMessages(db, { afterId: 2 }).map((m) => m.body), ['three']);
    assert.deepEqual(readMessages(db, { since: 200 }).map((m) => m.body), ['two', 'three']);
  });

  it('returns the latest messages up to the limit, oldest first', () => {
    const db = openDb(':memory:');
    for (const body of ['a', 'b', 'c', 'd']) postMessage(db, { ...base, type: 'NOTE', body });
    assert.deepEqual(readMessages(db, { limit: 2 }).map((m) => m.body), ['c', 'd']);
  });
});

describe('latestRepoForThread', () => {
  it('returns the most recent repo posted to the thread', () => {
    const db = openDb(':memory:');
    assert.equal(latestRepoForThread(db, 'ACD-1'), null);
    postMessage(db, { ...base, type: 'NOTE', body: 'a' });
    postMessage(db, { ...base, repo: null, type: 'NOTE', body: 'b' });
    assert.equal(latestRepoForThread(db, 'ACD-1'), '/repo');
  });
});

describe('pruneMessages', () => {
  it('deletes messages older than 30 days', () => {
    const db = openDb(':memory:');
    const day = 24 * 60 * 60 * 1000;
    postMessage(db, { ...base, type: 'NOTE', body: 'old', now: 0 });
    postMessage(db, { ...base, type: 'NOTE', body: 'new', now: 10 * day });
    assert.equal(pruneMessages(db, 31 * day), 1);
    assert.deepEqual(readMessages(db).map((m) => m.body), ['new']);
  });
});
