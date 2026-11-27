---
name: authoring-skills
description: Where and how to create the user's personal agent skills, in the dotfiles repo. Use when creating, writing or editing a personal skill, including when another skill-creation guide gives a different location.
---

# Authoring skills

The dotfiles repo is the single source of truth for personal skills.

## Location

- Skill: `~/.dotfiles/agents/skills/<skill-name>/SKILL.md`, with supporting files beside it.
- Link it so agents load it: `ln -s ~/.dotfiles/agents/skills/<skill-name> ~/.agents/skills/<skill-name>`. `~/.cursor/skills` links to `~/.agents/skills`, and `~/.dotfiles/install.sh` recreates every skill link on a new machine.
- This location replaces the Agent Store and `~/.cursor/skills/` paths that other skill guides give. A project skill shared with a team goes in that repo's `.agents/skills/`, and only when the user asks for one.

Editing an existing skill: edit the directory its link in `~/.agents/skills/` points to. A skill that is a real directory there, not a link, lives outside the dotfiles; mention it, and move it into the dotfiles only when the user asks.

## Writing

Follow the `writing-for-agents` skill for content and the `create-skill` skill for frontmatter and structure. Pick a lowercase, hyphenated name (max 64 characters) that no entry in `~/.agents/skills/` or the built-in skills already uses. Reference bundled scripts as `~/.agents/skills/<skill-name>/scripts/...`.

## Finish

1. `ls -la ~/.agents/skills/<skill-name>` shows a link to the dotfiles directory, and `SKILL.md` reads through it.
2. `git -C ~/.dotfiles status --short`: the repo often holds unrelated uncommitted changes, so stage only `agents/skills/<skill-name>/`.
3. Offer a commit in the repo's conventional style (`feat: <skill-name> skill`), and commit when the user agrees.
