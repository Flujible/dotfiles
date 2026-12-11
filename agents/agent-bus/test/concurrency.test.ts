import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { it } from 'node:test';
import { promisify } from 'node:util';
import { activeClaims } from '../src/claims.ts';
import { openDb } from '../src/db.ts';
import { tempDir } from './helpers.ts';

const run = promisify(execFile);
const worker = join(import.meta.dirname, 'fixtures', 'claim-worker.ts');

it('grants a contested path to exactly one of several processes', async () => {
  const dbPath = join(tempDir(), 'bus.db');
  const agents = Array.from({ length: 8 }, (_, i) => `ACD-${i + 1}`);
  const results = await Promise.all(
    agents.map(async (agent) => {
      const { stdout } = await run(process.execPath, [worker, dbPath, agent, 'src/components/**']);
      return JSON.parse(stdout) as { agent: string; ok: boolean };
    }),
  );
  const winners = results.filter((result) => result.ok);
  assert.equal(winners.length, 1);
  assert.deepEqual(
    activeClaims(openDb(dbPath)).map((held) => held.agent),
    [winners[0]?.agent],
  );
});
