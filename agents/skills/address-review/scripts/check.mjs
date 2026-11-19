#!/usr/bin/env node
// Runs eslint, typecheck, and related tests on changed files, and fails only on
// problems that are not already present at the base commit. Related tests are the
// changed test files, tests that import a changed module by file name, and the router
// test named after a changed router. Jest files run one at a time.
// Usage (from the worktree root):
//   node check.mjs --base <ref> [files...]
// Files default to `git diff --name-only --diff-filter=ACMR <base>...HEAD`.
// Full output goes to /tmp/address-review/check-<head sha>.log.

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TMP = "/tmp/address-review";
const CODE = /\.(js|jsx|ts|tsx|mjs|cjs)$/;
const TEST = /\.test\.(js|jsx|ts|tsx)$/;

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) return undefined;
  return process.argv[index + 1];
}

function git(args, cwd = process.cwd()) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 50 * 1024 * 1024 }).trim();
}

const base = arg("--base");
if (!base) {
  process.stderr.write("usage: check.mjs --base <ref> [files...]\n");
  process.exit(2);
}
const root = git(["rev-parse", "--show-toplevel"]);
const head = git(["rev-parse", "HEAD"]);
const baseSha = git(["merge-base", base, "HEAD"]);
const baseIndex = process.argv.indexOf("--base");
const listed = process.argv.slice(2).filter((_, i) => i !== baseIndex - 2 && i !== baseIndex - 1);
const files = (listed.length ? listed : git(["diff", "--name-only", "--diff-filter=ACMR", `${baseSha}...HEAD`]).split("\n"))
  .filter((file) => CODE.test(file) && existsSync(join(root, file)));

mkdirSync(TMP, { recursive: true });
const logPath = join(TMP, `check-${head.slice(0, 7)}.log`);
writeFileSync(logPath, `check ${head} against ${baseSha}\nfiles: ${files.join(" ")}\n`);

function run(command, args, cwd, env = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
    env: { ...process.env, CI: "true", ...env },
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  appendFileSync(logPath, `\n$ (${cwd}) ${command} ${args.join(" ")}\n${output}`);
  return { status: result.status, stdout: result.stdout ?? "", output };
}

// A detached worktree at the base commit, sharing the head worktree's node_modules.
let baseDir;
function baseWorktree() {
  if (baseDir) return baseDir;
  baseDir = join(TMP, `base-${baseSha.slice(0, 7)}`);
  if (!existsSync(baseDir)) git(["worktree", "add", "--quiet", "--detach", baseDir, baseSha], root);
  for (const dir of ["node_modules", "functions/node_modules"]) {
    if (existsSync(join(root, dir)) && !existsSync(join(baseDir, dir))) symlinkSync(join(root, dir), join(baseDir, dir));
  }
  return baseDir;
}

function newProblems(headList, baseList) {
  const remaining = new Map();
  for (const key of baseList) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  return headList.filter((key) => {
    const count = remaining.get(key) ?? 0;
    if (count === 0) return true;
    remaining.set(key, count - 1);
    return false;
  });
}

// ESLint: compare messages per file, ignoring line numbers.
const ESLINT = ["eslint", "-f", "json", "--no-warn-ignored"];

function eslintReport(stdout) {
  const report = JSON.parse(stdout || "[]");
  return new Map(report.map((entry) => [
    entry.filePath.replace(`${root}/`, ""),
    entry.messages.map((m) => `${m.ruleId ?? "parse"}: ${m.message}`),
  ]));
}

function baseEslintKeys(file) {
  let source;
  try {
    source = git(["show", `${baseSha}:${file}`]);
  } catch {
    return [];
  }
  const result = spawnSync("npx", [...ESLINT, "--stdin", "--stdin-filename", file], {
    cwd: root, input: source, encoding: "utf8", maxBuffer: 50 * 1024 * 1024,
  });
  return [...eslintReport(result.stdout).values()].flat();
}

function checkEslint() {
  if (files.length === 0) return null;
  const headReport = eslintReport(run("npx", [...ESLINT, ...files], root).stdout);
  const found = [];
  let existing = 0;
  for (const [file, headKeys] of headReport) {
    if (headKeys.length === 0) continue;
    const added = newProblems(headKeys, baseEslintKeys(file)).map((key) => `${file}: ${key}`);
    existing += headKeys.length - added.length;
    found.push(...added);
  }
  return { found, existing };
}

// Typecheck: compare `file: TSxxxx: message`, ignoring positions.
function tscKeys(output) {
  return [...output.matchAll(/^(\S+?)\(\d+,\d+\): error (TS\d+): (.*)$/gm)].map((m) => `${m[1]}: ${m[2]}: ${m[3]}`);
}

function checkTypes(project) {
  const touched = files.some((file) => (project === "functions" ? file.startsWith("functions/") : !file.startsWith("functions/")));
  if (!touched) return null;
  const tsc = (cwd) => tscKeys(run("npx", ["tsc", "--noEmit"], project === "functions" ? join(cwd, "functions") : cwd).output);
  const headKeys = tsc(root);
  if (headKeys.length === 0) return { found: [], existing: 0 };
  const added = newProblems(headKeys, tsc(baseWorktree()));
  return { found: added, existing: headKeys.length - added.length };
}

// Jest: each related test file runs on its own; compare failing test names.
// `yarn test` lets dotenv-cli swallow Jest flags, so Jest is called after `--`.
const JEST = ["dotenv", "-e", ".env", "--", "react-app-rewired", "test", "--watchAll=false"];

