---
name: reply-to-paul
description: Answer Paul Charles, the user's tester, in Google Chat when he asks about a ticket he is testing or reports a possible problem, using the ticket, the agent transcripts that delivered it, and its PR, and keeps answering follow-ups until he agrees or goes quiet.
disable-model-invocation: true
---

# Reply to Paul

Paul Charles tests the user's tickets. The user has a browser tab open on their Google Chat conversation with him. Replies go out from the user's account, sent directly, and every message starts with `🤖 ` so Paul knows an agent wrote it.

## 1. Read the message

Use the `cursor-ide-browser` tools: `browser_tabs` to find the Google Chat tab, then `browser_snapshot`. Read every message from Paul since the user's last reply; together they are **the ask**. Classify each part:

- **Question**: he needs something clarified (what to test, expected behaviour, test data).
- **Problem**: he says something may be wrong.

Done when you can restate each part of the ask in one sentence.

## 2. Find the ticket

A ticket key in the ask decides it. Otherwise, Atlassian MCP (`plugin-atlassian-atlassian`), cloudId `a4c55391-076d-4e46-9ccf-b60fc199bf9c`:

```
status = "Testing" AND assignee = "Paul Charles" ORDER BY updated DESC
```

With several results, match the ask to a summary; when none clearly matches, ask the user which ticket. Then `getJiraIssue` with `view: "evidence"` (description, acceptance criteria, `customfield_10700` testing notes) and `listJiraIssueComments`.

Done when you have one ticket and its description, testing notes and comments.

## 3. Gather evidence

The ask is answered from evidence, in this order, stopping once it is settled:

1. **The ticket**: acceptance criteria, testing notes, comments.
2. **Delivery transcripts**: the chats that built it are titled `<KEY> ...`. Find them with `rg -l '<KEY>' ~/.grok/agent-host-daemon/projects/*/agent-transcripts`; subagent transcripts sit in nested folders. Agents from other chats cannot be resumed, so their transcript stands in for interrogating them. For a large transcript, start one `explore` subagent (`composer-2.5`, read-only) with the transcript paths and the ask, asking for the answer with quoted evidence in under 300 words.
3. **Delivery state**: the ticket task's `Decision:` and `Assumption:` annotations (`task 'description.startswith:<KEY> -' -human export`, per the `taskwarrior` skill), and `.scratch/<KEY>/` (`spec.md`, `testing-notes.md`, `evidence/`) in the repo's main checkout.
4. **The PR** (`gh` needs `full_network`): `gh pr list --search <KEY> --state all --json number,url`, then `gh pr view <n> --json body,files,comments` and `gh pr diff <n>`. Read code in the ticket worktree (`.scratch/worktrees/<KEY>`) or on the PR branch; leave the main checkout untouched.

For a problem, decide which it is: **a real bug** (the change misses a criterion or breaks something), **intended behaviour** (cite the criterion or decision), **test setup** (data, device, environment or branch deploy), or **unsettled**. Reproduce in the browser with `validate-in-browser` only when the evidence cannot settle it.

Done when every part of the ask has an answer backed by a cited source. A part with none, or a product decision nobody has made, goes to the user as a question before anything is sent.

## 4. Reply

Write for a tester: plain language, short, the answer first, concrete steps or expected results where they help. Leave out code, file names and internal reasoning. For a real bug, thank him, confirm it, and say the user will look into it.

Send in the Google Chat compose box with `browser_type`, starting with `🤖 `, then `browser_press_key` Enter. Enter sends, so separate lines with Shift+Enter. Then `browser_snapshot`.

Done when the snapshot shows the reply posted in the conversation.

A real bug also goes to the user at once, as a short progress note with the evidence and the likely fix area; the user decides what happens next. Keep the conversation going meanwhile.

## 5. Keep the conversation going

After each reply, wait for Paul: sleep 90 seconds with `AwaitShell` (no `shell_id`, `block_until_ms: 90000`), then `browser_snapshot` the conversation. A new message from Paul is the next ask: run steps 1 to 4 again, reusing the evidence already gathered, and repeat step 2 only when he moves to another ticket.

The conversation ends at **agreement** or **silence**:

- **Agreement**: Paul confirms the matter is settled: he understands, will retest, has passed it, or accepts the bug will be looked at. Send nothing further unless he asks.
- **Silence**: 30 minutes with no new message from Paul since the last reply.

A question for the user pauses the loop: end the turn with it, and on the answer, reply to Paul and resume waiting.

Done at agreement or silence.

## 6. Report

Tell the user, briefly: the ticket, how the conversation ended (agreement or silence), each thing Paul asked with the reply sent and its sources, and any real bugs, first.
