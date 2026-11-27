# Glossary

**Review PR**
The pull request under review, usually authored by a teammate.

**Intent**
What the change is meant to achieve, inferred from the ticket, PR description, commits, and diff.

**Confidence**
How well the sources support the intent: high, medium, or low.

**Ticket**
The Jira issue whose key appears in the branch name, PR title, or PR body.

**Worktree**
A checkout of the review PR's head at `.scratch/pr-<n>`, separate from the user's checkout.

**Axis**
A dimension of review: correctness, design, consistency, SOLID and DRY, smells, tests, or risk.

**Sibling**
An existing file in the repo with the same folder or role as a changed file, used as evidence of the codebase's conventions.

**Finding**
One observation about the diff, with a file and line, a severity, and a suggested fix.

**Severity**
How much a finding matters: blocking, should fix, nit, or question.

**Blocking**
A severity: the PR should not merge until it is fixed.

**Should fix**
A severity: a real problem the author should address, but not a merge stopper.

**Nit**
A severity: a minor preference. Capped, and never about anything tooling enforces.

**Question**
A severity: something the reviewer cannot judge without the author's answer.

**Verdict**
The overall recommendation: approve, approve with comments, or request changes.

**Skipped file**
A file excluded from review for being a lockfile, generated, a snapshot, or a translation.

**Check**
A lint, type check, or changed-file test run in the worktree.

**Manual test checklist**
Steps drawn from the ticket's testing notes for a human to verify the change.
