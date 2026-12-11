import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { Identity } from './types.ts';

const TICKET_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/;

export function ticketKeyFromBranch(branch: string): string | null {
  return branch.match(TICKET_KEY)?.[0] ?? null;
}

function gitLines(cwd: string, args: string[]): string[] | null {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim()
      .split('\n');
  } catch {
    return null;
  }
}

/** The repo is the main checkout, shared by all its worktrees; the agent is the ticket key in the branch name. */
export function resolveIdentity(cwd: string): Identity | null {
  const lines = gitLines(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--show-toplevel',
    '--git-common-dir',
    '--abbrev-ref',
    'HEAD',
  ]);
  const [worktreeRoot, commonDir, branch] = lines ?? [];
  if (!worktreeRoot || !commonDir) return null;
  const repo = basename(commonDir) === '.git' ? dirname(commonDir) : commonDir;
  return {
    repo: realpathSync(repo),
    worktreeRoot: realpathSync(worktreeRoot),
    agent: ticketKeyFromBranch(branch ?? ''),
  };
}