function jestFailures(cwd, testFile) {
  const out = join(TMP, `jest-${process.pid}.json`);
  rmSync(out, { force: true });
  run("npx", [...JEST, "--json", `--outputFile=${out}`, testFile], cwd);
  if (!existsSync(out)) return [`${testFile}: did not run`];
  const report = JSON.parse(readFileSync(out, "utf8"));
  return report.testResults.flatMap((suite) => {
    const failed = suite.assertionResults.filter((a) => a.status === "failed").map((a) => `${testFile}: ${a.fullName}`);
    return failed.length || suite.status !== "failed" ? failed : [`${testFile}: ${suite.message.split("\n")[0]}`];
  });
}

// Tests that import a module directly by file name. Jest's --findRelatedTests is
// transitive, and the `@/types` barrel makes it select nearly the whole suite.
const MAX_TEST_FILES = 20;

function importingTests(file, dir) {
  const name = file.split("/").pop().replace(CODE, "");
  if (name === "index") return [];
  const pattern = `[/'"]${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}['"]`;
  const { stdout } = run("git", ["grep", "-l", "-E", pattern, "--", dir], root);
  return stdout.split("\n").filter((line) => TEST.test(line));
}

function checkJest() {
  const sources = files.filter((file) => file.startsWith("src/"));
  if (sources.length === 0) return null;
  const tests = [...new Set(sources.flatMap((file) => (TEST.test(file) ? [file] : importingTests(file, "src"))))];
  if (tests.length > MAX_TEST_FILES) {
    return { found: [`${tests.length} related test files; run the ones that matter by hand`], existing: 0, ran: 0 };
  }
  const found = [];
  let existing = 0;
  for (const test of tests) {
    const headFailures = jestFailures(root, test);
    if (headFailures.length === 0) continue;
    const baseFailures = existsSync(join(baseWorktree(), test)) ? jestFailures(baseWorktree(), test) : [];
    const added = newProblems(headFailures, baseFailures);
    existing += headFailures.length - added.length;
    found.push(...added);
  }
  return { found, existing, ran: tests.length };
}

// Mocha: changed functions tests, tests that mention a changed functions source file,
// and the router test named after a changed router (router tests reach routes by URL).
// Mocha titles a hook failure after the test or suite it blocks; that name is dropped
// so adding a test above an already-failing hook is not a new failure.
const SUITE_SETUP = /"before all" hook$/;

function mochaFailures(cwd, tests) {
  run("yarn", ["-s", "build"], join(cwd, "functions"));
  const lib = tests.map((test) => test.replace(/^functions\//, "lib/").replace(/\.ts$/, ".js"));
  const { stdout } = run("npx", ["mocha", "--reporter", "json", "--unhandled-rejections=none", ...lib], join(cwd, "functions"));
  const json = stdout.slice(stdout.indexOf("{"));
  try {
    return JSON.parse(json).failures.map((f) => f.fullTitle.replace(/( hook) (for|in) ".*"$/, "$1"));
  } catch {
    return ["mocha: could not parse output"];
  }
}

function routerTest(file) {
  if (!file.startsWith("functions/routers/")) return [];
  const test = `functions/test/routers_tests/${file.split("/").pop().replace(CODE, "")}.test.js`;
  return existsSync(join(root, test)) ? [test] : [];
}

function checkMocha() {
  const changed = files.filter((file) => file.startsWith("functions/") && !file.startsWith("functions/lib/"));
  if (changed.length === 0) return null;
  const tests = new Set(changed.filter((file) => file.startsWith("functions/test/") && TEST.test(file)));
  for (const file of changed.filter((f) => !f.startsWith("functions/test/"))) {
    for (const test of [...importingTests(file, "functions/test"), ...routerTest(file)]) tests.add(test);
  }
  if (tests.size === 0) return { found: [], existing: 0, ran: 0 };
  const list = [...tests];
  const headFailures = mochaFailures(root, list);
  if (headFailures.length === 0) return { found: [], existing: 0, ran: list.length };
  const baseFailures = mochaFailures(baseWorktree(), list.filter((test) => existsSync(join(baseWorktree(), test))));
  const added = newProblems(headFailures, baseFailures);
  const skipped = headFailures.filter((title) => SUITE_SETUP.test(title) && baseFailures.includes(title)).length;
  return { found: added, existing: headFailures.length - added.length - skipped, ran: list.length, skipped };
}

const results = {
  eslint: checkEslint(),
  "typecheck (src)": checkTypes("src"),
  "typecheck (functions)": checkTypes("functions"),
  jest: checkJest(),
  mocha: checkMocha(),
};

let failed = false;
for (const [name, result] of Object.entries(results)) {
  if (!result) continue;
  const ran = result.ran === undefined ? "" : `, ${result.ran} test files`;
  if (result.found.length) {
    failed = true;
    process.stdout.write(`FAIL ${name}: ${result.found.length} new${ran}, ${result.existing} already at base\n`);
    for (const problem of result.found.slice(0, 20)) process.stdout.write(`  ${problem}\n`);
  } else {
    process.stdout.write(`pass ${name}${ran}, ${result.existing} already at base\n`);
  }
  if (result.skipped) {
    process.stdout.write(`skip ${name}: suite setup failed in ${result.skipped} suites at head and base; their tests did not run\n`);
  }
}
if (baseDir) git(["worktree", "remove", "--force", baseDir], root);
process.stdout.write(`log: ${logPath}\n`);
process.exit(failed ? 1 : 0);
