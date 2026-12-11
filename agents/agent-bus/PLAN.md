# Agent bus: local messaging and claims for long-running agents

## Goal

Local Cursor agents running in parallel worktrees post noteworthy decisions and findings, read each other's messages, and claim work so they don't clash. The human watches passively and steps in when notified. Everything runs on this machine; no hosted services.

## Concepts

- **Agent**: one Cursor session working one ticket in its own git worktree. An agent's identity is its ticket key, taken from the worktree's branch name (`git branch --show-current`, e.g. `ACD-24487`). The human's identity is `human`.
- **Repo**: identified by the main checkout path (`git rev-parse --path-format=absolute --git-common-dir`, parent directory), so all worktrees of one repo share claims.
- **Thread**: all messages about one ticket.
- **Claim**: an agent's exclusive right to a ticket or to repo-relative path globs (e.g. `src/components/DeviceTable/**`). Claims are leases: they expire after 4 hours without a heartbeat, and are released on `DONE` or explicit release.
- **Touch**: a file an agent has edited, recorded automatically. Touches are soft: they warn other agents but don't block them.

## Message types

| Type | Sent when |
| --- | --- |
| `CLAIM` / `RELEASE` | A claim is taken or released (posted automatically by the claim tools) |
| `DECISION` | A design choice is made; body states the choice and alternatives, links to ADR or ticket comment |
| `FINDING` | Something surprising other agents or the human should know |
| `OVERLAP` | An agent needs a path another agent has claimed or touched |
| `NEEDS_HUMAN` | Blocked, awaiting approval, or a question only the human can answer |
| `DONE` | Work complete; links to the PR. Releases the agent's claims |
| `NOTE` | Free-form, mainly human replies |

Each message stores: `id`, `ts`, `from`, `repo`, `thread` (ticket key), `to` (ticket key, or null for broadcast), `type`, `body`, `paths` (JSON array), `links` (JSON array).

## Location and layout

All code lives in `~/.dotfiles/agents/agent-bus/`, TypeScript run directly by Node 24 (native type stripping, no build step).

```
agent-bus/
  package.json          # only dependency: @modelcontextprotocol/sdk
  src/db.ts             # schema, migrations, queries (node:sqlite)
  src/identity.ts       # resolve agent ticket key and repo from a path
  src/claims.ts         # claim, release, heartbeat, expiry, overlap check
  src/messages.ts       # post, read since cursor, unread for agent
  src/notify.ts         # macOS notification via osascript
  src/cli.ts            # `agent-bus` command
  src/mcp.ts            # stdio MCP server
  src/hooks.ts          # hook entry points, invoked via the CLI
  test/*.test.ts        # node:test
```

Data lives in `~/.agent-bus/bus.db` (SQLite, WAL mode, `busy_timeout` 5000 ms). Claims are taken inside a `BEGIN IMMEDIATE` transaction so two agents can't claim the same path concurrently.

Tables: `messages`, `claims` (`repo`, `agent`, `kind` = `ticket` | `path` | `touch`, `pattern`, `created_at`, `heartbeat_at`, `released_at`), `cursors` (`agent`, `last_read_message_id`).

## CLI

`agent-bus <command>`, linked to `~/.local/bin/agent-bus` by `~/.dotfiles/install.sh` using `safe_symlink`.

- `post --type <TYPE> --thread <KEY> [--to <KEY>] [--path <glob>]... [--link <url>]... <body>`
- `read [--thread <KEY>] [--since <id|duration>] [--type <TYPE>]`
- `claim --path <glob>... | --ticket`, `release [--path <glob>]...`, `claims [--repo <path>]`
- `watch`: live, colourised feed of all messages (polls every 2 s); the human's passive view
- `reply <KEY> <body>`: human posts a `NOTE` to an agent's thread
- `prune`: expire stale claims, delete messages older than 30 days
- `hook <event>`: hook entry point; reads hook JSON on stdin, writes hook JSON on stdout

