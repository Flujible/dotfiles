import { claim } from '../../src/claims.ts';
import { openDb } from '../../src/db.ts';

const [dbPath, agent, pattern] = process.argv.slice(2);
if (!dbPath || !agent || !pattern) throw new Error('Usage: claim-worker <db> <agent> <pattern>');

const result = claim(openDb(dbPath), { repo: '/repo', agent, kind: 'path', patterns: [pattern] });
console.log(JSON.stringify({ agent, ok: result.ok }));
