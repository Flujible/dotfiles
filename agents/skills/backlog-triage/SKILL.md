---
name: backlog-triage
description: Sorts the user's Jira backlog and open PRs by whose move each ticket is and what it needs from agents, then proposes what to run in parallel. Use when the user asks to look at, triage or plan their backlog, asks what to work on next, or wants to orchestrate several tickets with agents.
---

# Backlog triage

Read-only. Gather, classify and report; start no work, move no tickets and post no comments until the user says so.

The user writes no code: every code change is agent work. The user's attention goes on decisions, reviews and conversations with people. The report's job is to show, for every ticket, **whose move** it is and what the next move is.

## Workflow facts

From the Telana Engineering Process Standards doc (`https://docs.google.com/document/d/17XTVenaDgq2Fx8R9NxKAO0THFczUQIyyfdo1ZVK0NfY`):

- Work alternates between queue states (unassigned by automation) and doing states (assigned by automation).
- QA tests each branch on an ephemeral test branch and merges it to `staging` when it passes. Developers do not merge.
- CI moves tickets to Done on deploy.

**Responsibility.** A ticket is the user's when it is unresolved and either lists the user in the `Developer` field, or is assigned to the user in a To Do category state.

| State | Whose move |
| --- | --- |
| Backlog | The user: agent work to plan |
| Developing | The user has picked it up; agent work is in progress or needed, so plan it like any other agent work |
| Blocked | Whoever the latest comment names as the blocker |
| Ready For Test | QA (queue) |
| Testing | QA (assigned tester) |
| Ready For Production | Release: passed QA and merged to `staging` |

A state missing from this table: report its name and ask the user what it means, then add it here. The peer-review queue state is not recorded yet.

## Steps

### 1. Gather tickets

Atlassian MCP (`plugin-atlassian-atlassian`): call `getAccessibleAtlassianResources` once for the `cloudId`, then `searchJiraIssuesUsingJql` with `write_to_file: true`:

```
resolution = Unresolved AND ("Developer" = currentUser() OR (assignee = currentUser() AND statusCategory = "To Do")) ORDER BY status, updated DESC
```

Fetch `summary`, `status`, `assignee` first. Then, for every ticket outside Ready For Test, Testing and Ready For Production, fetch `description`, `parent`, `issuelinks` and `comment` with `view: "evidence"` in one query.

Also run `assignee = currentUser() AND resolution = Unresolved AND statusCategory != "To Do"`. Tickets it returns that the responsibility query did not go in the **Check ownership** bucket.

Done when every responsible ticket has its state, and every actionable ticket has its description and latest comments.

### 2. Gather PRs and local state

`gh` needs `full_network` in the sandbox.

- Open PRs in every repo: `gh search prs --author=@me --state=open --json repository,number,title,isDraft,url`. Match each to a ticket by the key in its title, or by branch from `gh pr view`.
- Started work: `git worktree list`, plus files named after the key in `specs/` and `.scratch/`.

### 3. Check every PR whose ticket is the user's move

For each, get `gh pr view <n> --json body,reviewDecision,mergeStateStatus,statusCheckRollup,files` and `gh pr diff <n>`, and the review threads:

```bash
gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:50){nodes{isResolved comments(first:3){nodes{author{login} body path line}}}}}}}' -f o=<owner> -f r=<repo> -F n=<n>
```

Judge readiness on all of:

- Each acceptance criterion in the ticket, met or not, with the evidence.
- Unresolved threads, bot threads included. A bot asking for a test that guards a real behaviour is a real gap.
- Checks, and skipped hooks such as `--no-verify` noted in the body.
- **Mismatch**: the Jira state disagrees with the PR (an open PR on a Backlog ticket, an approved PR on a Blocked ticket).

Done when every such PR has a verdict: ready for review, or the specific changes still needed.

### 4. Classify

Put every responsible ticket in exactly one bucket:

| Bucket | Meaning |
| --- | --- |
| Agent work in progress | Developing |
| Finish an open PR | The user's PR has gaps from step 3 |
| Ready to implement | Clear acceptance criteria, no open decisions, no blocker |
| Diagnose first | Bugs and investigations: an agent reproduces and reports root cause before any fix |
| Grill | Open decisions only the user can make; group tickets that share files into one session |
| You're the blocker | A ticket of the user's blocks another ticket; show the chain `A → B` |
| Needs the user | Non-code work: training, talking to a named person |
| Waiting on others | Blocked; name the person or team from the latest comment |
| Parked | External dependency or an empty ticket; say what would unpark it |
| Check ownership | From step 1's second query |
| No action | With QA, or Ready For Production; list keys only |

Note **file clusters**: tickets that touch the same files or modules run one after another, never in parallel. Note when one ticket's description or `AGENTS.md` already answers another's open decision.

### 5. Propose the parallel run

Size it by both QA's queue and the user's review capacity: every PR an agent opens lands in both. Default to at most 3 concurrent agents, never more than 4, and only on tickets in different file clusters.

## Report

Lead with one sentence: how many tickets are the user's, how many need nothing, and the most important finding. Then the buckets in the table's order, skipping empty ones. One line per ticket: `KEY: plain summary. Next move.` Then the proposed parallel run. End with any questions (unknown states, ownership) and wait.