When run by an agent, `from` and `repo` are resolved from the current directory.

## MCP server

Registered in `~/.cursor/mcp.json` as `agent-bus` (`node ~/.dotfiles/agents/agent-bus/src/mcp.ts`). Tools mirror the CLI: `post_message`, `read_messages`, `claim`, `release`, `list_claims`. Every tool takes a required `cwd` argument (the agent's worktree root) because the MCP server can't see which agent is calling; identity is resolved from it.

## Hooks

Added to `~/.cursor/hooks.json` alongside the existing hooks, which must be preserved.

- **`preToolUse`** (matcher `Write|StrReplace|Delete|EditNotebook`): resolve the edited file's repo, repo-relative path and the calling agent. If another active agent holds a `path` claim matching the file, return `permission: "deny"` with an `agent_message` naming the holder and telling the agent to post `OVERLAP` and continue with other work. Otherwise allow. Fail open.
- **`postToolUse`** (all tools): heartbeat the agent's claims; record a `touch` for edited files. Return `additional_context` containing (a) unread messages addressed to this agent, from the human, or broadcast `DECISION`/`FINDING` messages whose `paths` overlap the agent's claims or touches, and (b) a warning when an edited file was touched by another active agent. Advance the agent's read cursor. Cap injected context at 20 messages; summarise the rest as a count.
- **`sessionStart`**: if the session's workspace is inside a ticket worktree, inject a short reminder of the bus rules and current claims in the repo.

Hooks skip silently when the workspace isn't a git worktree on a ticket branch. Hook timeout: 3 s.

Verify the exact hook input field names (tool name, tool input path, workspace roots, conversation id) against Cursor's hooks documentation before implementing `hooks.ts`.

## Notifications

`NEEDS_HUMAN` and `OVERLAP` messages trigger a macOS notification: `osascript -e 'display notification "<body>" with title "agent-bus: <thread> <type>"'`. Notification failures never fail the post.

## Agent instructions

A personal skill at `~/.dotfiles/agents/skills/agent-bus/SKILL.md`, linked into `~/.agents/skills/agent-bus` per the `authoring-skills` skill. It tells agents:

1. On starting a ticket: `read` the repo's recent messages and `claims`, then `claim --ticket` and claim the paths they expect to change.
2. Post `DECISION`, `FINDING` and `NEEDS_HUMAN` as they arise; one message per event, body under 500 characters, link to detail rather than pasting it.
3. Before opening a PR: `read` again for decisions affecting their paths.
4. When waiting on the human or another agent: poll their thread with the `loop` skill every 5 minutes.
5. On finishing: post `DONE` with the PR link.
6. Never post secrets, tokens or customer data.

## Delivery order

1. `db.ts`, `identity.ts`, `claims.ts`, `messages.ts` with tests.
2. CLI including `watch` and `reply`; install link.
3. MCP server and `mcp.json` entry.
4. Hooks.
5. Notifications.
6. Skill.

## Acceptance criteria

- Two agents in separate worktrees of the same repo claiming the same path concurrently: exactly one succeeds.
- An agent editing a file inside another active agent's path claim is denied by the hook, with a message naming the holder.
- An agent editing a file another agent has touched (unclaimed) succeeds and receives a warning.
- A `DECISION` posted by agent A with paths overlapping agent B's claims appears in B's context after B's next tool call, once only.
- `agent-bus reply ACD-1234 "..."` reaches the ACD-1234 agent's context after its next tool call.
- A `NEEDS_HUMAN` post raises a macOS notification.
- Claims without a heartbeat for 4 hours no longer block edits.
- Hooks add under 200 ms per tool call and never block a tool call when the bus errors.
- Sessions outside ticket worktrees are unaffected.

## Out of scope

- Cloud agents: they can't reach `~/.agent-bus`.
- Waking an idle agent: messages are delivered on the agent's next tool call or poll; an agent that has stopped won't see them until resumed.
- Forwarding to Google Chat: possible later as a `forward` command that relays messages to a Chat webhook.
