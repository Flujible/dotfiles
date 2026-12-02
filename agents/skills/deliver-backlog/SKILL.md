---
name: deliver-backlog
description: Triage the user's Jira backlog, then deliver every actionable ticket in parallel with one deliver-ticket subagent each, relaying their questions to the user one ticket at a time.
disable-model-invocation: true
---

# Deliver backlog

Usage: `/deliver-backlog`.

The user writes no code: every code change is agent work, run through `deliver-ticket` (`~/.agents/skills/deliver-ticket/SKILL.md`). The user's attention goes on decisions, approvals and conversations with people. This skill is the **orchestrator**: it triages, starts one subagent per actionable ticket, and relays each subagent's stops to the user.

## Workflow facts

From the Telana Engineering Process Standards doc (`https://docs.google.com/document/d/17XTVenaDgq2Fx8R9NxKAO0THFczUQIyyfdo1ZVK0NfY`) and the user:

- Work alternates between queue states (unassigned by automation) and doing states (assigned by automation).
- A ticket that fails review or QA moves back to Backlog. A failed review leaves comments on the PR; a failed manual QA leaves the problem in Jira comments.
- QA tests each branch on an ephemeral test branch and merges it to `staging` when it passes. Developers do not merge.
- CI moves tickets to Done on deploy.
- Billing follows the Developing state, which holds at most one ticket; the user alone moves tickets into it. Agents work every ticket locally whatever its state.

**Responsibility.** A ticket is the user's when it is unresolved and either lists the user in the `Developer` field, or is assigned to the user in a To Do category state.

| State | Whose move |
| --- | --- |
| Backlog | The user: agent work, new or returned |
| Developing | The user's tracked ticket: agent work |
| Blocked | Whoever the latest comment names as the blocker |
| Ready for review | Reviewers (queue) |
| Reviewing | The assigned reviewer |
| Ready For Test | QA (queue) |
| Testing | QA (assigned tester) |
| Ready For Production | Release: passed QA and merged to `staging` |

A state missing from this table: report its name and ask the user what it means, then add it here.

## Steps

### 1. Gather

Atlassian MCP (`plugin-atlassian-atlassian`), cloudId `a4c55391-076d-4e46-9ccf-b60fc199bf9c`. Run `searchJiraIssuesUsingJql` with `write_to_file: true`:

```
resolution = Unresolved AND ("Developer" = currentUser() OR (assignee = currentUser() AND statusCategory = "To Do")) ORDER BY status, updated DESC
```

Fetch `summary`, `status`, `assignee` first; then `description`, `parent`, `issuelinks` and `comment` with `view: "evidence"` for every Backlog, Developing and Blocked ticket, in one query.

Also run `assignee = currentUser() AND resolution = Unresolved AND statusCategory != "To Do"`; tickets it returns that the first did not go in **Check ownership**.

PRs and local state (`gh` needs `full_network`): `gh search prs --author=@me --state=open --json repository,number,title,isDraft,url`, matched to tickets by key; `git worktree list`; `.scratch/<KEY>/progress.md` files from earlier runs.

Done when every responsible ticket has its state, and every Backlog, Developing and Blocked ticket has its description and latest comments.

### 2. Classify

Put every responsible ticket in exactly one bucket:

| Bucket | Meaning |
| --- | --- |
| Deliver | Backlog or Developing: a `deliver-ticket` subagent runs it |
| Needs the user | Non-code work: training, talking to a named person |
| Waiting on others | Blocked; name the person or team from the latest comment |
| Parked | External dependency or an empty ticket; say what would unpark it |
| Check ownership | From step 1's second query |
| No action | With reviewers or QA, or Ready For Production; list keys only |

Note **file clusters**: Deliver tickets likely to touch the same files or modules. Within a cluster, start the next ticket only when the previous one reaches Ready for review. Note when one ticket's description or `AGENTS.md` answers another's open question, so its subagent gets the pointer. Note any ticket of the user's that blocks another, as `A → B`.

### 3. Report and confirm

Lead with one sentence: how many tickets are the user's, how many go to Deliver, and the most important finding. Then the buckets in table order, skipping empty ones, one line per ticket: `KEY: plain summary. Next move.` Then the planned run: which tickets start now and which wait behind a cluster. End with any questions (unknown states, ownership) and wait.

Done when the user confirms the run.

### 4. Start subagents

Before starting, check the main checkout has `node_modules` and `.scratch/` is git-ignored.

Start one subagent per Deliver ticket with the Task tool: `subagent_type: generalPurpose`, `model: claude-opus-5-5-high`, `run_in_background: true`, description `<KEY> deliver`. At most 4 run at once; a subagent paused at a stop is not running. Start the next queued ticket whenever one pauses or finishes. Prompt:

```markdown
Deliver Jira ticket <KEY> in subagent mode. Read `~/.agents/skills/deliver-ticket/SKILL.md` and follow it.

- Repo main checkout: <path>. Leave it untouched, except where the skill says otherwise.
- Read `AGENTS.md` at the repo root and follow it.
- Skills the deliver-ticket skill names are in your available skills; read each one's SKILL.md when its step comes.
- You cannot ask the user anything directly. Every question is a stop: end your turn with it, first line `STOP <KEY> <kind>`. You will be resumed with the answer.
- <pointers from step 2: related tickets, answers found elsewhere>
```

Record each subagent id in that ticket's `progress.md` under the header.

Done when every startable ticket has a running subagent.

### 5. Relay

A subagent's final message is a stop when its first line is `STOP <KEY> <kind>`. Otherwise read its `progress.md`: `Phase: done` means finished; anything else is a failure (see below). Keep stops in a queue in arrival order and show the user one item at a time:

1. The stop, verbatim.
2. A board beneath it, rebuilt from every `progress.md`:

   ```markdown
   | Ticket | Phase | Waiting on |
   ```

Resume that ticket's subagent with the user's answer verbatim (Task `resume: <id>`). Other tickets keep working meanwhile; never mix two tickets in one item.

Handle these stops yourself before anything reaches the user:

- `install`: when the main checkout has no uncommitted changes, run `git checkout staging`, `git pull --ff-only` and `yarn install` there, then resume every subagent waiting on it. With uncommitted changes, ask the user.

When a subagent fails, runs out of usage or its id is lost, start a fresh one with the same prompt: `deliver-ticket` resumes from `progress.md`.

Done when every Deliver ticket is at `Phase: done` or the user stops the run. End with the board.

## Resuming the run

A re-run runs steps 1 to 3 as usual, so new and returned tickets join. In step 4, a ticket with a `progress.md` gets its recorded subagent resumed by id, or a fresh one when that fails.
