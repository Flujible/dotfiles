# GitHub commands

Repo: `ancoris/iot-management`. `<n>` is the feature PR number. `gh` needs full network access in the sandbox.

The shell is zsh, which does not word-split variables, so define the script wrappers as functions:

```zsh
C() { node ~/.agents/skills/address-review/scripts/collect-comments.mjs "$@"; }
R() { node ~/.agents/skills/address-review/scripts/reply.mjs "$@"; }
K() { node ~/.agents/skills/address-review/scripts/check.mjs "$@"; }
```

## Read

- Feature PR: `gh pr view <n or branch> --repo ancoris/iot-management --json number,author,headRefName,url`
- Self: `gh api user --jq .login`
- Open fix PR: `gh pr list --repo ancoris/iot-management --head ai-review/<feature-branch> --state open --json number,url`
- Comments: `C --pr <n>`

## Write

- Push: `git push origin HEAD:<feature-branch>`. The local branch has no upstream, because setting one writes `.git/config`, which the sandbox blocks.
- Replies: write `replies.json` as `[{ "url", "reply", "commits"? }]`, then `R post --file replies.json --branch <feature-branch>`. `commits` turns the entry into a fix reply and must be on `origin/<feature-branch>`. Comments already answered by a `[Cursor] ` reply are skipped, so a re-run is safe.
- 👀: write the comment URLs to `urls.json`, then `R mark-seen --file urls.json`.
- Resolve: write the inline comment URLs to `urls.json`, then `R resolve --file urls.json`. It skips a thread with any human comment.
- Correct a posted reply: `R edit-reply --url <comment url> --reply-file <path>`. PR-level comments also need `--reply-url <reply url>`.

`R` commands accept `--dry-run`, which prints what they would post. Keep `replies.json` and `urls.json` outside the worktree.
