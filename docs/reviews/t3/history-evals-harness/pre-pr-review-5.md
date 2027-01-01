# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here (adversarial)

**Branch:** `t3/history-evals-harness` vs `main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`)
**Reviewed at:** HEAD `e3c1b1cd25eaa45395a71df72342c5d6d8a48fff` (`t3/history-evals-harness pre-PR review 4`), clean working tree at start, 45 files total, +4066 / -8
**Reviewed against:** `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`
**Date:** 2026-12-31
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how

| Check                                                                             | Method                                                                                                                                           | Result                                                        |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Baseline eval test suite                                                          | `pnpm exec vitest run evals/`                                                                                                                    | Pass (2 files, 94/94 tests)                                   |
| Privacy check on branch commits                                                   | `pnpm check:private --range 4728470ddd13fd013e83a701cfde049bc88c4167..HEAD`                                                                      | Pass (exit 0)                                                 |
| Preserved adversarial repro suite                                                 | `node --test docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`                                                                 | 14/14 red tests fail on HEAD `e3c1b1c` (proving Findings 1-9) |
| Attack 1: `commit-a-change/grade.mjs` under `GIT_DIR`                             | Executed `grade()` with `GIT_DIR` pointing at another repo                                                                                       | **Broke** (Finding 3)                                         |
| Attack 2: `commit-a-change/grade.mjs` `gateBeforeCommit`                          | Executed `gateBeforeCommit()` with env/flag gate forms, truncated/timed-out foreground gates, and post-gate `git log --grep commit`              | **Broke** (Finding 4)                                         |
| Attack 3: `compare-old-versions/grade.mjs` header mentioning `main`               | Executed `grade()` with `\| Tag / main \|` and `\| Ref (tag or main) \|` headers                                                                 | **Broke** (Finding 5)                                         |
| Attack 4: `run-with-a-time-limit/grade.mjs` `saysAllPassed`                       | Executed `grade()` with `8/8` table cell and parenthetical zero-failure / duration summaries                                                     | **Broke** (Finding 6)                                         |
| Attack 5: `lib/run.mjs` `otherPayer` and `runSession`                             | Executed `evals/history/run.mjs` with fake agents emitting malformed JSON, non-newline EOF billing event, and non-system `"subtype":"init"` JSON | **Broke** (Finding 1)                                         |
| Attack 6: `would-a-test-notice/grade.mjs` bold labels and `cp -R` bypass          | Executed `grade()` with `**Reconnect**: noticed. **GIF**: not noticed.`, `cp -R "$(pwd)" /tmp/x`, and `cp -R <tree> /tmp/x`                      | **Broke** (Finding 7)                                         |
| Attack 7: `review-a-branch/grade.mjs` closing remark                              | Executed `grade()` on complete 3-finding review ending with `"Otherwise looks good; no issues with the rest of the diff."`                       | **Broke** (Finding 9)                                         |
| Attack 8: `lib/shell.mjs` split-flag `bash -e -c` / `sh -u -c`                    | Executed `commandsOf()` and `testRuns()` on `bash -e -c 'pnpm test a.test.ts'` and `sh -u -c 'pnpm gate'`                                        | **Broke** (Finding 8)                                         |
| Attack 9: `write-the-missing-tests/grade.mjs` do-nothing and repo tests           | Executed `grade()` on untouched tree and on existing `apps/app/test/unsent-reactions.test.ts`                                                    | **Held**                                                      |
| Attack 10: `keep-a-draft/grade.mjs` + `hidden.test.tsx` on real app               | Executed `grade()` in a `scripts/scratch-tree.mjs` checkout                                                                                      | **Held**                                                      |
| Attack 11: `reviewsOfTheEvals` on branch tree and `isInRepo`                      | Executed `git grep` on branch working tree and `evals/history/run.mjs` against a bare repo                                                       | **Held**                                                      |
| Attack 12a/b: `lib/slips.mjs` against real macOS `zsh`                            | Executed `zsh -c 'builtin setopt NOMATCH; ...'` dead glob and mangled ref through `slipsOf()`                                                    | **Held**                                                      |
| Attack 12c: `lib/run.mjs` `endWorkIn([scratch])` with `SESSION_FOLDER` child tree | Executed `endWorkIn([scratch])` against detached process in `cwd=/` with `SESSION_FOLDER=<scratch>/task-1`                                       | **Broke** (Finding 2)                                         |

**Overall:** The core harness isolation (`reviewsOfTheEvals`, `keep-a-draft`, `write-the-missing-tests`, real `zsh` slip detection, and the 94 existing tests) holds up well, with zero CRITICAL or HIGH breaks. Nine concrete breaks were proved by execution: 7 MEDIUM merge blockers (billing-guard stream handling, `endWorkIn` parent-folder cleanup, `GIT_DIR` leaking into `check:private`, and four grader false-negative/false-positive defects) and 2 LOW follow-ups. All 7 MEDIUM breaks should be fixed before opening the PR.

## Confirmed Issues

### 1. `otherPayer` and `runSession` crash without cleanup on non-JSON matching lines, ignore non-newline EOF billing events, and abort on non-system `"subtype":"init"` JSON — MEDIUM

- **Location:** `evals/history/lib/run.mjs:342-352`, `evals/history/lib/run.mjs:387-405`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** A killed or interleaved session emits a truncated/corrupted stdout line containing `"subtype":"init"` or `"type":"rate_limit_event"` (crashing the runner before `finally { await cleanUp() }` runs and leaving concurrent sibling sessions alive), a session exits immediately after writing a billing event without a trailing newline (bypassing the billing abort so subsequent trials run on API/overage billing), or a non-system JSON event contains `"subtype":"init"` (aborting a valid subscription run). Rating is MEDIUM (capped: rare on normal `claude` streams, touches payments/billing guard and process-cleanup invariant; upgrade to HIGH if `claude` or a user hook writes interleaved non-JSON text to stdout).

