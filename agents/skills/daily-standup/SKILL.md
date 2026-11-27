---
name: daily-standup
description: Generates a short standup report separating tickets the user worked on (feature-branch commits) from tickets that progressed without them, plus tickets sent back for changes. Use when the user asks for a standup, daily update, or "what I did yesterday", or when run on a schedule with the loop skill.
---

# Daily Standup

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Terms: [GLOSSARY.md](GLOSSARY.md). Follow them exactly; this file is the procedure.

Constants (Jira site `ancoris.atlassian.net`, project `ACD`):
- cloudId: `a4c55391-076d-4e46-9ccf-b60fc199bf9c` (confirm with `getAccessibleAtlassianResources` if a call fails)
- Developer field: `Developer` (`customfield_10838`). Tickets are assigned to a bot, so "my ticket" means `Developer = currentUser()`.

## 1. Window
- `S` = last working day (yesterday; Friday if today is Monday). `E` = today. Both `YYYY-MM-DD`, local time. Monday covers the weekend.
- If the user names a date, use it as `S` and the next day as `E`. If it is in the future, assume the nearest past month and say so.

## 2. Collect

### Commits (feature branches)
1. `gh api user --jq .login`.
2. List push events in the window (UTC `created_at` within `S`..`E`):
   ```bash
   gh api users/<login>/events --paginate \
     --jq '.[] | select(.type=="PushEvent") | [.created_at,.repo.name,.payload.ref,.payload.before,.payload.head] | @tsv'
   ```
3. Per repo get the default branch once (`gh api repos/<repo> --jq .default_branch`). Drop pushes to the default branch, `main`, or `master`.
4. For each remaining push list commits:
   ```bash
   gh api repos/<repo>/compare/<before>...<head> \
     --jq '.commits[] | [.sha[0:7],.author.login,.commit.author.date,(.parents|length),(.commit.message|split("\n")[0])] | @tsv'
   ```
   If `before` is all zeros (new branch), use `<default_branch>...<head>`. Skip a push if compare fails.
5. Keep commits authored by the user with author date in the window; dedupe by SHA.
6. Merge commits (more than one parent):
   - If the message names the default branch, `main` or `master` as the source (e.g. "Merge branch 'staging' into ACD-24448"), ignore it.
   - Otherwise it is a **branch merge**: attribute it to the ticket key in the pushed branch name (`.payload.ref`), falling back to the target key in the message ("Merge ACD-24447 into ACD-24448" targets ACD-24448). Record the merged-in key as `merged <KEY>` for the summary. If the user also has commits on the merged-in ticket in the window, it is worked on separately.
7. Ticket key for ordinary commits = first match of `\b[A-Z][A-Z0-9]+-\d+\b` in the message (if several, use the one that exists in Jira). No key means non-ticket work.

Result: `committedTickets` (key -> commit messages) and non-ticket commits.

Do not read merged PRs. QA merges PRs into the default branch after a ticket passes, so that is not the user's work; the ticket's Jira status change reports it. Only the user's own pushes (including branch merges) are work.

### Jira
Use the Atlassian MCP (`plugin-atlassian-atlassian`; inspect with `GetDynamicTools` first). Request `summary`, `description`, `status`. Page until `isLast`.

Query A, tickets that moved:
```
Developer = currentUser() AND (
  status CHANGED TO ("Developing","Ready for review","Ready For Test","Ready For Production","Done") DURING ("S","E")
  OR status CHANGED FROM "Testing" TO "Backlog" DURING ("S","E")
  OR status CHANGED FROM "Reviewing" TO "Backlog" DURING ("S","E"))
```

Query B, tickets moved to Developing: `Developer = currentUser() AND status CHANGED TO "Developing" DURING ("S","E")`.

Query C, needs changes: the two `CHANGED FROM ... TO "Backlog"` clauses from query A on their own.

Also fetch `key in (...)` for every key in `committedTickets`, restricted to `Developer = currentUser()`.

## 3. Classify
- **Worked on**: tickets in `committedTickets`, plus query B tickets (summary `Started` if no commits).
- **Progressed**: query A tickets (excluding query C) that are not worked on, with current status Ready for review, Ready For Test, Ready For Production or Done. Other statuses are not listed.
- **Needs changes**: query C tickets, whether or not worked on. A worked-on ticket appears in both Yesterday and Needs changes.
- A ticket moved by someone else to Developing, with no user commits, is not worked on.

## 4. Write the report

Output exactly the sections below, in order, omitting empty ones. If all are empty, output `Nothing to report`. No intro, closing remarks or extra paragraphs. No cap on the number of tickets.

```markdown
**Yesterday**
- KEY - Short title (now Ready For Test) - Added checkboxes, passed barcodes to correct API
- KEY - Short title - Started
- Non-ticket work - Added folder scoped e2e labels

**Ticket updates**
- KEY - Short title - Passed review, ready for test

**Needs changes today**
- KEY - Short title - Needs changes
```

### Yesterday
- Ticket line: `KEY - Short title (now <status>) - <summary of the user's commits>`.
- `(now <status>)` goes directly after the short title when the current status is Ready for review, Ready For Test, Ready For Production or Done. Omit it for Developing.
- Summary: one comma-separated phrase, past tense, ticket keys removed (except a branch merge, written `merged ACD-24447`), related commits merged, wording tidied. Example: "ACD-24450: Add checkboxes", "ACD-24450: Ensure all barcodes passed to multi camera status API", "ACD-24450: Refactor Spinner component instead of branching on prop value" become `Added checkboxes, passed barcodes to correct API, refactored spinner component`. Use Jira content only to clarify wording; never add work not in the commits.
- Non-ticket line: `Name - <summary of the commits>`, e.g. `Cypress - Added folder scoped e2e labels`. Merge status is irrelevant.
- Order: Done, Ready For Production, Ready For Test, Ready for review, Developing, then non-ticket work.

### Ticket updates
`KEY - Short title - Outcome`, same ordering:

| Current status | Outcome |
|---|---|
| Done | Passed QA and has been merged |
| Ready For Production | Passed QA, ready for production |
| Ready For Test | Passed review, ready for test |
| Ready for review | Dev done, awaiting review |

Never describe these as work the user did.

### Needs changes today
`KEY - Short title - Needs changes`.

### All sections
- Short title: 2-5 words in your own phrasing, not the Jira summary.
- One line per ticket per section; merge multiple commits and PRs.
- Omit epics, parent tickets, reprioritisations, Jira housekeeping, SHAs, repo and branch names.

## Scheduled use
Works with the loop skill, e.g. `/loop 1d /daily-standup`. Output only the report, ready to paste.

## Failure handling
- `gh` not authenticated: tell the user to run `gh auth login`. Ignore a failed secondary account; use the active one.
- A repo returns 404/403: skip it and continue.
- Atlassian MCP needs auth: call `mcp_auth` via `CallDynamicTool`, then retry. If still unavailable, report from GitHub only and say Jira was unavailable.
- If a JQL query errors on a status name, check names with `listJiraStatuses` for project `ACD`.
