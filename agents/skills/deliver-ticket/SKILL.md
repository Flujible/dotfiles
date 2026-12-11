---
name: deliver-ticket
description: Take one Jira ticket from triage to Ready for review, covering new work and tickets returned from review or QA. Commits stay local until the user approves raising the PR.
disable-model-invocation: true
---

# Deliver ticket

Usage: `/deliver-ticket <KEY>`, run in a chat or as a subagent of `deliver-backlog`. Start the chat on `claude-sonnet-5-5-high` and keep it there: switching model mid-chat rewrites the whole prompt cache.

The user writes no code and controls the flow: which PRs are raised, and when, and which tickets enter Ready for review. Nothing reaches GitHub before the user approves at the findings stop, and no Jira status changes except the final move to Ready for review, made on the user's yes.

## Terms

- **Self**: the authenticated `gh` user.
- **Human comment**: a comment in a GitHub PR review thread (the resolvable comments left on lines of code), written by a person other than the self. It is **unaddressed** when its thread is unresolved and its last comment is by that person. A thread answered by the self or a `[Cursor] ` reply waits for the reviewer to resolve it; reviewers resolve their own threads.
- **Returned ticket**: a ticket whose PR came back from review or QA, both of which move it to Backlog. Only a ticket with a PR gets past Developing, so every returned ticket has one. A failed review leaves unaddressed human comments on the PR.
- **QA problem**: a problem reported in a Jira comment when manual QA fails. Comments made since the ticket last entered Ready For Test or Testing count; earlier ones are already handled.
- **New work**: no PR exists for the key. A branch may already hold earlier work; step 2 reuses it.
- **Stop**: a point where the agent needs the user (see Stops).
- **Notes folder**: `.scratch/<KEY>/` in the main checkout. It holds any agent-only `spec.md`, `pr-body.md`, `testing-notes.md` and `evidence/`.
- **Worktree**: the ticket's git worktree. Reuse the one `git worktree list` shows for branch `<KEY>`; create new ones at `.scratch/worktrees/<KEY>`.

Jira site cloudId: `a4c55391-076d-4e46-9ccf-b60fc199bf9c`. `gh` and `git fetch`/`push` need `full_network`.

## Stops

**Direct mode** (run in a chat): ask the user in chat and wait.

**Subagent mode**: end your turn with the stop as your final message, first line `STOP <KEY> <kind>`, where kind is `grill`, `spec-seams`, `mismatch`, `install`, `findings`, `blocked` or `ready-for-review`. Any other point where a step says "ask" is a `blocked` stop. The orchestrator relays it verbatim and resumes you with the user's answer. Write every stop so it reads cold: the user has not seen your work.

Before every stop, record the delivery state so a fresh agent could resume from it, and raise a human todo (see Taskwarrior).

## Phases

In direct mode the chat is the **orchestrator**: it keeps the stops, the grilling and the Jira and GitHub writes, and runs each heavy phase in a fresh **phase subagent** so its own context stays small. That replaces handing off to a new chat. In subagent mode, run every phase inline: `deliver-backlog` already gives the ticket its own context.

