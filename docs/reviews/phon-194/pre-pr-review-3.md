# Pre-PR review: phon#194 pnpm gate (adversarial)

**Branch:** `phon-194-gate` vs `origin/main` (merge-base `e243281`, `Merge pull request #180 from nick-vogel/phon-10-shared-store`)
**Reviewed at:** HEAD `3171867` (`phon#194 pre-PR review 2`), clean working tree at start, 12 files total vs `origin/main`, +700 / -3
**Reviewed against:** `nick-vogel/phon#194` ("Run every check at once with pnpm gate"), `AGENTS.md`, `.claude/rules/testing.md`, and `.claude/rules/public-repository.md`
**Date:** 2026-12-29
**Reviewer:** Gemini Neon (high reasoning effort), adversarial pass

## What was verified and how

| Check                                                                                                                                                                                                | Method                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup: root script tests                                                                                                                                                                             | `pnpm test:scripts`                                                                                                                                                                                                             | Passed (12 test files, 173 / 173 tests, including all 14 tests in `scripts/lib/gate.test.mjs`)                                                                                                                                                                                                                                |
| A1: `run()` log-open error (`ENAMETOOLONG`) combined with async `spawn` `ENOENT` and a live sibling check (`scripts/lib/gate.mjs:54-81`)                                                             | Executed `runChecks` with a 300-char check name running a nonexistent command alongside a live sibling check and an `uncaughtException` listener in `mktemp -d`                                                                 | Held: `runChecks` rejected cleanly with `ENAMETOOLONG`, zero uncaught exceptions fired, and `stopAll(running)` stopped the live sibling (`running.size` 1 -> 0)                                                                                                                                                               |
| A2: `takeTurn()` loopback TCP lock server under client TCP RST and idle open connection (`scripts/lib/gate.mjs:29-39`)                                                                               | Executed `node docs/reviews/phon-194/repro/turn-tcp-probe.mjs` (connects to the listening loopback port and sends `resetAndDestroy()` in Half A, and holds an open TCP connection across `endTurn()` in Half B)                 | Broke (Finding 1, MEDIUM): Half A crashed the gate process with unhandled `Error: read ECONNRESET` (exit 1, bypassing `catch`/`finally` and `stopAll`); Half B hung `endTurn()` past 400 ms until the remote socket closed                                                                                                    |
| A3: `scripts/gate.mjs` signal handling (`SIGTERM` to `scripts/gate.mjs` with a check trapping `SIGTERM` for 400 ms teardown, and `SIGTERM` to `pnpm gate` wrapper) (`scripts/gate.mjs:15-21, 29-35`) | Executed `node docs/reviews/phon-194/repro/sigterm-turn-overlap.mjs` and a `pnpm gate` wrapper `SIGTERM` probe in `mktemp -d`                                                                                                   | Broke (Finding 5, LOW): `pnpm gate` forwarded `SIGTERM` cleanly for default-handling checks, but `scripts/gate.mjs` calls `process.exit(1)` immediately after `stopAll(running)` sends `SIGTERM`, freeing `TURN_PORT` while a check finishing graceful teardown was still alive so a waiting second gate started concurrently |
| A4: CI drift guard `commandsIn()` / `missingFromGate()` against valid YAML workflow additions (`scripts/lib/gate.test.mjs:31-55`)                                                                    | Executed `node docs/reviews/phon-194/repro/ci-drift-bypass.mjs` evaluating the exact `commandsIn` and `missingFromGate` helpers from `scripts/lib/gate.test.mjs` against valid `.github/workflows/ci.yml` mutations             | Broke (Finding 2, MEDIUM): `missingFromGate` returned `[]` (silent pass) for a new job after `check:` or `open-pr:` with an inline comment, trailing space, or quoted job ID, and for a new check chained onto `pnpm install ... && ...`                                                                                      |
| A5: Inherited git discovery variables (`GIT_DIR`, `GIT_WORK_TREE`) during `pnpm gate` (`scripts/lib/gate.mjs:64`, `scripts/gate.mjs:13`)                                                             | Executed `node docs/reviews/phon-194/repro/git-dir-leak.mjs` running a patched copy of `scripts/gate.mjs` on a checkout whose commit holds a forbidden private term while `GIT_DIR`/`GIT_WORK_TREE` point to a clean repository | Broke (Finding 3, MEDIUM): `private commits` checked the other repository and exited 0 (silently passing the private term), whereas without `GIT_DIR` it failed with exit 1; conversely, pointing `GIT_DIR` at a dirty repo caused a clean checkout's `private tree` check to fail with `ENOENT`                              |
| A6: Distinct check names normalizing to the same `.log` filename (`scripts/lib/gate.mjs:94`)                                                                                                         | Executed `node docs/reviews/phon-194/repro/log-name-collision.mjs` calling `runChecks` with `'a b'` and `'a-b'`                                                                                                                 | Broke (Finding 4, LOW): both checks opened `a-b.log` concurrently, clobbering `'a b'`'s output so `== a b` printed `'a-b'`'s stdout instead                                                                                                                                                                                   |
| A7: `runChecks()` edge inputs: empty checks map, silent failing check, and grandchild holding stdout open (`scripts/lib/gate.mjs:54-114`)                                                            | Executed all three cases in `mktemp -d` against `scripts/lib/gate.mjs`                                                                                                                                                          | Held: empty map resolved cleanly (`[]`, `0 checks passed`); silent failure returned `['silentFail']` and printed its header; grandchild holding stdout stayed tracked in `running` and `stopAll(running)` cleared it (`running.size === 0`)                                                                                   |
| A8: 4-way concurrent `takeTurn()` mutual exclusion and invalid port error propagation (`scripts/lib/gate.mjs:29-39`)                                                                                 | Spawned 4 concurrent Node processes calling `takeTurn` on one port, logging `ENTER`/`EXIT`, plus `takeTurn(70000)` in `mktemp -d`                                                                                               | Held: all 4 processes exited 0 with 8 ordered events and peak concurrency `maxActive === 1`; port `70000` rejected cleanly with `ERR_SOCKET_BAD_PORT`                                                                                                                                                                         |
| A9: Full end-to-end `pnpm gate` run on branch HEAD (`scripts/gate.mjs`, `package.json:16`)                                                                                                           | Executed `pnpm gate && git status --porcelain` in the worktree                                                                                                                                                                  | Held: all 7 checks (`lint`, `private commits`, `private tree`, `types`, `scripts`, `app`, `server`) ran concurrently and passed in 134.4 s (exit 0), leaving the working tree clean                                                                                                                                           |
| A10: Test worker counts preserved and 5 s local timeouts lifted (`apps/server/vitest.config.ts:40-42`, `vitest.config.mjs:12-13`)                                                                    | Inspected `git diff e243281 -- apps/server/vitest.config.ts vitest.config.mjs apps/app/jest.config.js apps/app/package.json` and loaded `vitest.config.mjs` at runtime                                                          | Held: `maxWorkers` and `--test-concurrency=2` are unchanged across all packages; resolved `testTimeout` is `30_000` (server) and `60_000` (root scripts)                                                                                                                                                                      |
| A11: `scripts/gate.mjs` mid-run log open failure (`ENAMETOOLONG`) while a sibling check is live (`scripts/gate.mjs:23-35`)                                                                           | Ran a patched copy of `scripts/gate.mjs` (ephemeral port) with one live `sleep` sibling and one 300-char check name in `mktemp -d`                                                                                              | Held: exited 1, printed `gate: ENAMETOOLONG: ...` on stderr, stopped the live sibling (`siblingAlive: false`), and exited without hanging on the turn server                                                                                                                                                                  |
| A12: Public-repository compliance, em-dash scan, and doc accuracy (`README.md:21`, `.claude/rules/testing.md:38-39`, non-review diff)                                                                | Ran `pnpm check:private`, `pnpm check:private --range e243281..HEAD`, and `grep -nE '—                                                                                                                                          | /Users/                                                                                                                                                                                                                                                                                                                       | /home/'`on the non-review diff; verified doc claims against`scripts/gate.mjs`and`scripts/lib/gate.mjs` | Held: 0 private-term/IP findings, 0 em-dashes, 0 home paths, and doc descriptions match the implementation |
| A13: Prose-only runtime angles for `README.md` and `.claude/rules/testing.md`                                                                                                                        | Checked `git grep` for runtime readers of `README.md` and `.claude/rules/testing.md`                                                                                                                                            | Cleared: both are prose documentation/rule files with no runtime code parser, so edge-input, concurrency, and failure-path angles do not apply                                                                                                                                                                                |
| Worktree state                                                                                                                                                                                       | `git status --porcelain`, `git rev-parse HEAD`                                                                                                                                                                                  | Unchanged at `3171867` apart from this doc and `docs/reviews/phon-194/repro/*.mjs`                                                                                                                                                                                                                                            |

