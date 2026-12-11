---
name: checkout-for-testing
description: Check out a ticket branch in the main checkout so the user can test it by hand, and restore the main checkout afterwards. Use when the user asks to check out, switch to or test a branch in their main checkout, or when a commit is needed on a branch the main checkout holds.
---

# Checkout for testing

The **main checkout** is the repo root the user works in. The **ticket worktree** is the git worktree that already holds the branch, usually `.scratch/worktrees/<KEY>`. Git checks a branch out in one place at a time, so the worktree lets go of it while the user tests.

## Check out

1. In the main checkout, read `git branch --show-current` and `git status --short`. When there are uncommitted changes, show them and ask how to proceed; touch nothing until the user answers. The current branch is the **restore point**.
2. When `git worktree list` shows the branch in a worktree, run `git -C <worktree> status --short`. It must be clean; otherwise ask. Then `git -C <worktree> switch --detach`, which keeps the same commit.
3. In the main checkout: `git fetch origin <branch>`, `git switch <branch>`, then `git merge --ff-only origin/<branch>` when `git status -sb` shows it behind. Stop and report when it has diverged.
4. Dependencies: `git diff --stat <restore point> <branch> -- package.json yarn.lock functions/package.json functions/yarn.lock`. A non-empty diff means the user needs `yarn install` in each listed folder before testing; say so.
5. When the ticket has a ticket task in Taskwarrior (see `deliver-ticket`'s Taskwarrior section), annotate it with the restore point and the detached worktree.

Done when the main checkout is on the branch at `origin/<branch>`'s commit, and the user has the restore point and any install they need. The app runs with `HTTPS=false BROWSER=none yarn start` on port 3000, and the backend with `yarn serve` in `functions/` on port 5001.

When the user asks you to do the testing instead, run `validate-in-browser`.

## Restore

Restore when the user is done testing, or before committing to the branch: commits go in the ticket worktree.

1. `git status --short` in the main checkout. Uncommitted changes there are the user's; ask before moving.
2. `git switch <restore point>` in the main checkout.
3. `git -C <worktree> switch <branch>`.
4. Annotate the restore on the ticket task when one exists.

Done when the main checkout is on the restore point and the worktree is back on the branch.
