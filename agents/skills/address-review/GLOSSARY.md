# Glossary

**Feature PR**
The pull request under review, authored by the self.

**Feature branch**
The head branch of the feature PR.

**Self**
The authenticated `gh` user.

**Origin**
Whether a comment was written by a bot (Copilot, Bugbot) or a human.

**Handled comment**
A comment whose thread is resolved, or whose last comment is a `[Cursor] ` reply by the self, or is by the self and carries the self's 👀.

**Group**
The kind of a comment: fix, discuss, disagree, or no-action.

**Bucket**
Who decides what happens to a comment: auto-handled, review before push, or needs you.

**Fix**
A group: a real issue inside the PR's scope, small enough to change.

**Discuss**
A group: a comment that is ambiguous, large, or sensitive, answered with a question instead of a change.

**Disagree**
A group: a comment that is out of scope or wrong, answered with a reason.

**No-action**
A group: a thread whose last comment is the self's decision. It gets 👀 and no reply.

**Validated fix**
A fix whose claim a validator confirmed true, whose diff is minimal, and whose check passes.

**Auto-handled**
A bucket: a bot comment settled without the user's input.

**Review before push**
A bucket: a validated fix for a human comment, committed locally and not pushed until the user has seen it.

**Needs you**
A bucket: a comment the user decides one item at a time.

**Check**
The `K` command: lint, typechecks, and related tests that fail only on problems absent at the base.