**Overall:** End-to-end `pnpm gate` passes all 7 checks in 134.4 s, worker counts stay unchanged, and 5 s timeouts are lifted. The adversarial pass proved 5 breaks by execution: 3 MEDIUM merge blockers (a local TCP probe/RST to the turn port crashes `pnpm gate` uncaught or hangs `endTurn()`; the CI drift test silently misses valid commented/trailing-space/quoted jobs after `open-pr:`/`check:` and checks chained onto `pnpm install`; and `run()` inherits `GIT_DIR`/`GIT_WORK_TREE`, aiming `private tree`/`private commits` at the wrong repository) plus 2 LOW follow-ups (log filename collision on distinct check names and releasing the turn port before `SIGTERM`-trapping children finish exiting).

## Confirmed Issues

### 1. `takeTurn()` loopback TCP lock server crashes uncaught on client RST and hangs `endTurn()` on an open connection — MEDIUM

- **Location:** `scripts/lib/gate.mjs:31-36`
- **Attribution:** Introduced — `scripts/lib/gate.mjs` was added on this branch in `5e6f578` (`phon#194 run every check at once with pnpm gate`) and does not exist on merge-base `e243281`.
- **Real-world trigger:** While `pnpm gate` holds `127.0.0.1:47653` open for ~2 minutes on a developer machine, a local port scanner, IDE auto-port-forwarder (e.g. VS Code / Cursor localhost port discovery), security monitor, or developer probe (`nc` / HTTP check) connects to `127.0.0.1:47653` and either sends TCP RST or keeps the socket open.
  **Evidence** — `scripts/lib/gate.mjs:29-39`:
