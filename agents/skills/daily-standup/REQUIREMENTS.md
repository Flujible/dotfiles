# Daily Standup Report: Requirements

Terms are defined in [GLOSSARY.md](./GLOSSARY.md). The behaviour is implemented in [SKILL.md](./SKILL.md) and mirrored in the scheduled automation prompt.

## Purpose
Produce a short standup report of what the user did on the previous working day, and how their tickets moved, suitable for pasting into a team chat. It runs on demand or on a schedule (weekdays 08:00 UTC).

## Inputs
- **GitHub** (`gh`): push events for the user and per-push commits.
- **Jira** (`ancoris.atlassian.net`, project `ACD`, Atlassian MCP): status changes and ticket content.
- Jira Developer field: `customfield_10838`. "My ticket" is `Developer = currentUser()`.
- Jira statuses: Backlog, Developing, Ready for review, Reviewing, Ready For Test, Testing, Ready For Production, Blocked, Done.

## Window
- From 00:00 on the last working day to 00:00 today, local time (Europe/London). Monday includes the weekend.
- A user-specified date overrides it. A future date is read as the nearest past month.

## Work attribution
1. Only commits pushed to a feature branch count. Pushes to the default branch (`staging`), `main` and `master` are ignored.
2. A commit belongs to a ticket via the Jira key in the message. If a message has several keys, use the one that exists in Jira. No key means non-ticket work.
   - **Branch merge** (a merge commit the user pushed to a feature branch, merging another feature branch into it): counts as work on the ticket of the branch it was pushed to, found from the branch name, then the message's target, as in "Merge ACD-24447 into ACD-24448". The merged-in ticket is named in the summary as `merged ACD-24447`. If the user also committed on the merged-in ticket in the window, that ticket is worked on in its own right.
   - A merge of the default branch, `main` or `master` into a feature branch (e.g. "Merge staging into ACD-24448") is housekeeping and ignored.
   - All other merge commits are ignored.
3. **Worked on** = the user pushed at least one feature-branch commit on the ticket in the window, or moved it to Developing.
4. Any other ticket of the user's that changed status in the window is **progressed**, not worked on.
5. A ticket with commits stays under worked on even if it has since passed review or been merged.
6. Merges into the default branch (`staging`), `main` and `master` are never a source. QA merges PRs into `staging` after a ticket passes, so such a merge is not the user's work; it coincides with the ticket moving from Testing to Ready For Production or Done, which Ticket updates reports. Merges into any other branch are dev work (see Branch merge). Merged PRs are not searched; the user's own pushes are the only source.

## Sections
Output exactly these sections in this order. Omit empty sections. If all are empty, output `Nothing to report`. Nothing else is output: no intro, closing remarks or other paragraphs.

### Yesterday
Tickets the user worked on, then non-ticket work.

- Ticket line: `KEY - Short title (now <status>) - <summary of the user's commits in the window>`
  - `(now <status>)` appears directly after the short title when the ticket's current status is past Developing (Ready for review, Ready For Test, Ready For Production, Done). Omit it for Developing.
  - The summary is one comma-separated phrase, past tense, with ticket keys removed, related commits merged and wording tidied. It never adds work that isn't in the commits.
  - Moved to Developing with no commits: summary is `Started`.
- Non-ticket line: `Name - <summary of the user's commits>`, e.g. `Cypress - Added folder scoped e2e labels`. Whether the work has been merged is irrelevant.
- Order: most advanced status first (Done, Ready For Production, Ready For Test, Ready for review, Developing), then non-ticket work.

Example:
`ACD-24450 - Camera status API (now Ready For Test) - Added checkboxes, passed barcodes to correct API, refactored spinner component`

### Ticket updates
My tickets that progressed without a commit from the user. Ticket-only; never presented as worked on.

- Line: `KEY - Short title - <outcome>`

| Current status | Outcome |
|---|---|
| Done | Passed QA and has been merged |
| Ready For Production | Passed QA, ready for production |
| Ready For Test | Passed review, ready for test |
| Ready for review | Dev done, awaiting review |

Only waiting states are listed. A ticket entering Reviewing, Testing or Blocked is never reported; only the outcome of the review or QA is. Same ordering as Yesterday.

### Needs changes today
My tickets that moved from Testing or Reviewing to Backlog in the window.

- Line: `KEY - Short title - Needs changes`
- Always listed here, whether or not the user committed on the ticket. A ticket with commits also appears under Yesterday.

## Formatting rules
- One line per ticket; merge multiple commits and PRs on a ticket.
- Short title is 2-5 words in the report writer's own phrasing, not the Jira summary.
- No cap on tickets: every my-ticket that changed in the window gets a line.
- Exclude epics, parent tickets, reprioritisations, Jira housekeeping, SHAs, repo and branch names.

## Failure behaviour
- `gh` unauthenticated: tell the user to run `gh auth login`; ignore failed secondary accounts.
- A repo returns 404/403: skip it.
- Jira unavailable: report from GitHub only and say Jira was unavailable.

## Scheduled automation
- Trigger: weekdays 08:00 UTC (`0 8 * * 1-5`).
- Access needed: GitHub access to the `ancoris` repos; Atlassian connection.
- The report is the run's final message. Google Chat posting is out of scope until a webhook exists.