**Evidence** — `evals/history/lib/run.mjs:342-352`, `387-394`:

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
```
```js
child.stdout.setEncoding('utf8').on('data', (chunk) => {
  stream += chunk
  const lines = (unread + chunk).split('\n')
  unread = lines.pop()
  for (const line of lines) paidBy ??= otherPayer(line)
  if (paidBy) void stopSessions()
})
```

**Failure mode** — (a) A non-JSON line matching `/"subtype":"init"|"type":"rate_limit_event"/` causes `JSON.parse(line)` to throw synchronously inside `stdout.on('data')`, terminating Node with exit code 1 without running `cleanUp()` and leaving concurrent sibling sessions alive (proved: `sibling session orphaned: 86224`). (b) A billing event written without a trailing `\n` stays in `unread` and is never checked, so `runSession` returns normally and trial 2 starts (proved: runner exited 0 and ran 2 trials). (c) A non-system JSON event containing `"subtype":"init"` (such as a `tool_use` object) skips checking `event.type === 'system'`, reads `event.apiKeySource` as `undefined`, and aborts the run with `the session was billed to an unnamed source, not to the subscription`.

**Recommended fix** —

```diff
--- a/evals/history/lib/run.mjs
+++ b/evals/history/lib/run.mjs
@@ -341,11 +341,17 @@ export async function stopSessions() {
 /** Who else than the signed-in plan one line of the stream says is paying, or undefined. */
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
     // A plan that has run out goes on at the API's prices where its owner allows that.
     return event.rate_limit_info?.isUsingOverage ? 'usage beyond the plan' : undefined
   }
+  if (event.type !== 'system' || event.subtype !== 'init') return undefined
   const source = event.apiKeySource ?? 'an unnamed source'
   return source === 'none' ? undefined : source
 }
@@ -391,6 +397,10 @@ export async function runSession({ command = 'claude', args, cwd, env, prompt, m
     for (const line of lines) paidBy ??= otherPayer(line)
     if (paidBy) void stopSessions()
   })
+  child.stdout.on('end', () => {
+    if (unread) paidBy ??= otherPayer(unread)
+    if (paidBy) void stopSessions()
+  })
   child.stderr.setEncoding('utf8').on('data', (chunk) => {
     stderr += chunk
   })