```js
export async function takeTurn(port, { print, retryMs = 500 }) {
  for (let told = false; ; told = true) {
    const server = createServer()
    const taken = await new Promise((resolve, reject) => {
      server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(true) : reject(error)))
      server.listen({ port, host: '127.0.0.1' }, () => resolve(false))
    })
    if (!taken) return () => new Promise((resolve) => server.close(resolve))
    if (!told) print('gate: another gate runs on this machine, so this one waits for its turn.')
    await new Promise((resolve) => setTimeout(resolve, retryMs))
  }
}
```
**Failure mode** — `createServer()` registers no `'connection'` handler, so Node accepts inbound TCP sockets on `127.0.0.1:47653` and leaves them open with no `'error'` listener. Half A: when a connected client resets the socket (`resetAndDestroy()` / TCP RST), Node emits an unhandled `'error'` event (`Error: read ECONNRESET`) on the accepted `net.Socket`, terminating `scripts/gate.mjs` with exit 1 outside `try/catch/finally` so `stopAll(running)` never runs and all running detached check process groups remain alive as orphans while port `47653` is freed for a waiting gate. Half B: when a connected client stays open, `endTurn()` calls `server.close(resolve)`, which waits indefinitely for active connections to close, hanging `pnpm gate` even after all 7 checks pass. Proved by `node docs/reviews/phon-194/repro/turn-tcp-probe.mjs` (both halves fail).
**Recommended fix** — Attach a connection handler that silences socket errors and destroys every accepted socket immediately:

