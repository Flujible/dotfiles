---
name: validate-in-browser
description: Validate code changes in the local app through the browser, recording met or not met with a screenshot for each acceptance criterion, testing-notes test and reproduction step. Use when asked to test, check, verify or validate work in the browser, from any checkout or worktree.
---

# Validate in browser

The **checkout** is the folder holding the code under test: a worktree, or the main checkout. Read it from the request; when none is named, use the current working folder. Write results to the **evidence folder**: `.scratch/<KEY>/evidence/` in the main checkout for a ticket, otherwise `.scratch/browser-checks/<branch>/`.

## 1. List what to check

Collect every acceptance criterion (spec, Jira ticket), every testing-notes test, and every QA problem's reproduction steps. With no written criteria, derive them from the diff against `origin/staging` and show the list before starting.

Done when every item to check is listed.

## 2. Take the browser

`mkdir .scratch/browser.lock` in the main checkout must succeed. When the folder exists, another check holds the browser: wait and retry each minute.

Done when the lock is yours.

## 3. Serve the checkout

The backend's CORS (`functions/cors_options.js`) accepts the app only from `localhost:3000` or `localhost:5000`, so the app needs port 3000. Check each port with `lsof -nP -iTCP:<port> -sTCP:LISTEN`:

- Backend, port 5001: reuse a listening backend when `git -C <checkout> diff --quiet origin/staging -- functions` passes. Otherwise run `yarn serve` in `<checkout>/functions/`, asking the user to stop whatever holds 5001.
- App, port 3000: when taken, ask the user to stop that process. Then run `HTTPS=false BROWSER=none yarn start` in the checkout.

Run each server in the background with `required_permissions: ["all"]`. A backend that times out loading functions while the app compiles needs one restart.

Done when both servers respond.

## 4. Walk the checks

Log in with `local-browser-login`, using `--base-url http://localhost:3000`, and drive the `cursor-ide-browser` tools from there. Log in again whenever the login page appears; when login still fails after that skill's troubleshooting, release everything (step 5) and report it as blocked.

For each item, record in `<evidence folder>/validation.md`: met or not met, the steps taken, and a screenshot saved to the evidence folder. When staging has no data for a case, simulate it in the page (for example, rewrite an API response) and mark the result as simulated. When an observation contradicts a testing-notes test, record what you saw and flag the note.

Done when every item has a recorded result.

## 5. Release

Stop the servers you started, `rmdir .scratch/browser.lock`, and unlock the browser tab with `browser_lock`. When the user stopped a process for you, tell them its port is free again.

Done when the lock folder is gone and no server you started is listening.

## Report

Lead with not-met items and flagged testing notes, each with its screenshot embedded; then one line per met item.
