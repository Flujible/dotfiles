---
name: deliver-backlog
description: Triage the user's Jira backlog, or named tickets, then deliver every actionable ticket with deliver-ticket: one ticket directly in the chat, several in parallel with one subagent each, relaying their questions to the user one ticket at a time.
disable-model-invocation: true
---

# Deliver backlog

Usage: `/deliver-backlog [KEY ...]`. Keys limit the run to those tickets.

The user writes no code: every code change is agent work, run through `deliver-ticket` (`~/.agents/skills/deliver-ticket/SKILL.md`). The user's attention goes on decisions, approvals and conversations with people. This skill is the **orchestrator**: it triages, runs delivery, and relays each ticket's stops to the user.

## Workflow facts

From the Telana Engineering Process Standards doc (`https://docs.google.com/document/d/17XTVenaDgq2Fx8R9NxKAO0THFczUQIyyfdo1ZVK0NfY`) and the user:

- Work alternates between queue states (unassigned by automation) and doing states (assigned by automation).
- A ticket that fails review or QA moves back to Backlog. A failed review leaves comments on the PR; a failed manual QA leaves the problem in Jira comments.
- QA tests each branch on an ephemeral test branch and merges it to `staging` when it passes. Developers do not merge.
- CI moves tickets to Done on deploy.
- Billing follows the Developing state, which holds at most one ticket; the user alone moves tickets into it. Agents work every ticket locally whatever its state.

**The backlog** is every unresolved ticket in Backlog (the To Do column) or Developing that is assigned to the user or lists them in the `Developer` field. Tickets in any other state are with reviewers, QA or release, and out of scope.

## Steps

### 1. Gather

Atlassian MCP (`plugin-atlassian-atlassian`), cloudId `a4c55391-076d-4e46-9ccf-b60fc199bf9c`. With keys, run `getJiraIssue` and `listJiraIssueComments` for each. Otherwise run `searchJiraIssuesUsingJql` with `write_to_file: true`:

```
resolution = Unresolved AND status in ("Backlog", "Developing") AND (assignee = currentUser() OR "Developer" = currentUser()) ORDER BY status, updated DESC
```

Fetch `summary`, `status`, `assignee`, `priority`, `fixVersions`, `description`, `parent`, `issuelinks` and `comment`, with `view: "evidence"`.

PRs and local state (`gh` needs `full_network`): `gh search prs --author=@me --state=open --json repository,number,title,isDraft,url`, matched to backlog tickets by key, ignoring the rest; `git worktree list`; each ticket task's delivery state from earlier runs (see `deliver-ticket`'s Taskwarrior section).

Done when every ticket in the run has its description and latest comments.

### 2. Classify

Put every ticket in exactly one bucket:

| Bucket | Meaning |
| --- | --- |
| Deliver | Code work, run through `deliver-ticket` |
| Needs the user | Non-code work: training, talking to a named person |
| Parked | External dependency or an empty ticket; say what would unpark it |

Note **file clusters**: Deliver tickets likely to touch the same files or modules. Within a cluster, start the next ticket only when the previous one reaches Ready for review. Note when one ticket's description or `AGENTS.md` answers another's open question, so its delivery gets the pointer. Note any ticket of the user's that blocks another, as `A → B`.

### 3. Report and confirm

Lead with one sentence: how many tickets are in the run, how many go to Deliver, and the most important finding. Then the buckets in table order, skipping empty ones, one line per ticket: `KEY: plain summary. Next move.` Then the planned run: which tickets start now and which wait behind a cluster. End with any questions and wait.

Done when the user confirms the run.

### 4. Start delivery

Before starting, check `.scratch/` is git-ignored, and fix the main checkout's dependencies as `deliver-ticket`'s Dependencies section describes, so no ticket starts on a stale install. With no worktree yet, run its check script on the main checkout itself.

Put the other buckets in Taskwarrior, finding or creating each ticket task as `deliver-ticket`'s Taskwarrior section describes:

- Needs the user: tag the ticket task `+human` and annotate the action and the person involved.
- Parked: tag the ticket task `+blocked` and annotate what would unpark it.

**One startable ticket**: run `deliver-ticket` in direct mode in this chat. Read its SKILL.md and follow it; skip step 5.

**Several**: start one subagent per ticket with the Task tool: `subagent_type: generalPurpose`, `model: claude-sonnet-5-5-high`, `run_in_background: true`, description `<KEY> deliver`. At most 4 run at once; a subagent paused at a stop is not running. Start the next queued ticket whenever one pauses or finishes. Prompt:

```markdown
Deliver Jira ticket <KEY> in subagent mode. Read `~/.agents/skills/deliver-ticket/SKILL.md` and follow it.

- Repo main checkout: <path>. Leave it untouched, except where the skill says otherwise.
- Read `AGENTS.md` at the repo root and follow it.
- Skills the deliver-ticket skill names are in your available skills; read each one's SKILL.md when its step comes.
- You cannot ask the user anything directly. Every question is a stop: end your turn with it, first line `STOP <KEY> <kind>`. You will be resumed with the answer.
- <pointers from step 2: related tickets, answers found elsewhere>
- <changes the user asked for at the findings stop, when handing over a ticket>
```

Done when every startable ticket is running.

### 5. Relay

A subagent's final message is a stop when its first line is `STOP <KEY> <kind>`. Otherwise read its ticket task's delivery state: a latest `Phase:` of `done` means finished; anything else is a failure (see below). Keep stops in a queue in arrival order and show the user one item at a time:

1. The stop, verbatim.
2. A board beneath it, rebuilt from every ticket task's delivery state and open `+human` todos:

   ```markdown
   | Ticket | Phase | Waiting on |
   ```

Resume that ticket's subagent with the user's answer verbatim (Task `resume: <id>`). Other tickets keep working meanwhile; never mix two tickets in one item.

Handle these stops yourself:

- `install`: fix the main checkout as `deliver-ticket`'s Dependencies section describes, once for every subagent waiting on it, then resume them all.
- `findings` answered with mechanical changes only (renames, types, constants, test tidy-ups, testing-notes wording): start a fresh `composer-2.5` subagent with the prompt above and the changes in its last bullet, instead of resuming; it takes over the ticket from its delivery state.

Subagent ids last only for the chat that started them. When a subagent fails, runs out of usage or its id is lost, start a fresh one with the same prompt: `deliver-ticket` resumes from the delivery state.

Done when every Deliver ticket's latest `Phase:` is `done` or the user stops the run. End with the board.

## Resuming the run

A re-run runs steps 1 to 3 as usual, so new and returned tickets join. In step 4 every ticket starts fresh, and `deliver-ticket` resumes from its delivery state.
