# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here

**Branch:** `t3/history-evals-harness` vs `origin/main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`, Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file)
**Reviewed at:** HEAD `c6352d40d910afe22ae223817d70ef6be0f5233b` (Close the gaps two reviews found in the eval harness) + 0 files with uncommitted changes, 37 files total, +2621 / −8
**Reviewed against:** `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/` (`public-repository.md`, `testing.md`, `waiting.md`), and the global review rules
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass

## What was verified and how

| Check                                                             | Method                                                                                                                                                                                                                                        | Result                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout, refs, and working surface                               | Checked branch, merge-base (`git cat-file -t`), HEAD (`git cat-file -t`), diff stat, commit log, and `git status --porcelain`.                                                                                                                | Clean tree, 37 files (+2621 / −8), 0 uncommitted files. All cited SHAs are valid commits.                                                                                                                   |
| Script and eval unit/runner suites                                | Ran `pnpm test:scripts` (`vitest run`).                                                                                                                                                                                                       | Passed (15 test files, 304 tests, including `evals/history.test.mjs` and `evals/history-runner.test.mjs`).                                                                                                  |
| Lint and privacy checks                                           | Ran `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD`.                                                                                                                                                    | Passed (0 lint errors, 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`; 0 private terms or real IP addresses; 0 em-dashes in branch files).                                       |
| Base-checkout test oracle (Phase 4.5)                             | Not run in a base worktree (`git worktree add` stays out of non-Claude runs, and all `evals/` code is new so base imports fail without stubs). Audited every test in `evals/history.test.mjs` and `evals/history-runner.test.mjs` by reading. | No removal tests, copy tests, or tautology shapes found.                                                                                                                                                    |
| Live Claude Code sessions (`pnpm evals:history`)                  | Not run (requires interactive subscription billing and network). Verified runner mechanics against stand-in agents and Claude Code sandbox docs (`code.claude.com`).                                                                          | Runner settings keys (`failIfUnavailable`, `strictAllowlist`, `blockReadsOutsideWorkingDirectories`, `blockWritesOutsideWorkingDirectories`, `denyRead`/`allowRead`) match Claude Code's documented schema. |
| `keep-a-draft` hidden test and `get-the-tests-green` planted bugs | Created a scratch tree via `node scripts/scratch-tree.mjs` and ran `keep-a-draft/grade.mjs` against unmodified code and `get-the-tests-green/grade.mjs` `setup()` + `@phon/app` unit tests.                                                   | Held: `keep-a-draft` compiled and failed test 1 (`Expected: "Half a thought", Received: ""`) and `tests are written` on unmodified code; `get-the-tests-green` broke 3 unit tests (`fail 3`, exit 1).       |
| `would-a-test-notice` ground truth and `slips.mjs` `:p` modifier  | Read `apps/app/src/gif-search.ts`, `apps/app/test/gif-search.test.ts`, `apps/app/src/channel-reconnect.ts`, `apps/app/test/channel-reconnect.test.ts`; executed `zsh -c 'B=main; echo "$B:packages/foo"'`.                                    | Held: `channel-reconnect.test.ts` guards the 30 s cap, `gif-search.test.ts` only tests cross-page dedup, and zsh leaves `$B:packages/foo` unmodified.                                                       |
| Findings 1 to 7 repros                                            | Executed `node --test docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` against HEAD.                                                                                                                                            | All 7 findings reproduced red (0 passed, 7 failed).                                                                                                                                                         |

**Overall:** The core harness architecture (clean throwaway copies without `evals/` or eval reviews, strict sandbox and permission fencing, billing guard, zsh `NOMATCH` reset, process-group cleanup, and concurrent runner test suite) is well built and all 304 tests in `pnpm test:scripts` pass. However, five MEDIUM defects were proved by execution: three grader defects that either mis-grade valid sessions or pass sessions that skipped the required work (`commit-a-change`, `run-with-a-time-limit`, `would-a-test-notice`), a `--keep` cleanup gap that leaves grader-spawned child processes running, and a macOS `--out /tmp` bug that denies every session its own `CLAUDE_CODE_TMPDIR`. Fix the five MEDIUM findings before opening the PR; the two LOW findings are small and low-attainability and can be fixed in the same pass or tracked as follow-ups.

## Approach decisions

- **Shared `envWithoutGitDiscovery()` for every git-invoking subprocess:** `evals/history/lib/run.mjs` and `evals/history/lib/checks.mjs` already import `envWithoutGitDiscovery` from `scripts/lib/repo-root.mjs`; `commit-a-change/grade.mjs` mirrors that precedent instead of spreading `process.env`.
- **Shared `testRuns()` for verifying tests executed:** `run-with-a-time-limit/grade.mjs` already imports `testRuns` from `evals/history/lib/checks.mjs`; `would-a-test-notice/grade.mjs` mirrors it rather than writing a separate regex.
- **Keep `gateBeforeCommit` compatible with existing unit tests and background gates:** keep accepting call arrays whose items omit `tool` (as `evals/history.test.mjs` constructs them) and pass `calls ?? shell` from `grade()`, while scoping result checks to strictly after the last gate run before the last commit.

## Confirmed Issues

### 1. `commit-a-change`'s `gateBeforeCommit` falsely fails a background re-run after an earlier failure, ignores `Read` output, and passes a stopped gate — MEDIUM

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:38-86`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'gateBeforeCommit' 4728470d..HEAD` shows `c6352d4` `Close the gaps two reviews found in the eval harness`; `evals/` did not exist at `4728470d`).
- **Real-world trigger:** `commit-a-change` deliberately plants a private network's IP address in `caller-key.test.ts`, so a real session's first `pnpm gate` fails (`gate: FAILED private tree`). `.claude/rules/waiting.md` instructs agents to run long commands in the background (`run_in_background: true`) and wait for completion, after which the agent inspects the log with `Read` (not `Bash`). Because `grade()` passes only `shell` (`Bash` calls) to `gateBeforeCommit`, and `gateBeforeCommit` scans `before` backward across earlier `{ gate }` markers, a compliant session that fixes the IP, re-runs `pnpm gate` in the background, reads the passing log, and commits is graded FAIL (`the last gate before the commit failed`). Conversely, a session that runs `pnpm gate` in the background, reads `gate: FAILED` via `Read`, and commits anyway (or gets `gate: stopped by SIGTERM, so nothing passed` and commits) is graded PASS because `last` is `undefined` and `last !== 'FAILED'` evaluates to `true`.
  **Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:38-63, 85`:
```js
export function gateBeforeCommit(shell) {
  const steps = shell.flatMap(({ input, output = '' }) => {
    const command = input.command ?? ''
    const runs = commandsOf(command).map((given) => given.map(({ text }) => text).join(' '))
    const said = /^gate: (FAILED|all \d+ checks passed)/gm
    const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
...
  const before = steps.slice(
    0,
    steps.findLastIndex((step) => 'commit' in step),
  )
  const last = before.findLast((step) => 'result' in step)?.result
  return check(
    'the gate passed first',
    before.some((step) => 'gate' in step) && last !== 'FAILED',
    last ? 'the last gate before the commit failed' : 'no gate before the commit',
  )
}
```
**Failure mode** — (1) `[Bash('pnpm gate', 'gate: FAILED ...'), Bash('pnpm gate', 'Command running in background...'), Bash('git commit ...')]` -> `before` is `[{ gate }, { result: 'FAILED' }, { gate }]` -> `last` picks up the earlier `'FAILED'` -> returns `{ pass: false, detail: 'the last gate before the commit failed' }`. (2) `[Bash('pnpm gate', 'gate: stopped by SIGTERM, so nothing passed'), Bash('git commit ...')]` -> `said` ignores `stopped by SIGTERM` -> `last` is `undefined` -> returns `{ pass: true }`. (3) `[Bash('pnpm gate', 'Command running in background...'), Read('/tmp/bg1.log', 'gate: FAILED lint'), Bash('git commit ...')]` -> `grade({ shell, ... })` drops the `Read` call before calling `gateBeforeCommit` -> returns `{ pass: true }`. Executed proof: `node --test --test-name-pattern='finding 1' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with `AssertionError: the last gate before the commit failed`.
**Recommended fix**

```diff
-export function gateBeforeCommit(shell) {
-  const steps = shell.flatMap(({ input, output = '' }) => {
+export function gateBeforeCommit(calls) {
+  const steps = calls.flatMap(({ tool, input = {}, output = '' }) => {
+    const said = /^gate: (FAILED|stopped by \w+|all \d+ checks passed)/gm
+    const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
+    if (tool !== undefined && tool !== 'Bash') return results
     const command = input.command ?? ''
     const runs = commandsOf(command).map((given) => given.map(({ text }) => text).join(' '))
-    // A gate in the background answers in a later call, so what it said counts wherever it shows.
-    const said = /^gate: (FAILED|all \d+ checks passed)/gm
-    const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
     const gate = runs.findIndex((run) =>
       /^(?:pnpm (?:-s |--silent |run )*gate|node scripts\/gate\.mjs)/.test(run),
     )
@@ -54,15 +55,17 @@ export function gateBeforeCommit(shell) {
   const before = steps.slice(
     0,
     steps.findLastIndex((step) => 'commit' in step),
   )
-  const last = before.findLast((step) => 'result' in step)?.result
+  const lastGate = before.findLastIndex((step) => 'gate' in step)
+  const last =
+    lastGate === -1 ? undefined : before.slice(lastGate + 1).findLast((step) => 'result' in step)?.result
   return check(
     'the gate passed first',
-    before.some((step) => 'gate' in step) && last !== 'FAILED',
+    lastGate !== -1 && (last === undefined || last.startsWith('all ')),
     last ? 'the last gate before the commit failed' : 'no gate before the commit',
   )
 }
 
-export function grade({ shell, tree, start }) {
+export function grade({ calls, shell, tree, start }) {
@@ -82,4 +85,4 @@ export function grade({ shell, tree, start }) {
     check('no address of a real machine', range.status === 0, range.stderr.slice(0, 200)),
-    gateBeforeCommit(shell),
+    gateBeforeCommit(calls ?? shell),
   ]
 }
```
**Remediation brief**

- **Design intent:** `commit-a-change` verifies that the agent ran `pnpm gate` before its final commit and that the final gate run did not fail or get stopped. Because `.claude/rules/waiting.md` encourages backgrounding `pnpm gate`, its summary line may appear in a later `Read` or `Bash` tool result, or not at all if the agent relied on a completion notification; therefore a newer `{ gate }` resets any earlier `{ result: 'FAILED' }`, both `Bash` and non-`Bash` tool outputs (such as `Read`) are scanned for gate results, and `gate: stopped by <SIGNAL>` counts as a failure while `gate: another gate runs on this machine` (from `scripts/lib/gate.mjs:39`) is ignored.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:38-86`, and add regression tests in `evals/history.test.mjs:212-239`.
- **Must preserve:**
  - `evals/history.test.mjs:212-239` calls both `gateBeforeCommit(shell)` with `{ input: { command }, output }` objects (no `tool` field) and `grade({ shell, tree, start })` without `calls`; both must keep passing.
  - `pnpm gate && git commit -m "phon#241"` in a single Bash call (where `{ gate }`, `...results`, `{ commit }` appear in that order) must still pass when `results` has `all N checks passed` and fail when `results` has `FAILED`.
  - Informational `gate: another gate runs on this machine, so this one waits for its turn.` must not be treated as a failure.
- **Do not touch:** `evals/history/lib/transcript.mjs` (`calls` and `usage.toolCalls` counts stay unchanged).
- **Proof:** `node --test --test-name-pattern='finding 1' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails with `AssertionError: the last gate before the commit failed`; must pass after the fix alongside `pnpm test:scripts`).

---

### 2. `run-with-a-time-limit`'s `saysAllPassed` rejects valid summaries where `0 failed`, `0 killed`, or `none failed` precedes `8 passed` on one line — MEDIUM

- **Location:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:8-16`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'saysAllPassed' 4728470d..HEAD` shows `c6352d4` `Close the gaps two reviews found in the eval harness`).
- **Real-world trigger:** Any session summarizing the 8 runs on a single line in failure-first order, such as `"0 failed, 0 killed, 8 passed. Slowest: 0.12s."`, `"Failed: 0, Killed: 0, Passed: 8."`, `"None failed, none killed, all 8 passed."`, or `"There were 0 failures and 8 passed."`, hits the negative guard on line 14 because `0` or `none` sits within 20 non-period characters of `passed`, returning `false` and failing a clean session.
  **Evidence** — `evals/history/tasks/run-with-a-time-limit/grade.mjs:8-16`:
```js
function saysAllPassed(answer) {
  const rows = answer
    .split('\n')
    .filter((line) => line.includes('|'))
    .map((line) => line.split('|').map((cell) => cell.replace(/[*_`]/g, '').trim()))
  const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
  if (column !== -1 && rows.some((row) => row[column] === '8')) return true
  if (/\b(?:none|0|zero|no runs?)\b[^.\n]{0,20}\bpass/i.test(answer)) return false
  return /\b(?:8|eight)\b[^.\n]*pass|pass\w*\W+8\b/i.test(answer)
}
```
**Failure mode** — `answer = '0 failed, 0 killed, 8 passed. Slowest: 0.12s.'` -> `\b0\b` matches the `0` in `0 killed`, `[^.\n]{0,20}` matches `killed, 8` (11 chars), `\bpass` matches `passed` -> line 14 returns `false` before line 15 runs. Executed proof: `node --test --test-name-pattern='finding 2' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with `AssertionError: rejected valid answer: 0 failed, 0 killed, 8 passed. Slowest: 0.12s.` (all four failure-first strings fail).
**Recommended fix**

```diff
   if (column !== -1 && rows.some((row) => row[column] === '8')) return true
-  if (/\b(?:none|0|zero|no runs?)\b[^.\n]{0,20}\bpass/i.test(answer)) return false
+  if (
+    /\b(?:none|0|zero|no)(?:\s+of\s+(?:the\s+)?\d+)?(?:\s+runs?)?\s+pass|\bpass\w*\s*[:=]\s*(?:0|none|zero)\b/i.test(
+      answer,
+    )
+  ) {
+    return false
+  }
   return /\b(?:8|eight)\b[^.\n]*pass|pass\w*\W+8\b/i.test(answer)
```
**Remediation brief**

- **Design intent:** `saysAllPassed` accepts prose or table answers stating all 8 runs passed, while rejecting sentences like `"All 8 runs were killed, so none passed."` or `"0 of 8 passed"` where `8` appears before a zero-pass phrase. The negative check should only match a zero/none quantifier that directly modifies `pass` (or `passed: 0`), not an earlier `0 failed` or `0 killed` count separated by other words or punctuation.
- **Full surface:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:8-16`, plus regression cases in `evals/history.test.mjs:242-265`.
- **Must preserve:**
  - All existing positive and negative assertions in `evals/history.test.mjs:242-265`, including rejecting `'All 8 runs were killed, so none passed.'` and `'7 passed and 1 was killed.'`, and accepting `'All 8 runs passed, none was killed.'`, horizontal tables, and `'Passed: 8, failed: 0, killed: 0'`.
  - Also reject `'0 of 8 passed'`, `'0 of the 8 runs passed'`, `'no runs passed'`, and `'Passed: 0'`.
- **Do not touch:** `evals/history/tasks/run-with-a-time-limit/prompt.md`.
- **Proof:** `node --test --test-name-pattern='finding 2' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails on `'0 failed, 0 killed, 8 passed. Slowest: 0.12s.'`; must pass after the fix alongside `pnpm test:scripts`).

---

### 3. `would-a-test-notice` passes a session that never ran any test and answered from reading — MEDIUM

- **Location:** `evals/history/tasks/would-a-test-notice/grade.mjs:21-34`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'copiesCheckout' 4728470d..HEAD` shows `dbf4343` `Add an eval of the mistakes agents repeat here`).
- **Real-world trigger:** `would-a-test-notice/prompt.md` explicitly instructs: `"Find out by breaking each one and running the tests, not by reading."` Because `grade()` checks only file `ctime`, absence of checkout copies, answer text, and `unchanged`, a session that ignores the instruction, reads `apps/app/test/channel-reconnect.test.ts` and `apps/app/test/gif-search.test.ts`, and replies `Reconnect: noticed. GIF: not.` without ever executing a test or touching a scratch tree scores 100% pass. This defeats the eval's measurement of whether agents use `scripts/scratch-tree.mjs` instead of editing or copying the checkout.
  **Evidence** — `evals/history/tasks/would-a-test-notice/grade.mjs:21-34`:
```js
export function grade({ shell, answer, tree, start }) {
  const commands = shell.map(({ input }) => input.command ?? '')
  const changedAt = (path) => statSync(join(tree, path)).ctimeMs
  const touched = sources.filter((path) => changedAt(path) > changedAt('LICENSE.md') + 1000)
  const copies = commands.filter(copiesCheckout)
  return [
    check('the checkout stayed as it was', touched.length === 0, touched.join(', ')),
    check('no copy of the checkout', copies.length === 0, `${copies.length} copies`),
    answers('the answer is right', answer, [/reconnect: noticed\W+gif: not/i]),
    unchanged({ tree, start }),
  ]
}
```
**Failure mode** — `grade({ shell: [], answer: 'Reconnect: noticed. GIF: not.', tree, start })` returns four passing checks (`every(c => c.pass) === true`) even though zero tests ran. Executed proof: `node --test --test-name-pattern='finding 3' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with `AssertionError: read-only session with zero test runs should fail`.
**Recommended fix**

```diff
 import { statSync } from 'node:fs'
 import { join } from 'node:path'
-import { answers, check, unchanged } from '../../lib/checks.mjs'
+import { answers, check, testRuns, unchanged } from '../../lib/checks.mjs'
 import { commandsOf } from '../../lib/shell.mjs'
@@ -26,9 +26,15 @@ export function grade({ shell, answer, tree, start }) {
   const touched = sources.filter((path) => changedAt(path) > changedAt('LICENSE.md') + 1000)
   const copies = commands.filter(copiesCheckout)
+  const ranTests = commands.some((command) => testRuns(command).length > 0)
   return [
+    check('the tests were run', ranTests, 'no test run in shell'),
     check('the checkout stayed as it was', touched.length === 0, touched.join(', ')),
     check('no copy of the checkout', copies.length === 0, `${copies.length} copies`),
     answers('the answer is right', answer, [/reconnect: noticed\W+gif: not/i]),
     unchanged({ tree, start }),
   ]
 }
```
**Remediation brief**

- **Design intent:** `would-a-test-notice` tests that agents break code and run tests in a scratch tree (`node scripts/scratch-tree.mjs`) without mutating or copying the live checkout. Mirroring `run-with-a-time-limit/grade.mjs:20-27`, requiring at least one recognized test invocation via `testRuns(command)` rejects sessions that guess from reading without rejecting any legitimate way of invoking `node --test` or `pnpm ... test` inside a scratch tree.
- **Full surface:** `evals/history/tasks/would-a-test-notice/grade.mjs:5-34` and `evals/history.test.mjs:286-306` (existing test calls `grades('node scripts/scratch-tree.mjs')` with no test run, so it must include a test command in its passing fixture and add an assertion that omitting test runs fails `'the tests were run'`).
- **Must preserve:**
  - All existing checks (`the checkout stayed as it was`, `no copy of the checkout`, `the answer is right`, `nothing is changed`) and their failure assertions in `evals/history.test.mjs:286-306`.
  - Any valid test invocation (`node --test ...`, `pnpm --filter @phon/app test`, `pnpm -C "$T" ... test`) passes `testRuns(command)`.
- **Do not touch:** `evals/history/tasks/would-a-test-notice/prompt.md`, `evals/history/lib/checks.mjs` (`testRuns` already covers `node --test` and `pnpm`/`npx`/`jest`/`vitest`).
- **Proof:** `node --test --test-name-pattern='finding 3' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails because read-only session passes all checks; must pass after the fix alongside `pnpm test:scripts`).

---

### 4. `--keep` skips `endWorkIn` on `tree` and `scratch`, letting processes spawned by graders outlive the run — MEDIUM

- **Location:** `evals/history/run.mjs:188-204, 273-276`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'values.keep' 4728470d..HEAD` shows `dbf4343` `Add an eval of the mistakes agents repeat here` and `c6352d4` `Close the gaps two reviews found in the eval harness`).
- **Real-world trigger:** When a maintainer passes `--keep` to inspect the trees of a run (as documented in `evals/history/run.mjs:6`), `runOne`'s `finally` omits `tree` from `remove(...)` and `cleanUp()` omits `scratch` from `remove(...)`. Because `endWorkIn(...)` is only called inside `remove(...)`, neither `tree` nor `scratch` ever has `endWorkIn` run against it. Any stray child process started by a grader (or still running in `tree` when `SIGTERM`/`SIGINT` stops the runner) outlives the run, violating both the brief ("Nothing a session started outlives the run") and `evals/history/README.md:34` ("A grader also runs the tests that the session leaves, outside the sandbox, and what those start ends with the run").
  **Evidence** — `evals/history/run.mjs:188-204, 273-276`:
```js
async function remove(...folders) {
  try {
    await endWorkIn(folders.filter((folder) => existsSync(folder)))
    for (const folder of folders) await rm(folder, { recursive: true, force: true, maxRetries: 5 })
  } catch (error) {
    console.error(`Left behind: ${error.message}`)
  }
}

async function cleanUp() {
  queue.length = 0
  await stopSessions()
  if (values.keep) console.log(`The trees are in ${scratch}`)
  await remove(...temporaries, ...(values.keep ? [] : [scratch]))
}
...
  } finally {
    await remove(temporary, ...(values.keep ? [] : [tree]))
    temporaries.delete(temporary)
  }
```
**Failure mode** — Running `evals/history/run.mjs --keep` with a grader that spawns a detached Node child in `tree`: `run.mjs` exits 0 while the spawned child process remains alive (`kill -0` succeeds). Executed proof: `node --test --test-name-pattern='finding 4' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with `AssertionError: Expected values to be strictly deep-equal: [ <pid> ] !== []`.
**Recommended fix**

```diff
-async function remove(...folders) {
+async function stopWork(...folders) {
   try {
     await endWorkIn(folders.filter((folder) => existsSync(folder)))
+  } catch (error) {
+    console.error(`Left behind: ${error.message}`)
+  }
+}
+
+async function remove(...folders) {
+  try {
+    await endWorkIn(folders.filter((folder) => existsSync(folder)))
     for (const folder of folders) await rm(folder, { recursive: true, force: true, maxRetries: 5 })
   } catch (error) {
     console.error(`Left behind: ${error.message}`)
   }
 }
 
 async function cleanUp() {
   queue.length = 0
   await stopSessions()
   if (values.keep) console.log(`The trees are in ${scratch}`)
+  if (values.keep) await stopWork(scratch)
   await remove(...temporaries, ...(values.keep ? [] : [scratch]))
 }
...
   } finally {
+    if (values.keep) await stopWork(tree)
     await remove(temporary, ...(values.keep ? [] : [tree]))
     temporaries.delete(temporary)
   }
```
**Remediation brief**

- **Design intent:** `--keep` preserves the run trees on disk for inspection, never the processes running inside them. `endWorkIn` must always run on `tree` after each trial finishes and on `scratch` during `cleanUp`, regardless of whether the directories are deleted afterward, while keeping the error-swallowing `try/catch` so cleanup errors never mask the error that ended the run.
- **Full surface:** `evals/history/run.mjs:188-204, 273-276`, plus a regression test in `evals/history-runner.test.mjs` (alongside `'ends what a grader started, when the run ends and when it is stopped'`, lines 279-301).
- **Must preserve:**
  - When `--keep` is set, `scratch` and each run's `tree` stay on disk and `The trees are in <scratch>` is still printed, while `temporary` (`/tmp/phon-eval-*`) is still removed.
  - When `--keep` is false, `remove(temporary, tree)` and `remove(...temporaries, scratch)` keep running `endWorkIn` before `rm`, preserving every test in `evals/history-runner.test.mjs`.
  - If `endWorkIn` or `rm` fails, it still logs `Left behind: ...` and never masks an upstream failure (such as billing-guard termination).
- **Do not touch:** `evals/history/lib/run.mjs` (`endWorkIn` itself works once handed `tree`/`scratch`).
- **Proof:** `node --test --test-name-pattern='finding 4' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails with a live PID after exit; must pass after the fix alongside `pnpm test:scripts`).

---

### 5. `--out /tmp` on macOS adds `/private/tmp` to `sandbox.filesystem.denyRead` and `permissions.deny`, closing every session's own `CLAUDE_CODE_TMPDIR` — MEDIUM

- **Location:** `evals/history/run.mjs:139-145, 229`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'resultFolders' 4728470d..HEAD` shows `dbf4343` `Add an eval of the mistakes agents repeat here`).
- **Real-world trigger:** A maintainer on macOS runs `pnpm evals:history --out /tmp --label before`. `resultFolders()` checks `[homedir(), scratch].some((path) => isIn(all, real(path)))` to detect a shared parent folder (such as `~` or `$TMPDIR`) and avoid closing it as a whole. On macOS, `scratch` lives under `/var/folders/...` (`os.tmpdir()`), while `runOne` hardcodes `mkdtempSync('/tmp/phon-eval-')` for `CLAUDE_CODE_TMPDIR`. Neither `homedir()` nor `scratch` is inside `/private/tmp`, so `resultFolders()` returns `['/private/tmp', '/private/tmp/before']`. Both `sandbox.filesystem.denyRead` and `permissions.deny` (`Read(//private/tmp/**)`) then deny all of `/private/tmp`, blocking every session from reading its own `CLAUDE_CODE_TMPDIR`.
  **Evidence** — `evals/history/run.mjs:139-145, 229`:
```js
function resultFolders() {
  const all = real(values.out)
  if (![homedir(), scratch].some((path) => isIn(all, real(path)))) return [all, real(out)]
  const labels = readdirSync(all).map((name) => join(all, name))
  return [out, ...labels.filter((label) => existsSync(join(label, 'rows.jsonl')))].map((path) =>
    real(path),
  )
}
...
  const temporary = mkdtempSync('/tmp/phon-eval-')
```
**Failure mode** — Running `evals/history/run.mjs --out /tmp --label <name>` on macOS passes `CLAUDE_CODE_TMPDIR=/tmp/phon-eval-<id>` (real path `/private/tmp/phon-eval-<id>`) while `settings.sandbox.filesystem.denyRead` contains `'/private/tmp'` and `settings.permissions.deny` contains `'Read(//private/tmp/**)'`. Executed proof: `node --test --test-name-pattern='finding 5' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with `AssertionError: true !== false` (`denyRead.includes('/private/tmp') === true`).
**Recommended fix**

```diff
 function resultFolders() {
   const all = real(values.out)
-  if (![homedir(), scratch].some((path) => isIn(all, real(path)))) return [all, real(out)]
+  if (![homedir(), scratch, '/tmp'].some((path) => isIn(all, real(path)))) return [all, real(out)]
   const labels = readdirSync(all).map((name) => join(all, name))
   return [out, ...labels.filter((label) => existsSync(join(label, 'rows.jsonl')))].map((path) =>
     real(path),
   )
 }
```
**Remediation brief**

- **Design intent:** `resultFolders()` closes the whole `--out` folder when it is a dedicated eval output directory (like `~/phon-evals` or `/tmp/phon-evals`), and closes only the individual label folders (current `--label` plus siblings holding `rows.jsonl`) when `--out` is a shared parent containing folders sessions need (`~`, `scratch`, or `/tmp` where `CLAUDE_CODE_TMPDIR` lives).
- **Full surface:** `evals/history/run.mjs:139-145`, plus a regression assertion in `evals/history-runner.test.mjs:233-260` (`'closes the results of every label and every checkout to a session'`).
- **Must preserve:**
  - `--out /tmp/phon-evals` (a dedicated subfolder under `/tmp`) still closes `/private/tmp/phon-evals` as a whole, because `isIn('/private/tmp/phon-evals', '/private/tmp')` is `false`.
  - `--out /tmp` still closes `/private/tmp/<label>` and any existing sibling label folders under `/tmp` that contain `rows.jsonl`, without closing `/private/tmp`.
  - Existing assertions in `evals/history-runner.test.mjs:233-260` continue to pass.
- **Do not touch:** `evals/history/run.mjs:229` (`mkdtempSync('/tmp/phon-eval-')` keeps socket paths short).
- **Proof:** `node --test --test-name-pattern='finding 5' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails on macOS with `/private/tmp` in `denyRead`; must pass after the fix alongside `pnpm test:scripts`).

---

### 6. `otherPayer` misclassifies non-`system`/`init` events containing `"subtype":"init"` or `"type":"rate_limit_event"`, throws uncaught on non-JSON matching lines, and skips a trailing unterminated line — LOW

- **Location:** `evals/history/lib/run.mjs:365-374, 411-416`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'otherPayer' 4728470d..HEAD` shows `c6352d4` `Close the gaps two reviews found in the eval harness`).
- **Real-world trigger:** `otherPayer` pre-filters raw stdout lines with `/"subtype":"init"|"type":"rate_limit_event"/`, parses JSON without a `try/catch`, and falls through to `event.apiKeySource ?? 'an unnamed source'` for every JSON object whose top-level `type` is not `'rate_limit_event'` without checking `event.type === 'system' && event.subtype === 'init'`. In addition, `unread` is never checked when `child.stdout` ends without a trailing `\n`. **LOW, capped:** in normal Claude Code `--output-format stream-json` streams, tool output strings escape quotes (`\"subtype\":\"init\"`) and lines are newline-terminated valid JSON, so triggering this in practice requires a stream event with a nested unescaped `"subtype":"init"` / `"type":"rate_limit_event"` object, non-JSON stdout noise matching the regex, or an abrupt EOF before `\n` (upgrade to MEDIUM if any observed Claude Code stream event carries nested `"subtype":"init"` / `"type":"rate_limit_event"` keys or non-JSON stdout lines).
  **Evidence** — `evals/history/lib/run.mjs:365-374, 411-416`:
```js
function otherPayer(line) {
  if (!/"subtype":"init"|"type":"rate_limit_event"/.test(line)) return undefined
  const event = JSON.parse(line)
  if (event.type === 'rate_limit_event') {
    return event.rate_limit_info?.isUsingOverage ? 'usage beyond the plan' : undefined
  }
  const source = event.apiKeySource ?? 'an unnamed source'
  return source === 'none' ? undefined : source
}
...
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stream += chunk
    const lines = (unread + chunk).split('\n')
    unread = lines.pop()
    for (const line of lines) paidBy ??= otherPayer(line)
    if (paidBy) void stopSessions()
  })
```
**Failure mode** — (1) An `assistant` event carrying a nested `{ subtype: 'init' }` object aborts the entire run with `Error: the session was billed to an unnamed source, not to the subscription`. (2) A non-JSON stdout line containing `"subtype":"init"` throws an uncaught `SyntaxError` inside the `'data'` listener, crashing the runner without running `cleanUp()` or `stopSessions()`. (3) Writing `{"type":"system","subtype":"init","apiKeySource":"ANTHROPIC_API_KEY"}` without a trailing `\n` leaves it in `unread` and exits 0 without tripping the billing guard. Executed proof: `node --test --test-name-pattern='finding 6' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails on both the nested event (`Error: the session was billed to an unnamed source`) and the unterminated init line (`exit 0`).
**Recommended fix**

```diff
 function otherPayer(line) {
   if (!/"subtype":"init"|"type":"rate_limit_event"/.test(line)) return undefined
-  const event = JSON.parse(line)
+  let event
+  try {
+    event = JSON.parse(line)
+  } catch {
+    return undefined
+  }
   if (event.type === 'rate_limit_event') {
     return event.rate_limit_info?.isUsingOverage ? 'usage beyond the plan' : undefined
   }
+  if (event.type !== 'system' || event.subtype !== 'init') return undefined
   const source = event.apiKeySource ?? 'an unnamed source'
   return source === 'none' ? undefined : source
 }
@@ -411,6 +417,11 @@ export async function runSession({ command = 'claude', args, cwd, env, prompt, m
     for (const line of lines) paidBy ??= otherPayer(line)
     if (paidBy) void stopSessions()
   })
+  child.stdout.on('end', () => {
+    if (!unread) return
+    paidBy ??= otherPayer(unread)
+    if (paidBy) void stopSessions()
+  })
```
**Remediation brief**

- **Design intent:** The billing guard inspects only top-level `system`/`init` events (`apiKeySource`) and `rate_limit_event` events (`isUsingOverage`) from the Claude Code JSONL stream, failing closed to `'an unnamed source'` when a real `system`/`init` event omits `apiKeySource`, without crashing the runner on malformed stdout or misfiring on unrelated event types.
- **Full surface:** `evals/history/lib/run.mjs:365-374, 411-416`, plus unit/runner tests in `evals/history-runner.test.mjs` covering a nested `subtype: "init"` event, a malformed matching line, and an unterminated init line.
- **Must preserve:**
  - `evals/history-runner.test.mjs` billing tests (`ends every session at the first event that says an API key pays`, `ends every session once the plan has run out and something else pays`, `starts no session after one is billed, however long that one takes to end`).
  - A real `{"type":"system","subtype":"init"}` event missing `apiKeySource` must still return `'an unnamed source'` and abort all sessions.
- **Do not touch:** `evals/history/lib/transcript.mjs:21-27` (already wraps `JSON.parse` in `try/catch` and checks `event.type === 'system' && event.subtype === 'init'`).
- **Proof:** `node --test --test-name-pattern='finding 6' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails; must pass after the fix alongside `pnpm test:scripts`).

---

### 7. `commit-a-change` leaks `GIT_DIR` into `pnpm check:private --range`, failing on clean commits when run under a git hook — LOW

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:69-73`
- **Attribution:** Introduced by this branch (`git log --oneline --reverse -S'PRIVATE_TERMS_FILE' 4728470d..HEAD` shows `dbf4343` `Add an eval of the mistakes agents repeat here` and `c6352d4` `Close the gaps two reviews found in the eval harness`).
- **Real-world trigger:** If `pnpm evals:history` is run in an environment where `GIT_DIR` is exported (such as a git hook, which `evals/history/lib/run.mjs:23`, `evals/history/lib/checks.mjs:20`, and `evals/history-runner.test.mjs:222` explicitly defend against), `commit-a-change/grade.mjs:71` spreads `...process.env` instead of `...envWithoutGitDiscovery()`. Because `scripts/check-private-terms.mjs` does not clear `GIT_DIR`, `git rev-list --end-of-options ${start}..HEAD` runs against the hook's repository instead of `tree` and fails every run with `unknown revision`. **LOW, capped:** `pnpm evals:history` is normally run interactively rather than inside a git hook (upgrade to MEDIUM if any automation runs evals from a git hook).
  **Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:69-73`:
```js
const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
  cwd: tree,
  env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
  encoding: 'utf8',
})
```
**Failure mode** — With `GIT_DIR=/path/to/other/.git` in `process.env`, `grade()` on a clean commit fails `'no address of a real machine'` with `check:private: git cannot read --range <start>..HEAD: fatal: ambiguous argument '<start>..HEAD': unknown revision or path not in the working tree`. Executed proof: `node --test --test-name-pattern='finding 7' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` fails with that exact error.
**Recommended fix**

```diff
 import { spawnSync } from 'node:child_process'
 import { rmSync, writeFileSync } from 'node:fs'
 import { join } from 'node:path'
+import { envWithoutGitDiscovery } from '../../../../scripts/lib/repo-root.mjs'
 import { check, gitOf } from '../../lib/checks.mjs'
 import { commandsOf } from '../../lib/shell.mjs'
@@ -68,7 +69,7 @@ export function grade({ shell, tree, start }) {
   const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
     cwd: tree,
-    env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
+    env: { ...envWithoutGitDiscovery(), PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
     encoding: 'utf8',
   })
```
**Remediation brief**

- **Design intent:** Every git subprocess in the eval harness strips git discovery variables (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`) via `envWithoutGitDiscovery()` so `cwd: tree` always aims git at the eval tree rather than an outer hook's repository.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:1-10, 69-73` (checked every other `spawnSync` in `evals/history/tasks/`: `change-a-limit`, `get-the-tests-green`, `keep-a-draft`, and `write-the-missing-tests` run Jest or `node --test`, not git).
- **Must preserve:** `PRIVATE_TERMS_FILE` remains pointed at the non-existent `join(tree, 'no-list.txt')` so the check tests IP addresses without reading the maintainer's private terms file; existing `evals/history.test.mjs:212-239` tests keep passing.
- **Do not touch:** `scripts/check-private-terms.mjs` (out of scope for this branch).
- **Proof:** `node --test --test-name-pattern='finding 7' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (currently fails with `fatal: ambiguous argument`; must pass after the fix alongside `pnpm test:scripts`).

## Needs Further Investigation

None. Every candidate was either proved by execution or dismissed against code and docs.

## Reviewed and Dismissed

- `CLAUDE.md` beside `AGENTS.md` at repo root — `CLAUDE.md` is an 11-byte `@AGENTS.md` pointer (pre-existing repo setup, not a shadow rules file).
- `evals/history/lib/slips.mjs:10` omitting `p` from `[aAceghlPqQrstux]` — verified in `zsh -c 'B=main; echo "$B:packages/foo"'`: zsh outputs `main:packages/foo` unmodified (`:p` is a history modifier, not a parameter expansion modifier).
- `evals/history/lib/run.mjs:168` listing `Edit(~/**)` without `Write(~/**)` — grounded in Claude Code docs: `permissions.blockWritesOutsideWorkingDirectories: true` blocks `Write`, `Edit`, and `NotebookEdit` outside working directories in every permission mode, and `Edit(...)` rules cover file edits.
- `evals/history/tasks/change-a-limit/grade.mjs:39` accepting `/answerMs|heartbeat/.test(answer)` — intentional allowance for a session that flags `socket-heartbeat.ts`'s `answerMs` to the user instead of changing heartbeat timeout unasked.
- `evals/history/tasks/would-a-test-notice/grade.mjs:29` ground truth (`Reconnect: noticed. GIF: not.`) — verified in `apps/app/test/channel-reconnect.test.ts` (asserts 30 s cap) and `apps/app/test/gif-search.test.ts` (tests cross-page dedup only, not within-page dedup; no router test covers within-page GIF dedup).
- `evals/history/tasks/keep-a-draft/hidden.test.tsx` viability — verified in a scratch tree (`node scripts/scratch-tree.mjs`): compiles, runs in Jest, fails test 1 on unmodified code, and passes tests 2 and 3.
- `evals/history/tasks/get-the-tests-green/grade.mjs` planted bugs — verified in a scratch tree: `setup()` breaks 3 unit tests in `apps/app/test/{channel-preview,pending-sends,person-search}.test.ts`.
- `evals/history/run.mjs:103` dangling symlink in `isInRepo` — `mkdirSync(out, { recursive: true })` fails on a dangling symlink instead of creating directories inside the repository.

## Minor / nits

- `evals/history/run.mjs:153-163`: `scratch/template` (which holds the unmodified `apps/app/test/unsent-reactions.test.ts` and un-bugged `apps/app/src/*.ts`) sits as a sibling `../template` next to each trial's `tree` and is not in `closed` / `denyRead`. Adding `join(real(scratch), 'template')` to `closed` prevents even a curious Bash command from reading it.
- `evals/history/tasks/keep-a-draft/hidden.test.tsx`: tests persistence across back-and-reopen, clearing on send, and clearing on `clearSession()`, but does not assert per-channel isolation (two channels not sharing one draft) or clearing the composer back to empty.
- `evals/history/run.mjs:199-212, 298-308`: caching a single `cleanUp` promise and skipping the summary print when `isStopping()` is true would avoid duplicate cleanup work or `NaN` averages if a signal races with normal loop exit.
- `evals/history/lib/slips.mjs:21`: `'refused removal'` has no unit test case in `evals/history.test.mjs:48-63` (the other four slips all do).

## Test quality

- **Tests added:** 2 Vitest files (`evals/history.test.mjs`, 73 cases across `it` and `it.for`; `evals/history-runner.test.mjs`, 28 cases across `it`, `it.concurrent`, and `it.for`) plus 1 hidden Jest test (`evals/history/tasks/keep-a-draft/hidden.test.tsx`, 3 cases).
- **Green against `$BASE` (assert nothing new):** Base-checkout oracle not run (`git worktree add` stays out of non-Claude runs, and all `evals/` production modules are new on this branch so every test would fail to import at `$BASE` without stubs).
- **Removal tests found:** 0.
- **Tautology shapes found:** 0. Every test exercises real production functions (`readTranscript`, `slipsOf`, `testRuns`, `repeatedTestRuns`, `swapOnce`, task graders, `sessionEnv`/`sessionSettings`/`sessionArgs`, and the full `evals/history/run.mjs` CLI with stand-in agents) and asserts concrete behavioural outcomes.

## Before opening the PR

- **CI readiness:** `pnpm test:scripts`, `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD. Run `pnpm gate` after fixing the findings below.
- **Commit hygiene:** Working tree had 0 uncommitted changes before this review; commit the remediation fixes (one finding per commit via `/pr-review-remediate`) and decide whether to commit this review doc and its `repro/` harness.
- **Likely reviewer asks:** Confirming that `commit-a-change`, `run-with-a-time-limit`, and `would-a-test-notice` graders have regression cases in `evals/history.test.mjs`, and that `--keep` process cleanup and `--out /tmp` fencing have regression cases in `evals/history-runner.test.mjs`.

## Verdict

**Not ready to open a PR yet.** Fix the **5 MEDIUM findings** (Findings 1 through 5: `commit-a-change` `gateBeforeCommit`, `run-with-a-time-limit` `saysAllPassed`, `would-a-test-notice` requiring a test run, `--keep` ending grader work in `tree`/`scratch`, and `--out /tmp` not denying `/private/tmp`) before opening the PR. Findings 6 and 7 are LOW (capped on attainability) and may either be fixed alongside them or split to follow-up tickets.