Only the orchestrator starts subagents. A subagent never starts one, in either mode: where a skill it follows uses subagents (such as `address-review`'s investigators and validator), it does that work itself, one item at a time.

Direct mode runs each step as follows:

| Step | Runner | Model |
| --- | --- | --- |
| 1 Resume, 4 Grill, 5 Spec, 10 Findings stop, 11 Publish, 14 Ready for review | Orchestrator | chat model |
| 2 Investigate, 3 Triage | Phase subagent; the orchestrator shows the triage summary | `claude-sonnet-5-5-high` |
| 6 Implement, for a bug | Phase subagent | `claude-opus-5-5-high` |
| 6 Implement, for other work | Phase subagent | `claude-sonnet-5-5-high` |
| 7 Code review: Standards and Spec reviewers | Subagents the orchestrator starts | `claude-opus-5-5-high` |
| 7 Code review: fixes | Phase subagent | `claude-sonnet-5-5-high` |
| 8 Testing notes, 9 Browser check, 12 CI, 13 Copilot | Phase subagent | `claude-sonnet-5-5-high` |

Phase subagents are `generalPurpose`. Pass the model explicitly on every Task call. Brief each phase subagent with: the key, the main checkout and worktree paths, `Read ~/.agents/skills/deliver-ticket/SKILL.md and run step <N> for <KEY>; the ticket task in Taskwarrior and the spec hold the state`, any decisions or user answers since the last phase, and `Return: under 300 words: what changed, results, open questions`. A subagent that needs the user ends with a stop line as in subagent mode; relay it, then `resume` that subagent with the answer. Each phase is done when its step's done-condition holds and the delivery state records it; check the summary against the delivery state before moving on.

## Taskwarrior

The user watches delivery in taskwarrior-tui, and the ticket task holds the delivery state. Run `task` as the `taskwarrior` skill (`~/.agents/skills/taskwarrior/SKILL.md`) describes; work split into issues goes to Taskwarrior as its `ISSUE-TRACKER.md` describes. Whoever runs a step records its state. The orchestrator in direct mode, or the ticket agent in subagent mode, starts and stops the ticket task and raises the human todos. Parallel agents share one database: retry a write that fails on a locked database.

### Ticket task

The pending task described `<KEY> - <title>`: `task 'description.startswith:<KEY> -' -human -issue status:pending export`. Reuse the user's own when it exists. Otherwise create it in step 2, in the project the ticket's fix version maps to, with the Jira priority mapped: Highest or High to H, Medium to M, Low or Lowest to L. When the fix version maps to no project, create it in MC, ask which project at the next stop, then move the ticket task and its todos.

- Start it when work begins or resumes. Stop it before every stop, and when the run ends or fails.
- When Jira shows Ready for review, tag it `+RFR`.

### Delivery state

Annotations on the ticket task, each prefixed with its key. For a single-valued key the latest annotation is current: `jq '[.[0].annotations[] | select(.description | startswith("Phase: "))] | last'`.

| Key | Value |
| --- | --- |
| `Kind:` | `new` or `returned` |
| `Phase:` | the step being entered, or `done`. One per step reached, so together they are the log |
| `Worktree:`, `PR:`, `Spec:` | the worktree path; the PR URL or `none`; the spec path or `Jira` |
| `Triage:` | the step 3 summary, one annotation per line |
| `Decision:` | a settled decision and its source (grilling round or document) |
| `Assumption:` | a high-confidence recommendation adopted without asking, and why |
| `Counters:` | `review rounds N/3 · CI attempts N/3 · Copilot rounds N/5` |

An earlier run's `.scratch/<KEY>/progress.md` carries over once: annotate its state, then remove the file so the ticket task is the only record.

### Human todo

One per stop, so every action waiting on the user shows in the list.

- `task add project:<ticket task's project> priority:<ticket task's priority> +human -- "<KEY> - <action>"`. The action says what the user must do: `Answer grilling questions`, `Approve PR`, `Confirm move to Ready for review`. Keep the default due date.
- Annotate where to act: the chat (`<KEY> <short title>` in direct mode, the `deliver-backlog` chat in subagent mode) and any PR or ticket link.
- Make the ticket task depend on it: `task <ticket uuid> modify depends:<todo uuid>`.
- Mark it done when the stop resolves: on the user's answer, or for `grill` at the end of step 4. A follow-up question on the same stop annotates the open todo instead. Then start the ticket task again.
- `install` stops in subagent mode get no todo: the orchestrator handles them.

## Dependencies

Worktrees link to the main checkout's `node_modules`, which reflects the main checkout's last install, not any branch. Check with `~/.agents/skills/deliver-ticket/scripts/check-deps.sh <worktree>`. It prints `OK` or one line per problem:

- `DIFFERS`: the worktree's `package.json` or `yarn.lock` differs from the main checkout's.
- `STALE`: the installed packages no longer match their lockfile.
- `MISSING`: a declared package is absent, usually after an interrupted install.
- `BAD_LINK` or `NO_MODULES`: the worktree's link is wrong or missing; recreate it as step 2 describes.

To fix `STALE` or `MISSING`, or a `DIFFERS` that comes from staging moving on, update the main checkout. When it is on `staging` with no uncommitted changes, run `git fetch origin staging`, then `git merge --ff-only origin/staging` and `yarn install --frozen-lockfile --network-timeout 600000` in each failing folder (root, `functions/`). When it is on another branch or has uncommitted changes, ask.

When the ticket branch itself changes dependencies, the main checkout cannot match it. Replace the worktree's `node_modules` link with its own install: `rm node_modules` (only the link), then the same `yarn install` in the worktree.

Rules for every install:

- Run it with `required_permissions: ["all"]`; the sandboxed network times out on the registry.
- Run one install per folder at a time, and never interrupt one: a killed install leaves packages missing. When it outlasts the shell timeout, wait for its terminal to finish.
- Change dependencies only on the ticket branch, never with `yarn add` in the main checkout.
- In subagent mode, stop as `install` instead of updating the main checkout.

Run the check again after the install.

## Steps

### 1. Resume

Read the ticket task's delivery state, when it has one, and jump to its phase, after checking it against git, the PR and Jira; trust the live state where they differ. In direct mode, rename the chat to `<KEY> <short title>`.

Done when you know the phase to start from.

### 2. Investigate

- Jira: `getJiraIssue` (description, acceptance criteria, status, assignee, priority, fix versions, parent, links, `customfield_10700` testing notes) and `listJiraIssueComments`.
- Git: `git fetch origin`, `git branch -a --list '*<KEY>*'`, `git worktree list`, `git log origin/staging..origin/<KEY>`.
- PR: `gh pr list --head <KEY> --state all --json number,url,state,isDraft,baseRefName`. When one exists: `gh pr view <n> --json body,reviews,reviewDecision,statusCheckRollup,files`, `gh pr diff <n>`, and the review threads:

  ```bash
  gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100){nodes{isResolved comments(first:20){nodes{author{login} body path line createdAt}}}}}}}' -f o=<owner> -f r=<repo> -F n=<n>
  ```

  plus PR-level comments from `gh pr view <n> --comments`.
- Repo: `AGENTS.md`, `CODING_STANDARDS.md`, `GLOSSARY.md`, `docs/decisions/`, and any `specs/<KEY>.md` or `.scratch/<KEY>/`.

Then set up the worktree, where every later step works, including grilling's glossary and ADR edits and a repo spec:

1. Reuse the ticket's worktree, or create it: `git worktree add .scratch/worktrees/<KEY> <KEY>` when branch `<KEY>` exists locally or on origin, else `git worktree add .scratch/worktrees/<KEY> -b <KEY> origin/staging`. A reused worktree at `.scratch/<KEY>` occupies the notes folder: move it first with `git worktree move .scratch/<KEY> .scratch/worktrees/<KEY>`, with `required_permissions: ["all"]`: the sandbox moves the folder but blocks the `.git/worktrees` update, which `git worktree repair .scratch/worktrees/<KEY>` then fixes. Link `node_modules` and `functions/node_modules` to the main checkout's with absolute paths, and copy `.env` and `functions/.env` from it. Install in a worktree only as Dependencies describes. Confirm `git branch --show-current` is `<KEY>`.
2. Merge `origin/staging` into `<KEY>`; never rebase. Resolve trivial conflicts; stop as `blocked` on anything else.
3. Check dependencies (see Dependencies).

Done when every source is read or recorded as unreachable, the worktree is on `<KEY>` with `origin/staging` merged and dependencies in sync, and the ticket task is started.

### 3. Triage

Answer each, with evidence:

1. **Clear?** Every acceptance criterion is unambiguous and testable in the app.
2. **Contradictions?** Between parts of the ticket, the ticket and existing code, or the ticket and repo docs (`AGENTS.md`, ADRs, glossary, specs).
3. **Progress?** What exists on the branch and PR, measured against each acceptance criterion.
4. **Unaddressed human comments?** List each with its link. Bot threads, including any left from an earlier round, are handled in step 13.
5. **Kind**: new or returned. For returned, list each QA problem with its comment link; `listJiraIssueChangelogs` shows when the ticket last entered Ready For Test or Testing. A QA problem that cannot be reproduced from its comment, or that points at information elsewhere (e.g. a Google Chat message), is missing information.
6. **Grill?** Yes when any open decision, contradiction, missing information or ambiguity remains.

Record the kind and a five-line summary in the delivery state. In direct mode, show the summary.

Done when all six have answers. When nothing needs grilling, go to step 5.

### 4. Grill

Run `grill-with-docs` on the open items, for as many rounds as it takes: extra rounds are welcome when they sharpen the result. Open every round with a brief: key and title with link, the acceptance criteria as written, the current state (branch, PR, comments), and what triggered the questions. One ticket per round.

Adopt a recommendation without asking only at very high confidence: the ticket, the code, `AGENTS.md`, an ADR or an established repo pattern settles it, and no reasonable reviewer would choose otherwise. A product behaviour that no source states is never high confidence. Log each adopted one under Assumptions.

In subagent mode each round is a `grill` stop.

Done when every acceptance criterion is clear and testable, every contradiction is settled, and the frontier is empty.

### 5. Spec

Pick one:

- **Repo spec**: the spec holds information worth keeping in the repo (decisions, behaviour, domain rules). Run `to-spec`; it writes `specs/<KEY>.md`, committed on the branch. Its seam check is a `spec-seams` stop.
- **Agent spec**: the information only helps the implementing agent. Write `.scratch/<KEY>/spec.md` directly.
- **No spec**: the Jira ticket holds everything. Record `Spec: Jira`.

For a returned ticket, update the existing spec where the feedback changes it.

Done when the delivery state names the spec source.

### 6. Implement

1. **Sync.** When `origin/staging` has moved since step 2, merge it again and check dependencies.
2. **Build the change** against the spec. Bugs: `diagnosing-bugs` to a root cause first, then a test-first fix with `tdd`. A diagnosis that needs a product decision goes back to step 4. Returned tickets: fix each QA problem, diagnosing it like a bug, and handle unaddressed human comments with `address-review` steps 3 to 6 only, in the worktree, skipping comments whose `origin` is `bot`: step 13 handles those. Its summary and needs-you items go to the findings stop instead of its steps 7 and 8; accepted needs-you fixes are made after the findings answer, as its step 8 describes. Its step 9 runs in step 11.
3. **Commit** locally as `<KEY>: <summary>`, hooks running.
4. **Checks**, one-shot: `yarn lint`, `yarn typecheck`, then each changed test file and React Doctor, run as `AGENTS.md` specifies. A missing module or version mismatch means out-of-date dependencies (see Dependencies).

Done when every acceptance criterion and QA problem has code, and every check passes or fails only on errors already on staging.

### 7. Code review

Run `code-review` in the worktree with fixed point `origin/staging` and the spec from step 5 (or the Jira ticket). In direct mode the orchestrator runs it, starting its two reviewers on `claude-opus-5-5-high`, and gives every hard standards violation, every spec finding and every clear-cut smell to a fix subagent. In subagent mode, run both reviews yourself, Standards then Spec, and fix the findings. Fixes are committed and checked as in step 6, then reviewed again, up to 3 rounds.

A smell is **clear-cut** when it sits in code the branch adds and its fix has one obvious shape inside the ticket's files: duplicated logic becomes one implementation, a misleading name gets an honest one, a hand-rolled helper uses the existing one. Fix it without asking. A smell is a **trade-off** when reasonable fixes differ, or the fix reaches beyond the ticket's files or changes shared code. Take each trade-off to the findings stop with a proposed fix and the alternatives.

Done when a round reports no hard violations, spec findings or clear-cut smells, or 3 rounds are spent; record the count.

### 8. Testing notes

Follow `create-testing-notes` steps 1 to 4 from the worktree, passing `<KEY>`. Its script sees only `specs/` and the worktree, so read an agent spec (`.scratch/<KEY>/spec.md` in the main checkout) as an extra spec source in its step 2. Its mismatch list is a `mismatch` stop. Its step 5 approval happens at the findings stop; its step 6 post happens in step 11.

Returned ticket: compare the existing Testing Notes field with the change, and rewrite only notes the change has made wrong. Notes that still hold need no approval.

Every count, date and record a test names comes from a live query over exactly that test's devices, site and date range. Write the draft to `.scratch/<KEY>/testing-notes.md`, with each query and its result under it.

Done when `testing-notes.md` holds the draft, with a recorded query behind every piece of test data, or the existing notes are confirmed correct.

### 9. Browser check

Run `validate-in-browser` with the worktree as the checkout and `<KEY>` as the ticket. A login it reports as blocked is a `blocked` stop.

An unmet criterion goes back to step 6 when the fix is clear; otherwise it goes to the findings stop. A flagged testing-notes test goes back to step 8.

Done when every criterion and test has a recorded result and the lock is released.

### 10. Findings stop

Draft `.scratch/<KEY>/pr-body.md` with the `pr` skill and the repo's PR template; its Evidence section summarises `validation.md` in text. Embed the screenshots behind any unmet criterion in the stop.

Present a `findings` stop that leads with what the user must decide, in this order, omitting anything green or expected:

1. Unmet acceptance criteria and unfixed QA problems, with evidence.
2. Needs-you human comments, each with the planned change and draft reply.
3. Trade-offs from code review, each with its proposed fix and the alternatives.
4. Assumptions adopted without asking.
5. Checks failing on pre-existing errors.
6. The testing notes draft, in a fenced `text` block, when new or rewritten, saying whether it replaces existing notes.

When nothing needs the user, items 1 to 5 collapse to one line: `<KEY>: all criteria met, checks green, review clean.` End with `Approve to raise the PR.`, or `Approve to post the testing notes and raise the PR.` when item 6 is present.

Done when the user approves. Changes they ask for go back to the step that owns them, then return here.

### 11. Publish

1. Post any approved testing notes with `create-testing-notes` step 6, once `validation.md` records a result for every test in them. The findings approval settles its replace-or-append question (rewritten notes replace), and its check of how the field looks in Jira moves to the step 14 stop. When step 9 was skipped, hold the notes until a browser check has run, and post them at the step 14 stop; correct any test it contradicts first.
2. New work: `git push -u origin <KEY>`, then `gh pr create --base staging --title "<KEY>: <summary>" --body-file .scratch/<KEY>/pr-body.md`.
   Returned ticket: remove whichever of the `deploy-qa` and `deployed-qa` labels `gh pr view <n> --json labels,isDraft` shows, with `gh pr edit <n> --remove-label <label>`; left on, they deploy the PR again. Update the body with `gh pr edit <n> --body-file`, then `git push origin <KEY>`. When the PR is a draft, `gh pr ready <n>`.
3. Post replies to human comments with `address-review` step 9's `R post`. Never resolve a human thread.

Done when the PR is open, not a draft, at the local head.

### 12. CI

Wait for the checks on the head commit (`gh pr checks <n>`, polling each minute). On failure, read the failed logs (`gh run view <id> --log-failed`) for the root cause, fix, run checks, commit and push. After 3 failed attempts, stop as `blocked`.

Done when every check passes.

### 13. Copilot

Run `address-review <PR url> --loop`. The findings approval counts as its "push" for auto-handled bot items, and its step 7 summary goes into your report instead of waiting for the user. After each push, confirm CI passes as in step 12. Repeat until a done-condition below holds.

Stop as `blocked` when a human comment appears, a fix grows past about 3 files or 50 lines, address-review raises a needs-you item, or 5 Copilot rounds are spent.

Done when CI passes on the head commit and either:

- Copilot's review of the head commit shows "approval recommended", or
- every Copilot thread on the PR is resolved. A Copilot thread is one Copilot started that holds no human comment; only these count.

Human comments never count toward this condition. Never resolve a thread that holds a human comment, even one Copilot started; leave it as it is.

### 14. Ready for review

Find any human who reviewed the PR before (from `reviews` and human comments). Present a `ready-for-review` stop: `Move <KEY> to Ready for review?`, with the PR link, the reviewer you would assign, and, when notes were posted, the ticket link asking the user to check the Testing Notes field renders correctly.

On yes: `listJiraIssueTransitions`, then `transitionJiraIssue` with the transition whose target status is Ready for review. When there is a prior reviewer, find their Jira account by display name and assign the ticket to them; with no single match, ask. Annotate `Phase: done`.

Done when Jira shows Ready for review, with the reviewer assigned when there was one, and the ticket task is tagged `+RFR` and stopped.

## Limits

- Merge, never rebase. Never force-push. Never merge a PR or enable auto-merge.
- Resolve only bot-only threads.
- Every GitHub reply starts with `[Cursor] `.
- Skip Cypress locally; CI runs it.
