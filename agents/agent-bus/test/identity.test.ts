import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { resolveIdentity, ticketKeyFromBranch } from '../src/identity.ts';
import { repoWithWorktrees, tempDir } from './helpers.ts';

describe('ticketKeyFromBranch', () => {
  it('finds the ticket key anywhere in the branch name', () => {
    assert.equal(ticketKeyFromBranch('ACD-24487'), 'ACD-24487');
    assert.equal(ticketKeyFromBranch('ACD-24487-fix-login'), 'ACD-24487');
    assert.equal(ticketKeyFromBranch('feature/ACD-1'), 'ACD-1');
    assert.equal(ticketKeyFromBranch('main'), null);
    assert.equal(ticketKeyFromBranch('acd-1'), null);
  });
});

describe('resolveIdentity', () => {
  const { repo, worktrees } = repoWithWorktrees(['ACD-1', 'feature/ACD-2-thing']);

  it('uses the main checkout as the repo for every worktree', () => {
    assert.deepEqual(resolveIdentity(worktrees[0] ?? ''), { repo, worktreeRoot: worktrees[0], agent: 'ACD-1' });
    assert.deepEqual(resolveIdentity(worktrees[1] ?? ''), { repo, worktreeRoot: worktrees[1], agent: 'ACD-2' });
  });

  it('resolves from a subdirectory', () => {
    const sub = join(worktrees[0] ?? '', 'src', 'deep');
    mkdirSync(sub, { recursive: true });
    assert.equal(resolveIdentity(sub)?.agent, 'ACD-1');
  });

  it('has no agent on a non-ticket branch', () => {
    assert.deepEqual(resolveIdentity(repo), { repo, worktreeRoot: repo, agent: null });
  });

  it('returns null outside a repo', () => {
    assert.equal(resolveIdentity(tempDir()), null);
  });
});