```diff
--- a/scripts/lib/gate.mjs
+++ b/scripts/lib/gate.mjs
@@ -28,7 +28,10 @@ const seconds = (since) => `${((performance.now() - since) / 1000).toFixed(1)} s
  */
 export async function takeTurn(port, { print, retryMs = 500 }) {
   for (let told = false; ; told = true) {
-    const server = createServer()
+    const server = createServer((socket) => {
+      socket.on('error', () => {})
+      socket.destroy()
+    })
     const taken = await new Promise((resolve, reject) => {
       server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(true) : reject(error)))
       server.listen({ port, host: '127.0.0.1' }, () => resolve(false))
```
**Remediation brief**

- **Design intent:** `takeTurn()` uses a listening TCP socket on `127.0.0.1:<port>` solely as a kernel-owned mutex that the OS releases automatically even on `SIGKILL`. It never speaks a protocol on accepted connections; destroying every accepted socket immediately after attaching a no-op `'error'` listener guarantees neither a TCP reset nor a held socket can crash the gate or block `server.close(resolve)`. Even if a client resets concurrently with `destroy()`, the no-op `'error'` listener prevents an uncaught exception.
- **Full surface:** `scripts/lib/gate.mjs:31` (`takeTurn`); regression test in `scripts/lib/gate.test.mjs` under `describe('two gates on one machine')`. `git grep -n takeTurn` confirms `scripts/gate.mjs:26` and `scripts/lib/gate.test.mjs` are the only callers.
- **Must preserve:** Exclusive `127.0.0.1:<port>` locking (`EADDRINUSE` retry loop), single wait-message print, clean release on `endTurn()`, and immediate lock release when the holder is `SIGKILL`ed. Pinned by `pnpm exec vitest run scripts/lib/gate.test.mjs`.
- **Do not touch:** The `server.once('error', ...)` `EADDRINUSE` detection and `retryMs` loop (`scripts/lib/gate.mjs:33-38`, verified in A8).
- **Proof:** `node docs/reviews/phon-194/repro/turn-tcp-probe.mjs` (currently exits 1 reporting both Half A `ECONNRESET` crash and Half B `endTurn()` hang; must exit 0 after the fix).

### 2. CI drift test silently misses new jobs with comments, trailing spaces, or quotes after `open-pr:`/`check:`, and checks chained onto `pnpm install` — MEDIUM

- **Location:** `scripts/lib/gate.test.mjs:31, 53`
- **Attribution:** Introduced — `scripts/lib/gate.test.mjs` was added on this branch in `5e6f578` (`phon#194 run every check at once with pnpm gate`) and updated in `da3f418` (`phon#194 pre-PR review 1 finding 2: a named or multiline check in CI was not compared with the gate`); does not exist on merge-base `e243281`.
- **Real-world trigger:** A maintainer adds a new CI job at the end of `.github/workflows/ci.yml` (after `check:`) or right after `open-pr:` with an inline `# comment` (matching `ci.yml`'s comment style), trailing space, or quoted key, or chains a check onto an install step (`pnpm install --frozen-lockfile && <check>`).
  **Evidence** — `scripts/lib/gate.test.mjs:30-35, 50-55`:
```js
function commandsIn(workflow) {
  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m)
  const lines = jobs
    .slice(1)
    .filter((job) => !NO_CHECKS.includes(job.slice(0, job.indexOf(':'))))
```
```js
function missingFromGate(workflow) {
  const inGate = Object.values(CHECKS).map((command) => command.join(' '))
  return commandsIn(workflow).filter(
    (command) => !command.startsWith('pnpm install ') && !inGate.includes(command),
  )
}
```
**Failure mode** — First, `split(/^ {2}(?=[\w-]+:$)/m)` requires `$` immediately after `:`. Any valid YAML job header carrying an inline comment (`  audit: # security check`), trailing whitespace (` audit:`), or quotes (`  "audit":`) fails to split and stays inside the preceding job. Because both the first job (`open-pr:`) and the last job (`check:`) of `.github/workflows/ci.yml` are listed in `NO_CHECKS`, the entire new job is filtered out and `missingFromGate()` returns `[]`. Second, `!command.startsWith('pnpm install ')` exempts any compound command starting with `pnpm install `, such as `pnpm install --frozen-lockfile && node new.mjs`, returning `[]`. Both break `nick-vogel/phon#194`'s requirement ("A test fails when CI gains a check the gate does not run"). Proved by `node docs/reviews/phon-194/repro/ci-drift-bypass.mjs` (all 5 cases silently return `[]`).
**Recommended fix** — Allow optional quotes, whitespace, and inline comments on `jobs:` and job header lines, normalize the extracted job ID before checking `NO_CHECKS`, and exempt only standalone `pnpm install` commands containing no shell chaining or substitution metacharacters:

```diff
--- a/scripts/lib/gate.test.mjs
+++ b/scripts/lib/gate.test.mjs
@@ -28,10 +28,14 @@ const NO_CHECKS = ['open-pr', 'check']
 
 /** Each command line a workflow runs, from a step with or without a name, on one line or in a block. */
 function commandsIn(workflow) {
-  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m)
+  const jobs = workflow
+    .slice(workflow.search(/^jobs:\s*(?:#.*)?$/m))
+    .split(/^ {2}(?=['"]?[\w-]+['"]?\s*:(?:\s*(?:#.*)?)?$)/m)
   const lines = jobs
     .slice(1)
-    .filter((job) => !NO_CHECKS.includes(job.slice(0, job.indexOf(':'))))
+    .filter(
+      (job) => !NO_CHECKS.includes(job.slice(0, job.indexOf(':')).trim().replace(/^['"]|['"]$/g, '')),
+    )
     .flatMap((job) => job.split('\n'))
     .filter((line) => !/^\s*(#|$)/.test(line))
   return lines.flatMap((line, i) => {
@@ -49,7 +53,7 @@ function commandsIn(workflow) {
 function missingFromGate(workflow) {
   const inGate = Object.values(CHECKS).map((command) => command.join(' '))
   return commandsIn(workflow).filter(
-    (command) => !command.startsWith('pnpm install ') && !inGate.includes(command),
+    (command) => !/^pnpm install(?:\s+[^&|;`$()\n]+)?$/.test(command) && !inGate.includes(command),
   )
 }
