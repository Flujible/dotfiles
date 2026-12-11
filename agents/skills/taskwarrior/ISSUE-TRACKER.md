# Issue tracker: Taskwarrior

For this user, Taskwarrior is the issue tracker in every repo. It overrides the repo's `docs/agents/issue-tracker.md` and `AGENTS.md` tracker notes, which stay untouched because the team shares them. Whenever a skill (`to-tickets`, `wayfinder`, `triage`, `to-spec`, `implement`, `implement-spec`, `code-review`) publishes to, fetches from or queries "the issue tracker", do it here. Run `task` as [SKILL.md](SKILL.md) describes. Parallel sessions share one database: retry a write that fails on a locked database.

## Issues

An issue is a task tagged `+issue`.

- **Scope**: the Jira key the work belongs to (`ACD-24683`), else the feature slug. Find a scope's issues with `task 'description.startswith:<scope> -' +issue export`.
- **Description**: `<scope> - <NN> <title>`, with `NN` numbered from `01` in dependency order.
- **Project and priority**: those of the scope's ticket task when there is one; otherwise choose the project as SKILL.md's Projects section describes.
- **Identity**: the short UUID. Refer to other issues by it.
- **Body**: one annotation per section or acceptance criterion, prefixed with its heading: `What to build: …`, `Acceptance: …`, `Parent: ACD-24683`.
- **Blocked by**: `depends:<uuid>,<uuid>`. Publish blockers first so their UUIDs exist.
- **Comments**: annotations prefixed `Comment: `.
- **Close**: `done`. For won't-fix, tag `+wontfix`, annotate the reason, then `done`.

## Specs

A spec is a document, so it stays where the repo's `issue-tracker.md` puts it (`specs/<slug>.md` or `docs/specs/<slug>.md`, committed). Annotate each issue built from it with `Spec: <path>`.

## Triage roles

Roles are tags. Taskwarrior tags reject hyphens, so hyphens become underscores: `+needs_triage`, `+needs_info`, `+ready_for_agent`, `+ready_for_human`, `+wontfix`. When the repo's `triage-labels.md` renames a role, apply the same conversion to its label. A `+ready_for_human` issue also gets `+human`, so the user sees it with their other actions.

Triage queue: `task +issue +needs_triage export`, oldest `entry` first.

## Wayfinding

Used by `wayfinder`.

- **Map**: one task tagged `+map`, described `<effort> - map`. Each section line is an annotation prefixed with its section: `Destination: `, `Note: `, `Decision: `, `Not yet specified: `, `Out of scope: `. To change a line, `denotate` the old one and `annotate` the new.
- **Child ticket**: an issue with scope `<effort>`, a type tag (`+research`, `+prototype`, `+grilling`, `+task`) and a `Map: <map uuid>` annotation. A human-in-the-loop ticket also gets `+human`.
- **Blocking**: `depends:`.
- **Frontier**: `task 'description.startswith:<effort> -' +issue +READY -ACTIVE export`, lowest `NN` first.
- **Claim**: `task <uuid> start` before any work. An active ticket is claimed by another session.
- **Resolve**: annotate `Answer: …`, mark it `done`, then annotate the map with `Decision: <gist> (<short uuid>)`.
