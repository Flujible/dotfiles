---
name: taskwarrior
description: Manages the user's Taskwarrior (`task`) list - create, read, update, annotate, complete and delete tasks, rank them by urgency, and map them to projects and Jira ACD tickets. Taskwarrior is also the user's issue tracker in every repo. Use when the user mentions tasks, todos, follow-ups, what to work on next, or Taskwarrior, and whenever a skill publishes to, fetches from or triages the issue tracker.
---

# Taskwarrior

The user tracks work that Jira doesn't hold in Taskwarrior: communications, follow-ups, PR reviews and the specific steps on a ticket. Config: `~/.taskrc` (links to `~/.dotfiles/taskwarrior/.taskrc`). Docs: https://taskwarrior.org/docs/.

## Issue tracker

Taskwarrior is the user's issue tracker in every repo, overriding the repo's `docs/agents/issue-tracker.md`. When a skill publishes to, fetches from or triages the issue tracker, follow [ISSUE-TRACKER.md](ISSUE-TRACKER.md).

## Running `task`

- Run every `task` command with `required_permissions: ["all"]`. Even reads write to `~/.task`, and the sandbox makes the database read-only.
- Read with `task rc.verbose=nothing <filter> export` and parse with `jq`. The filter goes before the command. Show the user a report (`next`, `list`, `<uuid> information`) rather than raw JSON.
- Search descriptions and annotations with a regex filter: `task /ACD-24683/ export`.
- Target writes by UUID (the 8-character short form works). Numeric IDs renumber as tasks complete.
- If `task context show` reports a context, it filters reads and writes; pass `rc.context=` to bypass it. Leave the user's context setting alone.
- Hooks in `~/.dotfiles/taskwarrior/hooks/` run on every add and modify:
  - A date-only `due`, `scheduled` or `until` becomes 17:30 local. Give a time to keep another (`due:2026-12-12T09:00`).
  - Starting or stopping a task starts or stops Timewarrior (`timew`) tracking. `done` on an active task stops it.
- `task undo` reverts the last change. Offer it when a write went wrong.

## Projects

`default.project=MC` applies to every new task, so always pass `project:`.

Jira's ACD project is a team board, not a product board. The Taskwarrior project comes from the ticket's **fix version**: look the ticket up (`twg-jira` skill or Atlassian `getJiraIssue`) and map it.

| Project | Covers | Jira-linked |
|---------|--------|-------------|
| MC | Manage Connect: any ticket whose fix version contains "Manage Connect" (e.g. "Manage Connect 2026 Q4"), plus its reviews, PRs and comms | Yes |
| JiraBot | The team's internal Jira bot | Yes |
| TeamStuff | Team admin and socials | Yes |
| Training | Learning and courses | Yes |
| HR | Career development, feedback, expenses | No |
| Obsidian | Obsidian notes | No |
| Misc | Errands and one-offs | No |
| Personal | Life outside work | No |

The Jira-linked set grows. When a ticket's fix version matches no project, ask the user which project to use.

Projects are transient. Add a task against whichever project the work belongs to, including older ones (support work for MRDM, say) or a new one. Reuse the existing name from `task projects` or history. Project filters are case-sensitive and some names have variant spellings (MacFarlane, Macfarlane, McFarlane; Personal, personal), so search history across every spelling.

## Writing tasks

Single-task writes (add, modify, annotate, start, stop, done) go ahead directly. After each write, show the resulting task.

Put `--` before the description so words like `Bob:` or `+x` stay text: `task add project:MC priority:H -- "ACD-1234 - Title"`.

Description conventions:

- Ticket work: `ACD-24683 - Never connected view`.
- A step on a ticket or PR names it: `Review ACD-24678`, `Approve PR #1542`, `JG comments on #1550`.
- Communications: verb, person, topic: `Talk to Lauren about UAT`, `Respond to Simon`.

Attributes:

- Due date: new tasks are due today at 17:30, the end of the user's working day. Set or change `due:` only when a date is clearly stated, for example in an email; otherwise leave it.
- `priority:` defaults to M. H for must-do-today, L for someday.
- `wait:1h`, `wait:3.5h`, `wait:1d` hide a task until then (the user's TUI shortcuts). `task waiting` lists hidden tasks.
- `depends:<uuid>` when another task blocks this one.

### Annotations

Annotate with the detail the user needs when picking the task up: what was said, decisions, links, sub-steps, who it waits on. Keep the description short.

- Add: `task <uuid> annotate -- "17-NOV - emailed asking what they need from me"`. Prefix status updates with the date in that `DD-MON` style.
- Remove: `task <uuid> denotate -- "<annotation text>"`.

Annotations carry no urgency. The `details` UDA is unused; use annotations.

### Delete and bulk changes

Before `delete`, `purge`, or any command touching more than one task, list the affected tasks (description and short UUID) and wait for the user's yes. Then run with `rc.confirmation=off rc.bulk=0`. Without a terminal, every confirmation prompt answers "no" and the command exits 1.

Use `done` when the work happened and `delete` when the task should never have existed.

## Tags

- `+RFR`: ready for review, out of the user's hands. Sinks the task.
- `+blocked`: an external blocker. Annotate what it waits on. When the blocker is another task, use `depends:` instead, which also lifts the blocking task.
- `+next`: pins a task to the top.
- `+human`: an action an agent is waiting on the user for, raised by `deliver-ticket` and `deliver-backlog`. The user picks the order.
- `+issue`, `+map`: issue-tracker items (see ISSUE-TRACKER.md).

Other tags carry no urgency.

## Urgency

`task <uuid> information` prints a task's urgency breakdown; `task show urgency` lists the coefficients. Use the breakdown to explain why one task outranks another, and name the lever that would move it: priority, due date, `+next`, `start`, `wait`, a tag or a dependency.

What the coefficients don't show:

- `due` dominates (×12). Its factor is 0.2 when more than 14 days out, rises linearly to 1.0 at 7 days overdue, and stays there.
- `scheduled` scores only once the scheduled date has passed. `age` scales with task age up to 365 days.
- The `urgency.uda.project.*` lines lower non-deliverable projects (Training, Personal, TeamStuff, Misc) below deliverable work.

## Reports

- `task next`: most urgent pending tasks (the default command).
- `task ready`, `overdue`, `blocked`, `waiting`, `active`.
- `task end.after:today-7d completed`: recent completions.
- Weekly review: `task _reviewed` lists UUIDs not reviewed in 6 days. Go through each with the user, then `task <uuid> modify reviewed:now`.