```
**Remediation brief**

- **Design intent:** `commandsIn()` and `missingFromGate()` guard `.github/workflows/ci.yml` against drifting ahead of `CHECKS` in `scripts/lib/gate.mjs`. Every job other than `NO_CHECKS` (`open-pr`, `check`) must be split out regardless of inline YAML comments, trailing whitespace, or quoted keys, and only pure `pnpm install` invocations (never chained shell commands) may be skipped. If a future workflow adds a `pnpm install` flag using shell metacharacters, the test will fail loudly rather than silently bypassing a check.
- **Full surface:** `scripts/lib/gate.test.mjs:31-55` (`commandsIn`, `missingFromGate`) and the `it.each` cases at `scripts/lib/gate.test.mjs:66-78` (add cases for a commented/trailing-space/quoted job after `check:` and a check chained onto `pnpm install`). No other file defines or imports `commandsIn` or `missingFromGate`.
- **Must preserve:** All existing `.github/workflows/ci.yml` install commands (`pnpm install --frozen-lockfile`, `pnpm install --frozen-lockfile --filter '@phon/app...'`, `pnpm install --frozen-lockfile --filter '@phon/server...'`) still pass, `open-pr` and `check` remain excluded, and all 5 existing `it.each` shapes still fail as expected. Pinned by `pnpm exec vitest run scripts/lib/gate.test.mjs`.
- **Do not touch:** `CHECKS` in `scripts/lib/gate.mjs:9-17` (it already matches current `.github/workflows/ci.yml`).
- **Proof:** `node docs/reviews/phon-194/repro/ci-drift-bypass.mjs` (currently exits 1 with all 5 cases bypassed; must exit 0 after the fix).

### 3. `run()` inherits git discovery variables (`GIT_DIR`, `GIT_WORK_TREE`), aiming `private tree` and `private commits` at the wrong repository — MEDIUM

- **Location:** `scripts/lib/gate.mjs:64`
- **Attribution:** Introduced — `scripts/lib/gate.mjs` was added on this branch in `5e6f578` (`phon#194 run every check at once with pnpm gate`), whereas `envWithoutGitDiscovery()` already existed on merge-base `e243281` in `scripts/lib/repo-root.mjs:44`.
- **Real-world trigger:** MEDIUM, capped on attainability (upgrade to HIGH if any git hook or wrapper exports `GIT_DIR` across checkouts): invoking `pnpm gate` or `node <checkout>/scripts/gate.mjs` from a git hook (`pre-commit` / `pre-push`) or shell/automation that exports `GIT_DIR` / `GIT_WORK_TREE` (the exact hazard documented in `scripts/lib/repo-root.mjs:35-43`).
  **Evidence** — `scripts/lib/gate.mjs:62-65`:
```js
    try {
      // A group of its own, so that stopping the gate stops what `pnpm` started too.
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
      running.add(child)
```
**Failure mode** — `scripts/gate.mjs:13` calls `runFromRepoRoot()` (`process.chdir(REPO_ROOT)`) so the gate checks its own checkout, but `run()` spawns every check with inherited `process.env`. Because `GIT_DIR` and `GIT_WORK_TREE` override `cwd` for git, `pnpm check:private` (`private tree`) and `pnpm check:private --range origin/main..HEAD` (`private commits`) query whatever repository `GIT_DIR` names instead of `REPO_ROOT`. When `GIT_DIR` points to a clean repository while this checkout's commits hold a forbidden private term, `private commits` exits 0 and silently passes the leak; when `GIT_DIR` points to a different repository with different tracked files, `private tree` crashes with `ENOENT`. Proved by `node docs/reviews/phon-194/repro/git-dir-leak.mjs` (`gate exited 0` despite the checkout's commit containing a private term).
**Recommended fix** — Import `envWithoutGitDiscovery` from `./repo-root.mjs` and pass it as `env` in `run()`:

```diff
--- a/scripts/lib/gate.mjs
+++ b/scripts/lib/gate.mjs
@@ -4,6 +4,7 @@ import { createServer } from 'node:net'
 import { tmpdir } from 'node:os'
 import { join } from 'node:path'
 import { finished } from 'node:stream/promises'
+import { envWithoutGitDiscovery } from './repo-root.mjs'
 
 /** Every check, by name. `gate.test.mjs` holds this to what CI runs. */
 export const CHECKS = {
@@ -61,7 +62,11 @@ async function run([command, ...args], file, running) {
     }
     try {
       // A group of its own, so that stopping the gate stops what `pnpm` started too.
-      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
+      const child = spawn(command, args, {
+        stdio: ['ignore', 'pipe', 'pipe'],
+        detached: true,
+        env: envWithoutGitDiscovery(),
+      })
       running.add(child)
       child.stdout.pipe(log, { end: false })
       child.stderr.pipe(log, { end: false })
```
**Remediation brief**

