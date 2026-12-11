import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'agent-bus-')));
}

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'ignore' },
  );
}

/** A repo on `main` with worktrees checked out on the given branches, under one temp directory. */
export function repoWithWorktrees(branches: string[]): { root: string; repo: string; worktrees: string[] } {
  const root = tempDir();
  const repo = join(root, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '--initial-branch=main');
  git(repo, 'commit', '--allow-empty', '-m', 'init');
  const worktrees = branches.map((branch) => {
    const path = join(root, branch.replaceAll('/', '-'));
    git(repo, 'worktree', 'add', '-b', branch, path);
    return path;
  });
  return { root, repo, worktrees };
}
