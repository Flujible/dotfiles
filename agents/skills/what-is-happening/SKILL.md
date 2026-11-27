---
name: what-is-happening
description: Pause and re-orient the user. Explains the background, the problem and the solution, then restates your last message more clearly.
disable-model-invocation: true
---

# What is happening

The user has lost the thread. Stop the current work: run no tools and make no changes this turn. Write for a teammate who just walked in and saw only your last message.

Answer from what is already in the conversation. If a point is genuinely unknown, say so in place.

## Reply

Four short sections, in this order, in plain prose:

1. **Background**: the task the user asked for, the ticket, repo, branch or PR, and how the work reached its current point. Spell out every codename, label and abbreviation you introduced.
2. **The issue**: the specific problem you are working on now, and why it matters to the task.
3. **The solution**: what you did or plan to do about it, and where it stands (done, in progress, blocked).
4. **Your last message, clearer**: restate it in plain language. Lead with its main point, and end with any question or decision it was asking for, put as a direct question.

Done when the user could answer your last message without scrolling back. End the turn and wait for the user to reply before resuming.