- **Design intent:** `scripts/lib/repo-root.mjs:33-55` defines the repo-wide contract that `process.chdir(REPO_ROOT)` alone is insufficient when spawning git subprocesses because `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, and `GIT_OBJECT_DIRECTORY` override `cwd`. Stripping those five variables in `run()` ensures `private tree`, `private commits`, and `lint` always inspect `REPO_ROOT` while preserving all other environment variables (`PATH`, `TMPDIR`, `PRIVATE_TERMS_FILE`, `HOME`, `CI`). Note: if invoked inside a `git commit --only` hook of the same repo, stripping `GIT_INDEX_FILE` reads the repo's main index rather than the transient partial-commit index, which matches `pnpm gate`'s contract of checking the tree and commits of `REPO_ROOT`.
- **Full surface:** `scripts/lib/gate.mjs:1-8, 64`; regression test in `scripts/lib/gate.test.mjs`. `scripts/lib/repo-root.mjs:44` already exports `envWithoutGitDiscovery` (used by `scripts/lib/scratch-repo.mjs:8, 21, 37`).
- **Must preserve:** Passing `TMPDIR`, `PRIVATE_TERMS_FILE`, `PATH`, and `NODE_OPTIONS` through to spawned checks (required by `scripts/lib/gate.test.mjs`'s `vi.stubEnv('TMPDIR', dir)` and `pnpm check:private`). Pinned by `pnpm exec vitest run scripts/lib/gate.test.mjs` and `pnpm gate`.
- **Do not touch:** `scripts/check-private-terms.mjs` (intentionally checks the caller's checkout per `scripts/lib/repo-root.test.mjs:19-33`).
- **Proof:** `node docs/reviews/phon-194/repro/git-dir-leak.mjs` (currently exits 1 because the gate exits 0 on a leaky checkout when `GIT_DIR` points elsewhere; must exit 0 after the fix).

### 4. `runChecks()` maps distinct check names with the same normalized slug to one `.log` file — LOW

- **Location:** `scripts/lib/gate.mjs:92-95`
- **Attribution:** Introduced — `scripts/lib/gate.mjs` was added on this branch in `5e6f578` (`phon#194 run every check at once with pnpm gate`).
- **Real-world trigger:** No current user path through `pnpm gate`, because the 7 keys in `CHECKS` (`lint`, `types`, `private tree`, `private commits`, `scripts`, `server`, `app`) normalize to distinct filenames; capped at LOW (upgrade to MEDIUM if a future `CHECKS` entry or `runChecks` caller adds two names differing only in punctuation/spaces, e.g. `'private tree'` and `'private-tree'`).
  **Evidence** — `scripts/lib/gate.mjs:92-96`:
```js
  const results = await Promise.all(
    Object.entries(checks).map(async ([name, command]) => {
      const file = join(logs, `${name.replaceAll(/\W+/g, '-')}.log`)
      const passed = await run(command, file, running)
      print(`${passed ? 'ok  ' : 'FAIL'} ${name.padEnd(width)} ${seconds(start)}`)
```
**Failure mode** — `name.replaceAll(/\W+/g, '-')` maps `'a b'` and `'a-b'` to the same path `a-b.log`. Both checks open `a-b.log` concurrently with `createWriteStream(file)` (truncating/overwriting each other), and on failure `runChecks` prints `'a-b'`'s output under `== a b`, losing `'a b'`'s real failure output. Proved by `node docs/reviews/phon-194/repro/log-name-collision.mjs`.
**Recommended fix** — Prefix each log file with its entry index so distinct keys in `checks` never collide while keeping filenames readable and preserving `ENAMETOOLONG` on overly long names:

```diff
--- a/scripts/lib/gate.mjs
+++ b/scripts/lib/gate.mjs
@@ -90,8 +90,8 @@ export async function runChecks(checks, { print, running = new Set() }) {
   const logs = mkdtempSync(join(tmpdir(), 'phon-gate-'))
   const width = Math.max(...Object.keys(checks).map((name) => name.length))
   const results = await Promise.all(
-    Object.entries(checks).map(async ([name, command]) => {
-      const file = join(logs, `${name.replaceAll(/\W+/g, '-')}.log`)
+    Object.entries(checks).map(async ([name, command], index) => {
+      const file = join(logs, `${index}-${name.replaceAll(/\W+/g, '-')}.log`)
       const passed = await run(command, file, running)
       print(`${passed ? 'ok  ' : 'FAIL'} ${name.padEnd(width)} ${seconds(start)}`)
       return { name, passed, file }
```
**Remediation brief**

- **Design intent:** Every entry in `checks` owns an isolated log file inside the per-run temp directory so parallel check outputs cannot corrupt one another. Including the 0-based `Object.entries` index guarantees uniqueness across all distinct keys without changing how callers discover the log path (from the `(all of it: <file>)` line).
- **Full surface:** `scripts/lib/gate.mjs:93-94` (`runChecks`); regression test in `scripts/lib/gate.test.mjs`. `git grep -n runChecks` confirms `scripts/gate.mjs:27` and `scripts/lib/gate.test.mjs` are the only callers.
- **Must preserve:** Existing `scripts/lib/gate.test.mjs` tests, including the `(all of it: <file>)` output format and the `ENAMETOOLONG` rejection test (`'a'.repeat(300)` still exceeds the 255-byte filename limit). Pinned by `pnpm exec vitest run scripts/lib/gate.test.mjs`.
- **Do not touch:** `SHOWN_LINES` tail truncation (`scripts/lib/gate.mjs:100-104`).
- **Proof:** `node docs/reviews/phon-194/repro/log-name-collision.mjs` (currently exits 1 with both checks sharing `a-b.log` and `UNIQUE_FROM_A_SPACE_B` lost; must exit 0 after the fix).

