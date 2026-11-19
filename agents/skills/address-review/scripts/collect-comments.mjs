#!/usr/bin/env node
// Prints the feature PR's unhandled review comments and the authenticated user's instructions as JSON.
// Usage:
//   node collect-comments.mjs --pr <n>
//
// An inline thread is handled when it is resolved, when its last comment is a `[Cursor] ` reply by the
// authenticated user, or when its last comment is by that user and carries their 👀 reaction.
// A PR-level comment or review is handled when a `[Cursor] ` comment by that user links its URL.
// The user's own PR-level comments without the prefix are instructions until they carry their 👀.
// Each comment carries `origin` ("bot" | "human"), and `botOnly` (true when the agent may resolve its thread).

import { execFileSync } from "node:child_process";

const REPO = { owner: "ancoris", name: "iot-management" };
const PREFIX = "[Cursor] ";
const HUNK_LINES = 15;

const AUTHOR = "author { login __typename }";
const REACTIONS = "reactionGroups { content viewerHasReacted }";

const THREADS = `
query($owner: String!, $name: String!, $number: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          comments(first: 50) {
            nodes { databaseId url body path line originalLine diffHunk createdAt ${AUTHOR} ${REACTIONS} }
          }
        }
      }
    }
  }
}`;

const PR_LEVEL = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(first: 100) {
        nodes { databaseId url body createdAt ${AUTHOR} ${REACTIONS} }
      }
      comments(first: 100) {
        nodes { databaseId url body createdAt ${AUTHOR} ${REACTIONS} }
      }
    }
  }
}`;

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) return undefined;
  return process.argv[index + 1];
}

function ghApi(args) {
  return execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
}

function graphql(query, fields) {
  const args = ["graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(fields)) args.push("-F", `${key}=${value}`);
  return JSON.parse(ghApi(args)).data.repository.pullRequest;
}

const pr = Number(arg("--pr"));
if (!Number.isInteger(pr) || pr < 1) {
  process.stderr.write("usage: collect-comments.mjs --pr <n>\n");
  process.exit(1);
}

const self = JSON.parse(ghApi(["user"])).login;
const body = (node) => (node.body ?? "").trim();
const login = (node) => node.author?.login ?? "unknown";
const isSelf = (node) => login(node) === self;
const isCursor = (node) => isSelf(node) && body(node).startsWith(PREFIX);
const seen = (node) => isSelf(node) && (node.reactionGroups ?? []).some((g) => g.content === "EYES" && g.viewerHasReacted);

// GraphQL bot logins carry no `[bot]` suffix, so bots are told apart by type. Bugbot posts as `cursor`.
function keptAuthor(node) {
  if (node.author?.__typename !== "Bot") return true;
  const name = login(node).toLowerCase();
  return name.includes("copilot") || name === "cursor";
}

// The commented line sits at the end of the hunk; keep the header and the lines leading up to it.
function trimHunk(hunk) {
  if (!hunk) return undefined;
  const [header, ...lines] = hunk.split("\n");
  return lines.length <= HUNK_LINES ? hunk : [header, ...lines.slice(-HUNK_LINES)].join("\n");
}

const comments = [];

let cursor = null;
do {
  const threads = graphql(THREADS, { owner: REPO.owner, name: REPO.name, number: pr, cursor: cursor ?? "" }).reviewThreads;
  for (const thread of threads.nodes) {
    const nodes = thread.comments.nodes.filter((node) => body(node));
    const [first] = nodes;
    const last = nodes.at(-1);
    if (thread.isResolved || !first || !keptAuthor(first)) continue;
    if (isCursor(last) || seen(last)) continue;
    // Only the agent may resolve a thread whose every comment is by a bot or is one of our `[Cursor] ` replies.
    const botOnly = nodes.every((node) => node.author?.__typename === "Bot" || isCursor(node));
    comments.push({
      url: first.url,
      id: first.databaseId,
      kind: "inline",
      origin: first.author?.__typename === "Bot" ? "bot" : "human",
      botOnly,
      threadId: thread.id,
      author: login(first),
      path: first.path,
      line: first.line ?? first.originalLine,
      createdAt: first.createdAt,
      body: body(first),
      hunk: trimHunk(first.diffHunk),
      ...(nodes.length > 1 && { thread: nodes.slice(1).map((node) => ({ author: login(node), body: body(node) })) }),
      endsWithSelf: isSelf(last),
    });
  }
  cursor = threads.pageInfo.hasNextPage ? threads.pageInfo.endCursor : null;
} while (cursor);

const prLevel = graphql(PR_LEVEL, { owner: REPO.owner, name: REPO.name, number: pr });
const nodes = [
  ...prLevel.reviews.nodes.map((node) => ({ ...node, kind: "review" })),
  ...prLevel.comments.nodes.map((node) => ({ ...node, kind: "pr" })),
].filter((node) => body(node));
const answered = new Set(nodes.filter(isCursor).flatMap((node) => body(node).match(/https:\/\/github\.com\/\S+?(?=[)\s]|$)/g) ?? []));

const instructions = [];
for (const node of nodes) {
  if (isCursor(node) || answered.has(node.url) || !keptAuthor(node)) continue;
  // Copilot's review summary restates its inline comments.
  if (node.kind === "review" && login(node).toLowerCase().includes("copilot")) continue;
  const origin = node.author?.__typename === "Bot" ? "bot" : "human";
  const row = { url: node.url, id: node.databaseId, kind: node.kind, origin, botOnly: false, author: login(node), createdAt: node.createdAt, body: body(node) };
  if (isSelf(node)) {
    if (!seen(node)) instructions.push(row);
  } else {
    comments.push(row);
  }
}

const byDate = (a, b) => a.createdAt.localeCompare(b.createdAt);
const strip = ({ createdAt, ...row }) => row;
process.stdout.write(`${JSON.stringify({
  self,
  instructions: instructions.sort(byDate).map(strip),
  comments: comments.sort(byDate).map(strip),
}, null, 2)}\n`);
