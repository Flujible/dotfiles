#!/usr/bin/env node
// Posts replies to feature PR comments, marks the user's comments as seen, and edits posted replies.
// Usage (from the worktree, after the push):
//   node reply.mjs post --file <replies.json> --branch <feature-branch> [--dry-run]
//   node reply.mjs mark-seen --file <urls.json> [--dry-run]
//   node reply.mjs edit-reply --url <comment url> --reply-file <path> [--reply-url <url>] [--dry-run]
//   node reply.mjs resolve --file <urls.json> [--dry-run]   (bot-only threads; a human comment blocks it)
//
// replies.json: [{ "url": "<comment url>", "reply": "<markdown>", "commits": ["<sha>"] }]
//   With commits, the reply is posted as "Fixed in <links>. <reply>", and every commit must be on
//   origin/<feature-branch>. A comment already answered by a `[Cursor] ` reply is skipped.
// urls.json: ["<url of a comment by the authenticated user>"]; each gets a 👀 reaction.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const REPO = "ancoris/iot-management";
const PREFIX = "[Cursor] ";

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) return undefined;
  return process.argv[index + 1];
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function gh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 20 * 1024 * 1024 }).trim();
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const commitLink = (sha) => `[${sha.slice(0, 7)}](https://github.com/${REPO}/commit/${sha})`;

// A comment URL is .../pull/<n>#discussion_r<id> (inline), #issuecomment-<id>, or #pullrequestreview-<id>.
function parseUrl(url) {
  const match = url.match(/\/pull\/(\d+)#(discussion_r|issuecomment-|pullrequestreview-)(\d+)$/);
  if (!match) fail(`not a PR comment url: ${url}`);
  return { pr: Number(match[1]), kind: { discussion_r: "inline", "issuecomment-": "pr", "pullrequestreview-": "review" }[match[2]], id: match[3] };
}

const command = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
const self = JSON.parse(gh(["api", "user"])).login;
const mine = (comment) => comment.user.login === self && comment.body.startsWith(PREFIX);

// One read per PR: inline comments grouped by thread root, and our PR-level replies.
const prCache = new Map();
function prState(pr) {
  if (prCache.has(pr)) return prCache.get(pr);
  const inline = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${REPO}/pulls/${pr}/comments`])).flat();
  const issue = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${REPO}/issues/${pr}/comments`])).flat();
  const lastInThread = new Map();
  for (const comment of inline) lastInThread.set(String(comment.in_reply_to_id ?? comment.id), comment);
  const state = { inline, lastInThread, answered: issue.filter(mine).map((comment) => comment.body) };
  prCache.set(pr, state);
  return state;
}

function answered(url) {
  const { pr, kind, id } = parseUrl(url);
  const state = prState(pr);
  if (kind === "inline") {
    const last = state.lastInThread.get(id);
    return Boolean(last && mine(last));
  }
  return state.answered.some((text) => text.includes(url));
}

function post(url, reply) {
  const { pr, kind, id } = parseUrl(url);
  const body = kind === "inline" ? `${PREFIX}${reply}` : `${PREFIX}${reply}\n\nReplying to ${url}`;
  if (dryRun) return process.stdout.write(`--- ${url}\n${body}\n\n`);
  const posted = kind === "inline"
    ? gh(["api", `repos/${REPO}/pulls/${pr}/comments/${id}/replies`, "-f", `body=${body}`, "--jq", ".html_url"])
    : gh(["pr", "comment", String(pr), "--repo", REPO, "--body-file", "-"], body);
  process.stdout.write(`${posted}\n`);
}