### 5. `scripts/gate.mjs` frees `TURN_PORT` before stopped children finish exiting on `SIGINT`/`SIGTERM`/`SIGHUP` or `catch` — LOW

- **Location:** `scripts/gate.mjs:15-21, 29-35`
- **Attribution:** Introduced — `scripts/gate.mjs` was added on this branch in `5e6f578` (`phon#194 run every check at once with pnpm gate`) and its `catch`/`finally` block was updated in `a825bad` (`phon#194 pre-PR review 1 finding 1: a gate that could not start its checks kept its turn`).
- **Real-world trigger:** An operator or agent cancels a running `pnpm gate` with `SIGINT`/`SIGTERM` while a second worktree's `pnpm gate` is waiting for its turn, and one of the cancelled checks (such as Vitest/Miniflare or Jest) traps `SIGTERM` to flush/tear down before exiting.
  **Evidence** — `scripts/gate.mjs:15-21, 29-35`:
```js
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopAll(running)
    console.error(`gate: stopped by ${signal}, so nothing passed`)
    process.exit(1)
  })
}
```
```js
} catch (error) {
  console.error(`gate: ${messageOf(error)}`)
  process.exitCode = 1
  stopAll(running)
} finally {
  await endTurn?.()
}
```
**Failure mode** — `stopAll(running)` sends `SIGTERM` asynchronously and returns immediately. On `SIGINT`/`SIGTERM`/`SIGHUP`, `process.exit(1)` releases `TURN_PORT` at once while child checks still executing `SIGTERM` cleanup are alive; similarly, in `catch`/`finally`, `await endTurn?.()` closes the turn server immediately after `stopAll(running)` without waiting for `running` to drain. A waiting second gate starts its full set of checks while the cancelled gate's workers are still running, causing transient CPU/disk overlap (never a false pass or stuck lock). Proved by `node docs/reviews/phon-194/repro/sigterm-turn-overlap.mjs`.
**Recommended fix** — Add a bounded drain helper (`stopAndWait`) in `scripts/lib/gate.mjs` (or `scripts/gate.mjs`) that sends `SIGTERM`, waits briefly (e.g. up to 2 s) for `running` to empty, and escalates any remaining process groups to `SIGKILL` before freeing `TURN_PORT` / exiting 1, guarding against re-entrant signals:

```diff
--- a/scripts/lib/gate.mjs
+++ b/scripts/lib/gate.mjs
@@ -40,12 +40,26 @@ export async function takeTurn(port, { print, retryMs = 500 }) {
 }
 
 /** Stops the checks that still run, with everything they started. */
-export function stopAll(running) {
+export function stopAll(running, signal = 'SIGTERM') {
   for (const { pid } of running) {
     try {
-      process.kill(-pid, 'SIGTERM')
+      process.kill(-pid, signal)
     } catch {
       // It ended by itself, or never started.
     }
   }
 }
+
+export async function drainAll(running, { graceMs = 2000 } = {}) {
+  stopAll(running, 'SIGTERM')
+  if (running.size === 0) return
+  const deadline = performance.now() + graceMs
+  while (running.size > 0 && performance.now() < deadline) {
+    await new Promise((resolve) => setTimeout(resolve, 25))
+  }
+  if (running.size > 0) {
+    stopAll(running, 'SIGKILL')
+    await new Promise((resolve) => setTimeout(resolve, 50))
+  }
+}
```
And in `scripts/gate.mjs`, call `await drainAll(running)` inside a once-guarded async signal handler before `await endTurn?.()` and `process.exit(1)`, and inside `catch` before `finally { await endTurn?.() }`.
**Remediation brief**