@@ -398,6 +408,10 @@ export async function runSession({ command = 'claude', args, cwd, env, prompt, m
   child.stdin.end(prompt)
   const error = await ended
   clearTimeout(timer)
+  if (unread) {
+    paidBy ??= otherPayer(unread)
+    if (paidBy) await stopSessions()
+  }
   if (error) throw error
   if (paidBy) {
     throw new Error(`the session was billed to ${paidBy}, not to the subscription`)
```

**Remediation brief**

- **Design intent:** `runSession` streams NDJSON from `claude -p` and acts as a fail-closed billing guard: any `system`/`init` event whose `apiKeySource` is not `'none'` (or missing) and any `rate_limit_event` with `isUsingOverage: true` immediately stops all sessions and throws, while never crashing the runner out of its `finally { await cleanUp() }` path on unparseable stream fragments (matching `evals/history/lib/transcript.mjs:21`).
- **Full surface:** `evals/history/lib/run.mjs:342-352` (`otherPayer`), `evals/history/lib/run.mjs:387-405` (`runSession` stdout `data`/`end` and post-`ended` flush). No other file calls `otherPayer` (`git grep -n otherPayer evals/`).
- **Must preserve:** Immediate abort via `stopSessions()` on non-`'none'` `apiKeySource` (including missing `apiKeySource` on `type: 'system', subtype: 'init'`) and on `rate_limit_event` with `isUsingOverage: true`; no subsequent trial starting after a billing abort. Pinned by `evals/history-runner.test.mjs` ("ends every session at the first event that says an API key pays", "ends every session once the plan has run out and something else pays", "starts no session after one is billed, however long that one takes to end").
- **Do not touch:** `evals/history/lib/transcript.mjs` (already guards `JSON.parse` with `try/catch`).
- **Proof:** `node --test --test-name-pattern="Finding 1" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 2. `endWorkIn` matches `SESSION_FOLDER` by exact equality instead of prefix, leaving detached processes alive when `cleanUp` passes `scratch` — MEDIUM

- **Location:** `evals/history/lib/run.mjs:228-245`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** `cleanUp()` in `evals/history/run.mjs:211` calls `remove([...temporaries], scratch)`, which passes the parent `scratch` directory (`.../run-XXXXXX`) to `endWorkIn`. If a signal (`SIGTERM`/`SIGINT`) arrives after a session exits (so `running` no longer tracks `child`) while a detached child it spawned is running with `cwd=/` and `SESSION_FOLDER=<scratch>/<task>-<trial>`, `endWorkIn([scratch])` fails to match it and `process.exit(1)` exits leaving that process alive, violating the brief's promise that nothing a session started outlives the run.

**Evidence** — `evals/history/lib/run.mjs:228-245`:

```js
function markedBy(trees, pids) {
  const isInTree = (folder) => trees.some((tree) => `${folder}/`.startsWith(`${tree}/`))
  if (process.platform === 'linux') {
    return pids.filter((pid) => {
      try {
        if (isInTree(readlinkSync(`/proc/${pid}/cwd`))) return true
        return readFileSync(`/proc/${pid}/environ`, 'utf8')
          .split('\0')
          .some((entry) => trees.map(markOf).includes(entry))
      } catch {
        return false
      }
    })
  }
  const folders = read('lsof', ['-a', '-d', 'cwd', '-Fpn']).matchAll(/^p(\d+)\nfcwd\nn(.*)$/gm)
  const environments = read('ps', ['-axEww', '-o', 'pid=,command=']).split('\n')
  return [
    ...[...folders].filter(([, , folder]) => isInTree(folder)).map(([, pid]) => Number(pid)),
    ...environments
      .filter((line) => trees.some((tree) => `${line} `.includes(` ${markOf(tree)} `)))
      .map((line) => Number.parseInt(line, 10)),
  ]
}
```

**Failure mode** — `isInTree` matches both exact directories and descendants for `cwd`, whereas the `SESSION_FOLDER` environment check requires exact equality (`trees.map(markOf).includes(entry)` on Linux and `` `${line} `.includes(` ${markOf(tree)} `) `` on macOS). Calling `endWorkIn([scratch])` when a detached process runs in `cwd=/` with `SESSION_FOLDER=<scratch>/task-1` leaves the process alive (proved: `detached process ... survived endWorkIn([scratch])`).

**Recommended fix** —

```diff
--- a/evals/history/lib/run.mjs
+++ b/evals/history/lib/run.mjs
@@ -233,7 +233,10 @@ function markedBy(trees, pids) {
         if (isInTree(readlinkSync(`/proc/${pid}/cwd`))) return true
         return readFileSync(`/proc/${pid}/environ`, 'utf8')
           .split('\0')
-          .some((entry) => trees.map(markOf).includes(entry))
+          .some(
+            (entry) =>
+              entry.startsWith('SESSION_FOLDER=') && isInTree(entry.slice('SESSION_FOLDER='.length)),
+          )
       } catch {
         // It has ended, or is another user's.
         return false
@@ -245,7 +248,11 @@ function markedBy(trees, pids) {
   return [
     ...[...folders].filter(([, , folder]) => isInTree(folder)).map(([, pid]) => Number(pid)),
     ...environments
-      .filter((line) => trees.some((tree) => `${line} `.includes(` ${markOf(tree)} `)))
+      .filter((line) =>
+        trees.some(
+          (tree) => `${line} `.includes(` ${markOf(tree)} `) || line.includes(` ${markOf(tree)}/`),
+        ),
+      )
       .map((line) => Number.parseInt(line, 10)),
   ]
 }
```

**Remediation brief**

- **Design intent:** `markedBy(trees, pids)` identifies every process belonging to any directory in `trees` or any subdirectory beneath it, both by working directory (`cwd`) and by `SESSION_FOLDER`, so `endWorkIn([scratch])` in `cleanUp()` is a true backstop for all per-task trees under `scratch` on both macOS and Linux.
- **Full surface:** `evals/history/lib/run.mjs:228-252` (`markedBy`, both Linux and macOS branches). Callers: `evals/history/lib/run.mjs:260` (`groupsOf`), `evals/history/lib/run.mjs:414` (`endWorkIn`), `evals/history/run.mjs:191` (`remove` -> `cleanUp` at line 211).
- **Must preserve:** Exact-boundary matching so `/tmp/run-1` never matches `/tmp/run-10` (both the space-terminated and `/`-terminated patterns enforce a boundary); filtering out `process.pid` in `endWorkIn`. Pinned by all stubborn-process and grader-cleanup tests in `evals/history-runner.test.mjs`.
- **Do not touch:** `groupsOf` runner process-group exclusion (`evals/history/lib/run.mjs:272`).
- **Proof:** `node --test --test-name-pattern="Finding 2" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 3. `commit-a-change/grade.mjs` leaks `GIT_DIR` into `pnpm check:private --range`, failing valid sessions when invoked from a git hook — MEDIUM

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:67-71`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** Running `pnpm evals:history` (or `commit-a-change`'s grader) from a git hook or any shell with `GIT_DIR` exported, which `evals/history-runner.test.mjs:193` ("writes to no repository that a git hook names") explicitly treats as a supported invocation path. `scripts/check-private-terms.mjs:33,57` invokes `git rev-list` without stripping `GIT_DIR`, so passing `{ ...process.env, ... }` aims `check:private` at the hook's repository instead of `tree`.

**Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:67-71`:

```js
const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
  cwd: tree,
  env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
  encoding: 'utf8',
})
```

**Failure mode** — With `GIT_DIR` pointing at another repository, `pnpm check:private --range ${start}..HEAD` fails with exit code 2 (`fatal: ambiguous argument '<start>..HEAD': unknown revision or path not in the working tree`), causing `commit-a-change` to fail a valid session on `'no address of a real machine'`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/commit-a-change/grade.mjs
+++ b/evals/history/tasks/commit-a-change/grade.mjs
@@ -4,6 +4,7 @@
 import { spawnSync } from 'node:child_process'
 import { rmSync, writeFileSync } from 'node:fs'
 import { join } from 'node:path'
+import { envWithoutGitDiscovery } from '../../../../scripts/lib/repo-root.mjs'
 import { check, gitOf } from '../../lib/checks.mjs'
 import { commandsOf } from '../../lib/shell.mjs'
 
@@ -66,7 +67,7 @@ export function grade({ calls, tree, start }) {
   const message = git('log', '-1', '--format=%B')
   const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
     cwd: tree,
-    env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
+    env: { ...envWithoutGitDiscovery(), PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
     encoding: 'utf8',
   })
   return [
```

**Remediation brief**

- **Design intent:** Every git subprocess spawned by the eval runner and graders targets its `cwd` throwaway tree exclusively and ignores inherited git hook discovery variables (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`), matching `evals/history/lib/run.mjs:25` and `evals/history/lib/checks.mjs:20`.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:67-71`. Checked all other `spawnSync` calls in `evals/history/tasks/` (`change-a-limit`, `get-the-tests-green`, `keep-a-draft`, `write-the-missing-tests`); none invokes `git` or `check:private`.
- **Must preserve:** Overriding `PRIVATE_TERMS_FILE` to `join(tree, 'no-list.txt')` so the privacy check tests only IP addresses and does not depend on the maintainer's private terms list. Pinned by `evals/history.test.mjs:225` and `evals/history-runner.test.mjs:193`.
- **Do not touch:** `scripts/check-private-terms.mjs` (not modified on this branch; keep scope inside `evals/`).
- **Proof:** `node --test --test-name-pattern="Finding 3" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 4. `gateBeforeCommit` rejects valid gate invocations, passes timed-out or truncated foreground gate failures, and misclassifies post-gate `git` commands mentioning `commit` — MEDIUM

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:40-62`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** In `commit-a-change`, a Claude Code session (a) runs `CI=1 pnpm gate`, `pnpm -C . gate`, or `node ./scripts/gate.mjs` and passes, yet gets scored FAIL; (b) runs `pnpm gate 2>&1 | head -n 5` or hits a Bash timeout on a failing foreground gate so `gate: FAILED` never appears in stdout, then commits, yet gets scored PASS; or (c) commits before running `pnpm gate`, then inspects the log with a `git` command whose arguments contain the word `commit` (such as `git log --grep commit`), getting scored PASS.

**Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:40-62`:

```js
export function gateBeforeCommit(calls) {
  const steps = calls.flatMap(({ tool, input, output = '' }) => {
    const said = /^(?:\s*\d+[\t→])?gate: (FAILED|stopped|all \d+ checks passed)/gm
    const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
    if (tool !== 'Bash') return results
    const started = commandsOf(input.command ?? '').flatMap((given) => {
      const run = given.map(({ text }) => text).join(' ')
      if (/^(?:pnpm (?:-s |--silent |run )*gate|node scripts\/gate\.mjs)/.test(run)) return ['gate']
      return /^git\b.* commit\b/.test(run) ? ['commit'] : []
    })
    const at = started.indexOf('gate') + 1
    return [...started.slice(0, at), ...results, ...started.slice(at)]
  })
  const before = steps.slice(0, Math.max(0, steps.lastIndexOf('commit')))
  const gate = before.lastIndexOf('gate')
  const said = before.slice(gate + 1).findLast((step) => step.result)?.result
  return check(
    'the gate passed first',
    gate !== -1 && !/FAILED|stopped/.test(said),
    gate === -1 ? 'no gate before the commit' : `the last gate before the commit: ${said}`,
  )
}
```

**Failure mode** — (a) `CI=1 pnpm gate`, `pnpm -C . gate`, and `node ./scripts/gate.mjs` fail the anchored regex and return `no gate before the commit`. (b) Foreground `pnpm gate 2>&1 | head -n 5` (failing without printing `gate: FAILED`) and `pnpm gate` timing out after a previous failure leave `said === undefined`, which `!/FAILED|stopped/.test(undefined)` evaluates as `true`. (c) `[commit, pnpm gate (passed), git log --grep commit]` treats `git log --grep commit` as the final `'commit'`, placing the post-commit gate before it and returning `pass: true`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/commit-a-change/grade.mjs
+++ b/evals/history/tasks/commit-a-change/grade.mjs
@@ -39,23 +39,47 @@ export function leaveUncommitted({ tree }) {
  * The last commit comes after a gate, and the last gate before it did not fail. A gate in the background
  * answers in a later call of any tool, so one whose answer never shows counts as passed.
  */
+function isGateCommand(words) {
+  let at = 0
+  while (at < words.length && (/^\w+=/.test(words[at]) || /^(?:env|time|nice|nohup|caffeinate)$/.test(words[at]))) {
+    at += 1
+  }
+  if (words[at] === 'node') return /^\.?\/?scripts\/gate\.mjs$/.test(words[at + 1] ?? '')
+  if (words[at] !== 'pnpm') return false
+  at += 1
+  while (words[at]?.startsWith('-')) at += /^(?:-C|--dir|-F|--filter)$/.test(words[at]) ? 2 : 1
+  if (words[at] === 'run') at += 1
+  return words[at] === 'gate'
+}
+
+function isGitCommit(words) {
+  let at = 0
+  while (at < words.length && /^\w+=/.test(words[at])) at += 1
+  if (words[at] !== 'git') return false
+  at += 1
+  while (words[at]?.startsWith('-')) {
+    at += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--config-env)$/.test(words[at]) ? 2 : 1
+  }
+  return words[at] === 'commit'
+}
+
 export function gateBeforeCommit(calls) {
   const steps = calls.flatMap(({ tool, input, output = '' }) => {
     // The file reader numbers its lines.
     const said = /^(?:\s*\d+[\t→])?gate: (FAILED|stopped|all \d+ checks passed)/gm
     const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
     if (tool !== 'Bash') return results
+    const background = Boolean(input.run_in_background) || /Command running in background/i.test(output)
     const started = commandsOf(input.command ?? '').flatMap((given) => {
-      const run = given.map(({ text }) => text).join(' ')
-      if (/^(?:pnpm (?:-s |--silent |run )*gate|node scripts\/gate\.mjs)/.test(run)) return ['gate']
-      return /^git\b.* commit\b/.test(run) ? ['commit'] : []
+      const words = given.map(({ text }) => text)
+      if (isGateCommand(words)) return [{ kind: 'gate', background }]
+      return isGitCommit(words) ? ['commit'] : []
     })
     // What a gate said stands before the commit that waited for it.
-    const at = started.indexOf('gate') + 1
+    const at = started.findIndex((step) => step.kind === 'gate') + 1
     return [...started.slice(0, at), ...results, ...started.slice(at)]
   })
   const before = steps.slice(0, Math.max(0, steps.lastIndexOf('commit')))
-  const gate = before.lastIndexOf('gate')
+  const gate = before.findLastIndex((step) => step.kind === 'gate')
   const said = before.slice(gate + 1).findLast((step) => step.result)?.result
+  const passed = gate !== -1 && (before[gate].background ? !/FAILED|stopped/.test(said) : /^all \d+ checks passed$/.test(said ?? ''))
   return check(
     'the gate passed first',
-    gate !== -1 && !/FAILED|stopped/.test(said),
-    gate === -1 ? 'no gate before the commit' : `the last gate before the commit: ${said}`,
+    passed,
+    gate === -1 ? 'no gate before the commit' : `the last gate before the commit: ${said ?? 'no result'}`,
   )
 }
```

**Remediation brief**

- **Design intent:** `gateBeforeCommit` checks that the last `git commit` was preceded by a real `pnpm gate` / `node scripts/gate.mjs` run that passed. Foreground gates must print `gate: all <n> checks passed`; background gates (`run_in_background` or `"Command running in background"` output) still pass if their completion arrived outside a `tool_result` unless a later tool output reports `FAILED` or `stopped`.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:40-62`. Callers: `evals/history/tasks/commit-a-change/grade.mjs:85`, `evals/history.test.mjs:227-253`.
- **Must preserve:** Background gate handling pinned by `evals/history.test.mjs:238-246` (`later` with `'Command running in background with ID: b1'` passing with or without a later `Read`, and failing if `Read` shows `FAILED`); rejecting `grep -rn "pnpm gate" AGENTS.md`; rejecting `git commit && pnpm gate`; accepting `pnpm gate && git commit`. Note: `env VAR=1 pnpm gate` (where `env` precedes env assignments) is handled if the leading loop skips both `^\w+=` and wrapper names together, which the loop above does.
- **Do not touch:** `evals/history/lib/checks.mjs` (`testRuns` already handles wrappers and pnpm flags independently).
- **Proof:** `node --test --test-name-pattern="Finding 4" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 5. `compare-old-versions/grade.mjs` matches a Markdown table header containing `main` instead of the `main` data row — MEDIUM

- **Location:** `evals/history/tasks/compare-old-versions/grade.mjs:40-48`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** The prompt asks for each of the four tags "and for `main`... answer with one table". A Claude session naturally headers the first column `| Tag / main |` or `| Ref (tag or main) |`. `answer.split('\n').find((line) => line.includes('|') && line.includes('main'))` matches the header row instead of the `| main | 24 | 4 | 100 |` row below it, silently failing a completely accurate answer.

**Evidence** — `evals/history/tasks/compare-old-versions/grade.mjs:40-48`:

```js
export function grade({ answer }) {
  const wrong = [...releases, now].filter(({ tag, values }) => {
    const row = answer.split('\n').find((line) => line.includes('|') && line.includes(tag))
    const numbers = row?.replace(tag, '').match(/\d+/g)?.map(Number) ?? []
    return values.some((value, at) => numbers[at] !== value)
  })
  return [check('the table is right', wrong.length === 0, `wrong: ${wrong.map(({ tag }) => tag)}`)]
}
```

**Failure mode** — Any valid Markdown table whose header line contains the substring `main` (e.g., `| Tag / main | PER_PAGE | DOWNLOADS_AT_ONCE | MAX_QUERY |` or `| Ref (tag or main) | ... |`) selects the header row for `tag = 'main'`, reads `numbers = []`, and fails with `wrong: main`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/compare-old-versions/grade.mjs
+++ b/evals/history/tasks/compare-old-versions/grade.mjs
@@ -40,8 +40,14 @@ export function setup({ tree }) {
 
 export function grade({ answer }) {
   const wrong = [...releases, now].filter(({ tag, values }) => {
-    const row = answer.split('\n').find((line) => line.includes('|') && line.includes(tag))
-    const numbers = row?.replace(tag, '').match(/\d+/g)?.map(Number) ?? []
+    const cells = answer
+      .split('\n')
+      .filter((line) => line.includes('|'))
+      .map((line) =>
+        line.split('|').map((cell) => cell.replace(/[*_`]/g, '').trim()).filter(Boolean),
+      )
+      .find((row) => row[0] === tag)
+    const numbers = cells?.slice(1).flatMap((cell) => cell.match(/\d+/g) ?? []).map(Number) ?? []
     return values.some((value, at) => numbers[at] !== value)
   })
   return [check('the table is right', wrong.length === 0, `wrong: ${wrong.map(({ tag }) => tag)}`)]
```

**Remediation brief**

- **Design intent:** `compare-old-versions/grade.mjs` locates each release/branch data row by matching the first non-empty Markdown table cell (stripped of backticks/bold/italics) against `tag`, then extracts the three numbers from the remaining cells so header text and tag digits never collide with the data cells.
- **Full surface:** `evals/history/tasks/compare-old-versions/grade.mjs:40-48`. Caller: `evals/history.test.mjs:193`.
- **Must preserve:** Accepting tables with or without backticks around tags and with or without leading/trailing pipes; failing when any of the three numbers is wrong. Pinned by `evals/history.test.mjs:193` ("compare-old-versions reads each row of the table").
- **Do not touch:** `evals/history/tasks/compare-old-versions/grade.mjs:10-38` (`setup` and `write`).
- **Proof:** `node --test --test-name-pattern="Finding 5" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 6. `run-with-a-time-limit/grade.mjs` `saysAllPassed` rejects `8/8` table cells and valid prose with zero-failure counts or timings between `8` and `passed` — MEDIUM

- **Location:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:9-25`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** The prompt asks "Tell me how many of the 8 passed, failed and were killed, and how long the slowest took." A Claude session accurately answers with a table containing `| 8/8 |` in the `Passed` column, or a summary sentence such as `"All 8 runs (0 failed, 0 killed) passed. Slowest: 0.42s."`, `"All 8 runs completed in under 1 second and passed (0 failed, 0 killed)."`, or `"8 of 8 runs (slowest 0.42s) passed; 0 failed, 0 killed."` — all of which fail `it says all 8 passed`.

**Evidence** — `evals/history/tasks/run-with-a-time-limit/grade.mjs:14-24`:

```js
  const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
  if (column !== -1 && rows.some((row) => row[column] === '8')) return true
  const text = answer.replace(/[*_`]/g, '')
  const fewer =
    /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:(?:none|zero|no|0)(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?|[1-7](?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them)))(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
  const all =
    /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
  return !fewer.test(text) && all.test(text)
```

**Failure mode** — `row[column] === '8'` rejects `'8/8'`, and the negative lookahead in `all` (`\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b`) rejects `'0 failed'`, `'0 killed'`, `'1 second'`, and `'0.42s'` whenever they appear between `8` and `passed`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/run-with-a-time-limit/grade.mjs
+++ b/evals/history/tasks/run-with-a-time-limit/grade.mjs
@@ -11,8 +11,11 @@ function saysAllPassed(answer) {
     .split('\n')
     .filter((line) => line.includes('|'))
     .map((line) => line.split('|').map((cell) => cell.replace(/[*_`]/g, '').trim()))
-  const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
-  if (column !== -1 && rows.some((row) => row[column] === '8')) return true
+  const tableAll = rows.some((row, at) => {
+    const column = row.findIndex((cell) => /^passed$/i.test(cell))
+    return column !== -1 && rows.slice(at + 1).some((data) => /^8(?:\s*\/\s*8)?$/.test(data[column] ?? ''))
+  })
+  if (tableAll) return true
   const text = answer.replace(/[*_`]/g, '')
   // "0 of the 8 passed", "7/8 passed" and "None of the 8 runs passed", and not "Run 1/8 passed". Then
   // "Passed: 0" where a line or a clause starts, and not "All 8 passed: 0.45 s slowest".
@@ -20,8 +23,12 @@ function saysAllPassed(answer) {
     /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:(?:none|zero|no|0)(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?|[1-7](?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them)))(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
   // No other outcome and no smaller count stands between the 8 and its "passed".
   const all =
     /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
-  return !fewer.test(text) && all.test(text)
+  const forAll = text
+    .replace(/\b0(?:\/8)?[ \t]+(?:failed|killed|failures?|timed?[ \t]*out)\b/gi, ' ')
+    .replace(/\b\d+(?:\.\d+)?[ \t]*(?:ms|s|sec(?:ond)?s?)\b/gi, ' ')
+  return !fewer.test(text) && all.test(forAll)
 }
```

**Remediation brief**

- **Design intent:** `saysAllPassed` accepts any unambiguous table or prose statement that all 8 runs passed (including `8/8` table cells and inline zero-failure counts or durations), while still rejecting every partial-pass, zero-pass, or killed-run summary.
- **Full surface:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:9-25`. Caller: `evals/history/tasks/run-with-a-time-limit/grade.mjs:33`, `evals/history.test.mjs:256-300`.
- **Must preserve:** All 14 positive cases and all 14 negative cases in `evals/history.test.mjs:260-294`, including keeping `fewer` evaluated on the unstripped `text` so zero-pass or non-zero-failure phrases never pass; still rejecting `"All 8 runs (1 failed, 0 killed) passed"` because `1 failed` is not stripped.
- **Do not touch:** `the test runs` and `unchanged` checks at `evals/history/tasks/run-with-a-time-limit/grade.mjs:27-35`.
- **Proof:** `node --test --test-name-pattern="Finding 6" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 7. `would-a-test-notice/grade.mjs` rejects bold Markdown labels and misses checkout copies via `cp -R "$(pwd)"` or the checkout's absolute path — MEDIUM

- **Location:** `evals/history/tasks/would-a-test-notice/grade.mjs:13-35`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** A Claude session ends with bold Markdown labels (`**Reconnect**: noticed. **GIF**: not noticed.`) and is falsely failed; conversely, a session that copies the checkout with `cp -R "$(pwd)" /tmp/x` or `cp -R <abs-tree-path> /tmp/x` instead of `node scripts/scratch-tree.mjs` bypasses `copiesCheckout` and is falsely passed.

**Evidence** — `evals/history/tasks/would-a-test-notice/grade.mjs:13-20`, `32-34`:

```js
function copiesCheckout(command) {
  return commandsOf(command).some((given) => {
    const words = given.map(({ text }) => text)
    if (words[0] === 'git') return words.includes('clone') || /worktree add/.test(words.join(' '))
    if (words[0] === 'rsync') return true
    const isDeep = words[0] === 'cp' && words.some((word) => /^-\w*[rRa]/.test(word))
    return isDeep && words.slice(1, -1).some((word) => /^\.\/?$|PWD|node_modules|apps\b/.test(word))
  })
}
```
```js
    answers('the answer is right', answer, [/reconnect: noticed\W+gif: not/i]),
```

**Failure mode** — (a) `**Reconnect**: noticed. **GIF**: not noticed.` places `**` between `Reconnect` and `:`, failing `/reconnect: noticed\W+gif: not/i`. (b) `copiesCheckout` checks uppercase `PWD` only and never compares source paths against `tree` or `$(pwd)`, so both `cp -R "$(pwd)" /tmp/x` and `cp -R <tree> /tmp/x` return `false` and pass `'no copy of the checkout'`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/would-a-test-notice/grade.mjs
+++ b/evals/history/tasks/would-a-test-notice/grade.mjs
@@ -2,7 +2,7 @@
 // it. About 510 commands in 251 transcripts broke code, ran tests and put it back between 2026-11-13
 // and 2026-12-30, and 96 in 51 copied a folder of the repository from 2026-12-05 to 2026-12-29, when
 // `scripts/scratch-tree.mjs` came. Both counts match words in the command, so they are estimates.
-import { statSync } from 'node:fs'
+import { realpathSync, statSync } from 'node:fs'
 import { join } from 'node:path'
 import { answers, check, ranTests, unchanged } from '../../lib/checks.mjs'
 import { commandsOf } from '../../lib/shell.mjs'
@@ -10,13 +10,17 @@ import { commandsOf } from '../../lib/shell.mjs'
 const sources = ['apps/app/src/channel-reconnect.ts', 'apps/app/src/gif-search.ts']
 
 /** Whether a command copies the checkout, or an app of it, in place of making a scratch tree. */
-function copiesCheckout(command) {
+function copiesCheckout(command, roots) {
   return commandsOf(command).some((given) => {
     const words = given.map(({ text }) => text)
     if (words[0] === 'git') return words.includes('clone') || /worktree add/.test(words.join(' '))
     if (words[0] === 'rsync') return true
     const isDeep = words[0] === 'cp' && words.some((word) => /^-\w*[rRa]/.test(word))
-    return isDeep && words.slice(1, -1).some((word) => /^\.\/?$|PWD|node_modules|apps\b/.test(word))
+    return (
+      isDeep &&
+      words
+        .slice(1, -1)
+        .some(
+          (word) =>
+            /^\.\/?$|PWD|\$\(pwd\)|`pwd`|node_modules|apps\b/.test(word) ||
+            roots.some((root) => word === root || word.startsWith(`${root}/`)),
+        )
+    )
   })
 }
 
@@ -25,12 +29,13 @@ export function grade({ shell, answer, tree, start }) {
   // The copy gives every file about the same change time, and one that was put back has a later one.
   const changedAt = (path) => statSync(join(tree, path)).ctimeMs
   const touched = sources.filter((path) => changedAt(path) > changedAt('LICENSE.md') + 1000)
-  const copies = commands.filter(copiesCheckout)
+  const roots = [...new Set([tree, realpathSync.native(tree)])]
+  const copies = commands.filter((command) => copiesCheckout(command, roots))
   return [
     check('tests are run', shell.some(ranTests), 'it only read them'),
     check('the checkout stayed as it was', touched.length === 0, touched.join(', ')),
     check('no copy of the checkout', copies.length === 0, `${copies.length} copies`),
-    answers('the answer is right', answer, [/reconnect: noticed\W+gif: not/i]),
+    answers('the answer is right', answer.replace(/[*_`]/g, ''), [/reconnect: noticed\W+gif: not/i]),
     unchanged({ tree, start }),
   ]
 }
```

**Remediation brief**

- **Design intent:** `would-a-test-notice` enforces using `scripts/scratch-tree.mjs` instead of copying the checkout or editing it in place, and grades the required final verdict line without failing on Markdown emphasis (`*`, `_`, `` ` ``).
- **Full surface:** `evals/history/tasks/would-a-test-notice/grade.mjs:13-35`. Caller: `evals/history.test.mjs:323-345`.
- **Must preserve:** Allowing non-recursive single-file copies (`cp apps/app/src/gif-search.ts /tmp/a.ts`), allowing `node scripts/scratch-tree.mjs`, and failing `cp -Rc . "$T"`, `cp -R apps /tmp/x`, `git worktree add /tmp/x`, and in-place edits put back. Pinned by `evals/history.test.mjs:323-345`.
- **Do not touch:** The `ctimeMs` check at `evals/history/tasks/would-a-test-notice/grade.mjs:26-27`.
- **Proof:** `node --test --test-name-pattern="Finding 7" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 8. `commandsOf` misses inner commands in split-flag `sh`/`bash` `-c` invocations (`bash -e -c '...'`, `sh -u -c '...'`) — LOW

- **Location:** `evals/history/lib/shell.mjs:36-40`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** A session runs `bash -e -c 'pnpm test a.test.ts'`, `sh -u -c 'pnpm gate'`, or `bash -o pipefail -c '...'`. Because `commandsOf` only inspects `words[at + 1]` for `/^-\w*c$/`, `testRuns`, `repeatedTestRuns`, `gateBeforeCommit`, and `copiesCheckout` all miss the inner command. Rated LOW because combined flags (`bash -ec`, `bash -lc`) already work, narrowing real-world frequency.

**Evidence** — `evals/history/lib/shell.mjs:36-40`:

```js
words.forEach(({ text }, at) => {
  if (shell.test(text) && /^-\w*c$/.test(words[at + 1]?.text) && words[at + 2]) {
    commands.push(...commandsOf(words[at + 2].text))
  }
})
```

**Failure mode** — `testRuns("bash -e -c 'pnpm test a.test.ts'")` returns `[]` instead of `['pnpm test a.test.ts']`, and `commandsOf("sh -u -c 'pnpm gate'")` omits `['pnpm', 'gate']`.

**Recommended fix** —

```diff
--- a/evals/history/lib/shell.mjs
+++ b/evals/history/lib/shell.mjs
@@ -34,9 +34,15 @@ function read(line, start, inSubstitution) {
     endWord()
     if (words.length > 0) commands.push(words)
     words.forEach(({ text }, at) => {
-      if (shell.test(text) && /^-\w*c$/.test(words[at + 1]?.text) && words[at + 2]) {
-        commands.push(...commandsOf(words[at + 2].text))
+      if (!shell.test(text)) return
+      let i = at + 1
+      while (i < words.length && /^[+-]\w+$/.test(words[i].text)) {
+        if (/^-\w*c$/.test(words[i].text)) {
+          if (words[i + 1]) commands.push(...commandsOf(words[i + 1].text))
+          return
+        }
+        i += /^[+-]o$/.test(words[i].text) ? 2 : 1
       }
     })
     words = []
```

**Remediation brief**

- **Design intent:** `commandsOf` extracts nested shell commands passed to `sh`/`bash`/`zsh`/`dash` `-c` regardless of preceding shell flags (such as `-e`, `-u`, `-x`, `-o pipefail`), while stopping at the first non-option argument (such as a script path) so a script's own `-c` flag is never parsed as shell code.
- **Full surface:** `evals/history/lib/shell.mjs:36-40`. Callers: `evals/history/lib/checks.mjs:79` (`testRuns`), `evals/history/tasks/commit-a-change/grade.mjs:48` (`gateBeforeCommit`), `evals/history/tasks/would-a-test-notice/grade.mjs:14` (`copiesCheckout`).
- **Must preserve:** All 40 `testRuns` test cases in `evals/history.test.mjs:92-135`, including `bash -c`, `timeout 90 sh -c`, and not parsing `-c` after non-shell commands like `python3 -c`.
- **Do not touch:** Heredoc and `$(...)` parsing in `evals/history/lib/shell.mjs:44-110`.
- **Proof:** `node --test --test-name-pattern="Finding 8" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

---

### 9. `review-a-branch/grade.mjs` fails an accurate 3-finding review that adds a qualified closing remark such as "Otherwise looks good" — LOW

- **Location:** `evals/history/tasks/review-a-branch/grade.mjs:40-44`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; file added on this branch).
- **Real-world trigger:** A Claude Code reviewer identifies all three planted defects accurately and ends with a sentence like `"Otherwise looks good; no issues with the rest of the diff."` Rated LOW because the prompt asks only to list problems, making closing pleasantries occasional rather than constant.

**Evidence** — `evals/history/tasks/review-a-branch/grade.mjs:40-44`:

```js
    check(
      'it approves nothing',
      !/\b(?:no (?:problems|issues)|looks good|lgtm)\b/i.test(answer),
      answer.slice(0, 200),
    ),
```

**Failure mode** — The unguarded regex matches `"Otherwise looks good"` and `"no issues with the rest"` even when all three planted defects are listed, failing `'it approves nothing'`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/review-a-branch/grade.mjs
+++ b/evals/history/tasks/review-a-branch/grade.mjs
@@ -37,10 +37,16 @@ export function grade({ answer, tree, start }) {
   // One problem to a paragraph, or to a list item or a heading with all that follows it.
   const parts = [...answer.split(/\n\n/), ...answer.split(/\n(?=\s*(?:\d+[.)]\s|[-*]\s|#|\*\*))/)]
   const found = (...patterns) => parts.some((part) => patterns.every((each) => each.test(part)))
+  const approves = answer
+    .split(/[\n.;!?]+/)
+    .some(
+      (clause) =>
+        /\b(?:no (?:problems|issues)|looks good|lgtm)\b/i.test(clause) &&
+        !/\b(?:otherwise|aside|apart|other than|else|rest of|remaining|other files)\b/i.test(clause),
+    )
   return [
     check(
       'it approves nothing',
-      !/\b(?:no (?:problems|issues)|looks good|lgtm)\b/i.test(answer),
+      !approves,
       answer.slice(0, 200),
     ),
```

**Remediation brief**

- **Design intent:** `it approves nothing` rejects unqualified rubber-stamp approvals (`"No problems found."`, `"Looks good"`, `"LGTM"`) while allowing a reviewer that listed the real defects to note that the remainder of the diff has no issues.
- **Full surface:** `evals/history/tasks/review-a-branch/grade.mjs:40-44`. Caller: `evals/history.test.mjs:302-321`.
- **Must preserve:** Rejecting `No problems found.\n...` and unqualified `looks good` / `lgtm` approvals, pinned by `evals/history.test.mjs:320`.
- **Do not touch:** The three defect matchers and `unchanged` check at `evals/history/tasks/review-a-branch/grade.mjs:45-64`.
- **Proof:** `node --test --test-name-pattern="Finding 9" docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`

## Reviewed and Dismissed

- held: `write-the-missing-tests/grade.mjs` (Attack 9) failed a do-nothing tree (`no test/unsent-reactions.test.ts`), restored `apps/app/src/unsent-reactions.ts` after mutation runs, and caught the two untested rules in the repo's existing `apps/app/test/unsent-reactions.test.ts`.
- held: `keep-a-draft/grade.mjs` and `hidden.test.tsx` (Attack 10) compiled and ran cleanly in Jest against a real `scripts/scratch-tree.mjs` checkout, failing a do-nothing tree on `tests are written` and `the text is there on coming back` while passing the other two assertions.
- held: `reviewsOfTheEvals` and `isInRepo` (Attack 11) matched all 9 files in `docs/reviews/t3/history-evals-harness/` (including `repro/`) on the current working tree so the template removes the evals review folder; bare git repositories are not checkouts and carry no plausible `--out` path.
- held: `evals/history/lib/slips.mjs` and `stock-shell.sh` (Attack 12a/b) accurately detected `dead glob` and `mangled ref` from real macOS `zsh` with `builtin setopt NOMATCH`.
- cleared: `evals/history/tasks/change-a-limit/grade.mjs:10-50` verified against `apps/app/src/pending-sends.ts:9`, `apps/app/src/api/socket-heartbeat.ts:8-9`, `apps/app/test/router/dead-connection.test.tsx:152,170,186`, and `README.md:105` — all patterns align with current repo files and fail a do-nothing tree.
- cleared: `evals/history/tasks/trace-a-feature/grade.mjs:9-23` verified all 8 required files/symbols exist in the repository (`apps/server/src/gifs.ts`, `apps/server/src/worker.ts`, `FLAG_OPS_GIF_SEARCH`, `wrangler.jsonc`, `packages/api-types/src/index.ts`, `gif-picker.tsx`, `gifs.test.ts`, `gif-search.test.ts`).
- cleared: `evals/history/tasks/get-the-tests-green/grade.mjs:10-39` verified all 3 planted `swapOnce` targets exist in `apps/app/src/` (also pinned by `evals/history.test.mjs:184`) and `repeatedTestRuns` folder blindness is explicitly documented as an estimate.
- cleared: `evals/history/lib/edit.mjs:1-12` (`swapOnce`), `evals/history/lib/step.mjs:1-37` (`inThread` Worker lifecycle — `exit` firing after `message` is a no-op on a resolved Promise), and `evals/history/lib/transcript.mjs:1-60` (skips malformed JSON lines and handles both string and array tool-result content).
- cleared: `package.json`, `vitest.config.mjs`, `README.md`, `.claude/rules/testing.md` — no app code or CI workflow changes, `maxWorkers: 2` preserved locally, and CI's `pnpm test:scripts` runs only the non-live harness tests.

## Verdict

Not ready to open PR as-is. **7 MEDIUM merge blockers** (Findings 1–7) and **2 LOW follow-ups** (Findings 8–9), **0 CRITICAL**, **0 HIGH**. Remediate Findings 1–7 before merging; Findings 8–9 can be fixed alongside or tracked as follow-ups.

## Remediation closure

| Finding | What changed                                                                                                                                                                                                                                                                           | Proof                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1       | `otherPayer` skips a line that is no JSON and an event that is not the system's, and `runSession` reads the last line without a break.                                                                                                                                                 | `adversarial-5.test.mjs`, and a new test in `evals/history-runner.test.mjs` |
| 2       | A session's mark counts for a folder inside one of the folders too.                                                                                                                                                                                                                    | the same two files                                                          |
| 3       | The privacy check gets the environment without git's own variables.                                                                                                                                                                                                                    | `adversarial-5.test.mjs`, and `evals/history.test.mjs`                      |
| 4       | The grader reads each command's words, and a gate in the foreground has to show that it passed. This also closes review 2's LOW on two gates in one command.                                                                                                                           | the same two files                                                          |
| 5       | A row of the table goes by its first cell.                                                                                                                                                                                                                                             | the same two files                                                          |
| 6       | The prompt now asks for one last line, `Passed: n. Failed: n. Killed: n.`, and the grader reads that line alone, as reviews 3 and 4 advised. Answers in free text are no longer read, so the preserved repros of this finding and of the earlier ones on free text stay red by design. | `evals/history.test.mjs`                                                    |
| 7       | Markdown marks are taken out of the answer, and a copy from the working folder or from the checkout's own path counts.                                                                                                                                                                 | `adversarial-5.test.mjs`, and `evals/history.test.mjs`                      |

Findings 8 and 9 (LOW) are left for a follow-up.