switch (command) {
  case "post": {
    const file = arg("--file");
    const branch = arg("--branch");
    if (!file || !branch) fail("post needs --file and --branch");
    const replies = readJson(file);
    if (replies.some((entry) => entry.commits?.length)) git(["fetch", "--quiet", "origin", branch]);
    for (const { url, reply, commits = [] } of replies) {
      if (answered(url)) {
        process.stdout.write(`skip ${url}: already answered\n`);
        continue;
      }
      const shas = commits.map((sha) => git(["rev-parse", sha]));
      for (const sha of shas) {
        try {
          git(["merge-base", "--is-ancestor", sha, `origin/${branch}`]);
        } catch {
          fail(`${sha.slice(0, 7)} is not on origin/${branch}; push first`);
        }
      }
      post(url, shas.length ? `Fixed in ${shas.map(commitLink).join(" and ")}. ${reply.trim()}` : reply.trim());
    }
    break;
  }

  case "mark-seen": {
    const file = arg("--file");
    if (!file) fail("mark-seen needs --file");
    for (const url of readJson(file)) {
      const { kind, id } = parseUrl(url);
      if (kind === "review") fail(`reviews cannot take a reaction through the REST API: ${url}`);
      const endpoint = kind === "inline" ? `repos/${REPO}/pulls/comments/${id}/reactions` : `repos/${REPO}/issues/comments/${id}/reactions`;
      if (dryRun) {
        process.stdout.write(`--- 👀 ${url}\n`);
        continue;
      }
      gh(["api", endpoint, "-f", "content=eyes", "--silent"]);
      process.stdout.write(`👀 ${url}\n`);
    }
    break;
  }

  case "edit-reply": {
    const url = arg("--url");
    const replyFile = arg("--reply-file");
    if (!url || !replyFile) fail("edit-reply needs --url and --reply-file");
    const { pr, kind, id } = parseUrl(url);
    let target = arg("--reply-url") && parseUrl(arg("--reply-url"));
    if (!target) {
      if (kind !== "inline") fail("--reply-url is required for PR-level comments");
      const replies = prState(pr).inline.filter((comment) => String(comment.in_reply_to_id) === id && mine(comment));
      if (replies.length !== 1) fail(`expected one ${PREFIX.trim()} reply by ${self} on ${url}, found ${replies.length}; pass --reply-url`);
      target = { kind: "inline", id: String(replies[0].id) };
    }
    const reply = readFileSync(replyFile, "utf8").trim();
    const body = target.kind === "inline" ? `${PREFIX}${reply}` : `${PREFIX}${reply}\n\nReplying to ${url}`;
    const endpoint = target.kind === "inline" ? `repos/${REPO}/pulls/comments/${target.id}` : `repos/${REPO}/issues/comments/${target.id}`;
    if (dryRun) {
      process.stdout.write(`--- PATCH ${endpoint}\n${body}\n`);
    } else {
      process.stdout.write(`${gh(["api", "-X", "PATCH", endpoint, "-f", `body=${body}`, "--jq", ".html_url"])}\n`);
    }
    break;
  }

  case "resolve": {
    const file = arg("--file");
    if (!file) fail("resolve needs --file");
    const [owner, name] = REPO.split("/");
    const query = `query($owner: String!, $name: String!, $number: Int!, $cursor: String) {
      repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { id isResolved comments(first: 50) { nodes { databaseId body author { login __typename } } } }
      } } } }`;
    const threadsByPr = new Map();
    const threadsFor = (pr) => {
      if (threadsByPr.has(pr)) return threadsByPr.get(pr);
      const nodes = [];
      let cursor = "";
      for (;;) {
        const page = JSON.parse(gh(["api", "graphql", "-f", `query=${query}`, "-F", `owner=${owner}`, "-F", `name=${name}`, "-F", `number=${pr}`, "-F", `cursor=${cursor}`]))
          .data.repository.pullRequest.reviewThreads;
        nodes.push(...page.nodes);
        if (!page.pageInfo.hasNextPage) break;
        cursor = page.pageInfo.endCursor;
      }
      threadsByPr.set(pr, nodes);
      return nodes;
    };
    // urls.json: ["<inline comment url>"]. A thread is resolved only when every comment is by a bot or is our `[Cursor] ` reply.
    for (const url of readJson(file)) {
      const { pr, kind, id } = parseUrl(url);
      if (kind !== "inline") fail(`only inline review threads can be resolved: ${url}`);
      const thread = threadsFor(pr).find((node) => node.comments.nodes.some((comment) => String(comment.databaseId) === id));
      if (!thread) fail(`no review thread found for ${url}`);
      if (thread.isResolved) {
        process.stdout.write(`skip ${url}: already resolved\n`);
        continue;
      }
      const botOnly = thread.comments.nodes.every((comment) =>
        comment.author?.__typename === "Bot" || (comment.author?.login === self && comment.body.startsWith(PREFIX)));
      if (!botOnly) {
        process.stdout.write(`skip ${url}: thread has a human comment, left for the reviewer\n`);
        continue;
      }
      if (dryRun) {
        process.stdout.write(`--- resolve ${url}\n`);
        continue;
      }
      gh(["api", "graphql", "-f", "query=mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }", "-F", `id=${thread.id}`, "--silent"]);
      process.stdout.write(`resolved ${url}\n`);
    }
    break;
  }

  default:
    fail("usage: reply.mjs <post|mark-seen|edit-reply|resolve> [options]");
}