- **Design intent:** Cancelling a gate with `SIGINT`/`SIGTERM`/`SIGHUP` (or failing in `catch`) should let normal child teardown finish before handing `TURN_PORT` to a waiting gate, while bounding the wait (`graceMs = 2000`) and escalating to `SIGKILL` so a wedged child that ignores `SIGTERM` can never hang Ctrl-C or block the next gate. If a second signal arrives while draining, escalate to `SIGKILL` and exit 1 immediately so repeated Ctrl-C stays responsive. If `endTurn?.()` itself fails during shutdown, ignore its error so `process.exit(1)` still runs.
- **Full surface:** `scripts/lib/gate.mjs:43-51` (`stopAll`, new `drainAll`) and `scripts/gate.mjs:7, 15-35` (signal handler and `catch` block); regression test in `scripts/lib/gate.test.mjs`.
- **Must preserve:** `stopAll(running)` synchronous signature and behavior (called by `scripts/lib/gate.test.mjs:118, 141`), exit status 1 and `gate: stopped by <SIGNAL>, so nothing passed` message on signals, and immediate port release when the gate itself is `SIGKILL`ed. Pinned by `pnpm exec vitest run scripts/lib/gate.test.mjs`.
- **Do not touch:** `detached: true` process-group spawning in `scripts/lib/gate.mjs:64` (required so `process.kill(-pid, ...)` stops grandchildren started by `pnpm`, verified in `scripts/lib/gate.test.mjs:134-145`).
- **Proof:** `node docs/reviews/phon-194/repro/sigterm-turn-overlap.mjs` (currently exits 1 because the second gate acquires `TURN_PORT` while the first gate's child is still alive; must exit 0 after the fix).

## Reviewed and Dismissed

- held: A1 (`scripts/lib/gate.mjs:54-81`) ran `runChecks` with a 300-char check name (`ENAMETOOLONG`) running a nonexistent binary (`ENOENT`) beside a live sibling check; `runChecks` rejected cleanly with `ENAMETOOLONG`, no uncaught exception fired, and `stopAll(running)` stopped the sibling cleanly.
- held: A7 (`scripts/lib/gate.mjs:54-114`) tested `runChecks({}, { print })`, a silent failing check (0 bytes output), and a check whose grandchild kept stdout open after the parent exited 0; all three behaved cleanly and `stopAll(running)` cleared the grandchild from `running`.
- held: A8 (`scripts/lib/gate.mjs:29-39`) ran 4 concurrent Node processes competing via `takeTurn` on one port plus invalid port `70000`; all 4 processes exited 0 with strict mutual exclusion (`maxActive === 1`) and port `70000` rejected with `ERR_SOCKET_BAD_PORT`.
- held: A9 (`scripts/gate.mjs`, `package.json:16`) executed full `pnpm gate` on branch HEAD; all 7 checks (`lint`, `private commits`, `private tree`, `types`, `scripts`, `app`, `server`) ran concurrently and passed in 134.4 s with exit 0 and a clean working tree afterwards.
- held: A10 (`apps/server/vitest.config.ts:40-42`, `vitest.config.mjs:12-13`) verified against merge-base `e243281` that `maxWorkers` and `--test-concurrency=2` did not change in any package and resolved `testTimeout` is `30_000` (server) and `60_000` (root scripts), removing the 5 s local timeout.
- held: A11 (`scripts/gate.mjs:23-35`) executed a copy of `scripts/gate.mjs` with a live sibling check and a 300-char check name (`ENAMETOOLONG`); the process exited 1 with the error on stderr, stopped the live sibling, and freed its turn without hanging.
- held: A12 (`README.md:21`, `.claude/rules/testing.md:38-39`, non-review diff) ran `pnpm check:private` on the tree and `e243281..HEAD` (0 issues), scanned the non-review diff for em-dashes and home paths (0 matches), and verified doc claims match `scripts/gate.mjs` and `scripts/lib/gate.mjs`.
- cleared: A13 (`README.md:21`, `.claude/rules/testing.md:38-39`), `git grep` confirms neither file has a runtime code reader, so edge-input, concurrency, and failure-path angles do not apply.

## Verdict

Not ready to merge: 3 MEDIUM merge blockers (Findings 1, 2, and 3) and 2 LOW follow-ups (Findings 4 and 5). Fix Findings 1, 2, and 3 before merging; Findings 4 and 5 can follow up or be folded in.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                                     | Proof                                                                                                           | Comments added | Verify verdict               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------- |
| 1 (MEDIUM) | `9d9d361` phon#194 pre-PR review 3 finding 1: a visitor on the gate's port ended the gate or kept it from ending           | red to green: `node docs/reviews/phon-194/repro/turn-tcp-probe.mjs`, and a test that connects, stays and resets | 2              | fixed                        |
| 2 (MEDIUM) | `e395d5e` phon#194 pre-PR review 3 finding 2: a check in a new CI job, or after an install, was not compared with the gate | red to green: `node docs/reviews/phon-194/repro/ci-drift-bypass.mjs`, and 6 tests                               | 2              | fixed                        |
| 3 (MEDIUM) | `7867823` phon#194 pre-PR review 3 finding 3: git variables of another repository aimed the privacy checks at it           | red to green: `node docs/reviews/phon-194/repro/git-dir-leak.mjs`, and a test                                   | 0              | fixed                        |
| 4 (LOW)    | not fixed                                                                                                                  |                                                                                                                 |                | deferred, for the end report |
| 5 (LOW)    | not fixed                                                                                                                  |                                                                                                                 |                | deferred, for the end report |

## Approach decisions

- Any key two spaces deep under `jobs:` starts a job, whatever its line holds, instead of a list of the forms a job's line can take (finding 2). An install is skipped only when its whole command is options. Everything else shows up as a missing check.
