import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Claim, Message } from '../src/types.ts';
import { repoWithWorktrees } from './helpers.ts';

const cli = join(import.meta.dirname, '..', 'src', 'cli.ts');

describe('agent-bus CLI', () => {
  const { root, repo, worktrees } = repoWithWorktrees(['ACD-1', 'ACD-2']);
  const [first = '', second = ''] = worktrees;
  const env = { ...process.env, AGENT_BUS_DB: join(root, 'bus.db'), NO_COLOR: '1' };

  const bus = (cwd: string, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  it('claims a path and refuses it to a second agent', () => {
    assert.equal(bus(first, 'claim', '--path', 'src/components/**').code, 0);
    const refused = bus(second, 'claim', '--path', 'src/components/Table');
    assert.equal(refused.code, 1);
    assert.match(refused.stderr, /ACD-1/);
  });

  it('lists active claims as JSON', () => {
    const claims = JSON.parse(bus(second, 'claims', '--json').stdout) as Claim[];
    assert.deepEqual(
      claims.map((held) => [held.agent, held.pattern]),
      [['ACD-1', 'src/components/**']],
    );
  });

  it('posts as the worktree agent and reads it back from another worktree', () => {
    const posted = bus(first, 'post', '--type', 'decision', '--path', 'src/api', 'Use', 'the', 'devices', 'API');
    assert.equal(posted.code, 0, posted.stderr);
    const messages = JSON.parse(bus(second, 'read', '--type', 'DECISION', '--json').stdout) as Message[];
    assert.deepEqual(
      messages.map((m) => [m.from, m.repo, m.thread, m.body, m.paths]),
      [['ACD-1', repo, 'ACD-1', 'Use the devices API', ['src/api']]],
    );
  });

  it('delivers a human reply to the agent thread with the thread repo', () => {
    assert.equal(bus(root, 'reply', 'ACD-1', 'Looks', 'good').code, 0);
    const [reply] = JSON.parse(bus(first, 'read', '--thread', 'ACD-1', '--type', 'NOTE', '--json').stdout) as Message[];
    assert.deepEqual([reply?.from, reply?.to, reply?.repo, reply?.body], ['human', 'ACD-1', repo, 'Looks good']);
  });

  it('releases claims so the second agent can take the path', () => {
    assert.equal(bus(first, 'release').code, 0);
    assert.equal(bus(second, 'claim', '--path', 'src/components/Table').code, 0);
  });

  it('rejects agent-only commands outside a ticket worktree', () => {
    const result = bus(repo, 'claim', '--path', 'src');
    assert.equal(result.code, 1);
    assert.match(result.stderr, /ticket worktree/);
  });

  it('rejects unknown message types and options', () => {
    assert.match(bus(first, 'post', '--type', 'NOPE', 'x').stderr, /Unknown type/);
    assert.match(bus(first, 'read', '--bogus').stderr, /agent-bus help/);
  });
});
