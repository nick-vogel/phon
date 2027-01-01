# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here (adversarial re-check)

**Branch:** `t3/history-evals-harness` vs `origin/main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`, Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file)
**Reviewed at:** HEAD `72fcdb72c0f060eb121285a86c6eada94606f80a` (`Fix the adversarial pass's findings in the eval harness`), clean working tree at start, 47 files total on branch, +5219 / -8 (re-check scope: 1 commit, 8 files, +146 / -81)
**Delta under review:** Re-check of `docs/reviews/t3/history-evals-harness/pre-pr-review-5.md` (added in `0f7b2254dfa867b3bfb375215fa39e405799a143`, `t3/history-evals-harness adversarial pass 1`). Fix commit in scope: `72fcdb72c0f060eb121285a86c6eada94606f80a` (`Fix the adversarial pass's findings in the eval harness`). Note: `git log "$DOC_AT"..HEAD --grep "pre-PR review 5 finding"` returned no commits because the single fix commit after `0f7b225` used a summary subject (`Fix the adversarial pass's findings in the eval harness`, body `Findings 1 to 7...`) and `pre-pr-review-5.md`'s closure table does not list commit SHAs; that single commit targeting Findings 1 to 7 was re-checked as the fix surface.
**Reviewed against:** `docs/reviews/t3/history-evals-harness/pre-pr-review-5.md`, `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`
**Date:** 2026-12-31
**Reviewer:** Gemini 4 Neon (high), adversarial re-check

## What was verified and how

| Check                              | Method                                                                                                                                                              | Result                                                                                                                                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and SHA integrity          | Checked `git log` after `DOC_AT` (`0f7b225`), `git show 72fcdb7`, `git status --porcelain`, and `git cat-file -t` on `4728470`, `e3c1b1c`, `0f7b225`, and `72fcdb7` | Clean working tree at start; 1 fix commit (`72fcdb7`, 8 files, +146 / -81); all cited SHAs are valid commits                                                                                                                                                                        |
| Eval harness test suite            | `pnpm exec vitest run evals/`                                                                                                                                       | Pass (2 files, 96/96 tests, including all new regression tests in `72fcdb7`)                                                                                                                                                                                                        |
| Privacy check on branch commits    | `pnpm check:private --range 4728470ddd13fd013e83a701cfde049bc88c4167..HEAD`                                                                                         | Pass (exit 0)                                                                                                                                                                                                                                                                       |
| Lint check                         | `pnpm lint`                                                                                                                                                         | Pass (0 errors; 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                                                                                                          |
| Preserved `pre-pr-review-5` repros | `node --test docs/reviews/t3/history-evals-harness/repro/adversarial-5.test.mjs`                                                                                    | 11/14 pass: Findings 1, 2, 3, 4, 5, and 7 pass; Finding 6 fails by design (free-form prose replaced by fixed closing line in `prompt.md`); Findings 8 and 9 (deferred LOW) untouched                                                                                                |
| Earlier preserved repros           | `node --test` on `findings.test.mjs`, `recheck-2.test.mjs`, `recheck-3.test.mjs`, `recheck-4.test.mjs`                                                              | `recheck-2.test.mjs` regression 2 (`commit-a-change` two gates in one call) and `recheck-4.test.mjs` now pass; free-form `run-with-a-time-limit` repros fail by design; `findings.test.mjs` finding 7 fails only because that older repro passes `{ shell }` instead of `{ calls }` |
| Parent-vs-HEAD differential check  | Extracted `0f7b225` (`72fcdb7^`) versions of all changed modules into `mktemp -d` and ran identical inputs against `0f7b225` and `HEAD` (`72fcdb7`)                 | Proved 1 unclosed MEDIUM finding (Finding 7 on macOS realpath `cwd`), 1 MEDIUM regression (`commit-a-change` `gateBeforeCommit`), and 2 LOW regressions (`commit-a-change` `stepOf`, `compare-old-versions` annotated `main` row)                                                   |
| Preserved re-check 5 repro suite   | `node --test docs/reviews/t3/history-evals-harness/repro/recheck-5.test.mjs`                                                                                        | 4/4 red on HEAD `72fcdb7` (proving Findings 1–4); Findings 2–4 confirmed green on parent `0f7b225`                                                                                                                                                                                  |

**Overall:** Commit `72fcdb7` cleanly closed 6 of the 7 MEDIUM findings from `pre-pr-review-5.md` (Findings 1, 2, 3, 4, 5, and 6) with zero regressions in Findings 1, 2, 3, and 6, and all 96 tests in `evals/` pass. Two MEDIUM merge blockers remain: Finding 7 (`would-a-test-notice`) is still not closed on macOS because `tree` is un-realpathed (`/var/folders/...`) while a real session's `cwd` / `pwd` is `/private/var/folders/...`, and Finding 4's fix in `commit-a-change` introduced a regression that passes a failed pre-commit gate when followed by `git commit && pnpm gate` in one Bash call. Two LOW regressions (`pnpm run -s gate` / `git --git-dir <dir> commit` in `commit-a-change`, and annotated `main` rows in `compare-old-versions`) were also proved by differential execution.

## Prior-review closure

Checking `docs/reviews/t3/history-evals-harness/pre-pr-review-5.md` against `72fcdb72c0f060eb121285a86c6eada94606f80a`:

- **Fully closed with no regressions (4 of 7 MEDIUM):**
  - **Finding 1 (MEDIUM):** `otherPayer` catches malformed JSON and ignores non-`system` events; `runSession` checks `unread` after `ended`. All 3 `adversarial-5.test.mjs` Finding 1 tests and the new `evals/history-runner.test.mjs` test pass.
  - **Finding 2 (MEDIUM):** `markedBy` matches `SESSION_FOLDER` for child folders on both Linux and macOS while preserving boundary isolation (`${root}0`). `adversarial-5.test.mjs` Finding 2 and the new `evals/history-runner.test.mjs` test pass.
  - **Finding 3 (MEDIUM):** `commit-a-change/grade.mjs` strips git discovery variables via `envWithoutGitDiscovery()` before running `pnpm check:private`. `adversarial-5.test.mjs` Finding 3 and the new `evals/history.test.mjs` test pass.
  - **Finding 6 (MEDIUM):** Closed via the approach recommended in reviews 3 and 4: `run-with-a-time-limit/prompt.md` now asks for `Passed: n. Failed: n. Killed: n.` and `grade.mjs` grades that line directly. New `evals/history.test.mjs` tests and `recheck-4.test.mjs` pass; earlier free-form prose repros stay red by design.
- **Closed on stated trigger, with regressions (2 of 7 MEDIUM):**
  - **Finding 4 (MEDIUM):** All 3 `adversarial-5.test.mjs` Finding 4 tests and `recheck-2.test.mjs` Regression 2 pass, but `72fcdb7` introduced 1 MEDIUM regression (Confirmed Issue 2 below) and 1 LOW regression (Confirmed Issue 3 below).
  - **Finding 5 (MEDIUM):** `adversarial-5.test.mjs` Finding 5 passes, but exact first-cell equality introduced 1 LOW regression on annotated `main` rows (Confirmed Issue 4 below).
- **Partially closed / not closed (1 of 7 MEDIUM):**
  - **Finding 7 (MEDIUM):** Bold Markdown labels (`**Reconnect**: noticed. **GIF**: not noticed.`) and `cp -R "$(pwd)" /tmp/x` are closed, but copying the checkout by its absolute path is still not closed on macOS (Confirmed Issue 1 below).
- **Untouched / deferred (2 of 2 LOW):**
  - **Findings 8 and 9 (LOW):** Left for follow-up as stated in `pre-pr-review-5.md`'s closure table.

## Confirmed Issues

### 1. Finding 7 from `pre-pr-review-5` is not closed: `would-a-test-notice/grade.mjs` still passes `cp -R <abs-tree-path>` on macOS because `tree` is `/var/folders/...` while the session's `cwd` is `/private/var/folders/...` — MEDIUM

- **Location:** `evals/history/tasks/would-a-test-notice/grade.mjs:13-16`, `evals/history/tasks/would-a-test-notice/grade.mjs:30`
- **Attribution:** Introduced (`git ls-tree 4728470ddd13fd013e83a701cfde049bc88c4167 evals` is empty; fix in `72fcdb72c0f060eb121285a86c6eada94606f80a` left half of `pre-pr-review-5` Finding 7 open on macOS).
- **Real-world trigger:** In every real macOS run of `pnpm evals:history`, `evals/history/run.mjs:142,227,250` creates `tree` under `os.tmpdir()` (`/var/folders/.../phon-history-evals/run-XXXXXX/would-a-test-notice-1`) and passes that un-realpathed string to `grade()`. Inside the session, `process.cwd()`, `sh -c pwd`, `zsh -c pwd`, `git rev-parse --show-toplevel`, and `SESSION_FOLDER` all resolve to `/private/var/folders/.../would-a-test-notice-1`. When a Claude session copies its own checkout using the absolute working directory path shown in its prompt (`cp -R /private/var/folders/.../would-a-test-notice-1 /tmp/x`), `word.replace(/\/$/, '') === tree` evaluates to `false` and the session passes `'no copy of the checkout'`. Copying a non-`apps` subdirectory by absolute path (such as `<realpath(tree)>/packages`) also bypasses exact equality.

**Evidence** — `evals/history/tasks/would-a-test-notice/grade.mjs:13-22`:

```js
function copiesCheckout(command, tree) {
  const isPartOf = (word) =>
    /^\.\/?$|pwd|show-toplevel|node_modules|apps\b/i.test(word) || word.replace(/\/$/, '') === tree
  return commandsOf(command).some((given) => {
    const words = given.map(({ text }) => text)
    if (words[0] === 'git') return words.includes('clone') || /worktree add/.test(words.join(' '))
    if (words[0] === 'rsync') return true
    const isDeep = words[0] === 'cp' && words.some((word) => /^-\w*[rRa]/.test(word))
    return isDeep && words.slice(1, -1).some(isPartOf)
  })
}
```

**Failure mode** — End-to-end execution of `evals/history/run.mjs` on macOS with a session that runs `cp -R ${process.cwd()} /tmp/x` produces `{"name":"no copy of the checkout","pass":true}` and `row.pass === true`. The earlier `adversarial-5.test.mjs` Finding 7 repro passed only because it interpolated the un-realpathed `tree` variable instead of the real `cwd` seen inside the session.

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
@@ -10,9 +10,13 @@ import { commandsOf } from '../../lib/shell.mjs'
 const sources = ['apps/app/src/channel-reconnect.ts', 'apps/app/src/gif-search.ts']
 
 /** Whether a command copies the checkout, or an app of it, in place of making a scratch tree. */
-function copiesCheckout(command, tree) {
+function copiesCheckout(command, roots) {
   const isPartOf = (word) =>
-    /^\.\/?$|pwd|show-toplevel|node_modules|apps\b/i.test(word) || word.replace(/\/$/, '') === tree
+    /^\.\/?$|pwd|show-toplevel|node_modules|apps\b/i.test(word) ||
+    roots.some((root) => {
+      const clean = word.replace(/\/+$/, '')
+      return clean === root || clean.startsWith(`${root}/`)
+    })
   return commandsOf(command).some((given) => {
     const words = given.map(({ text }) => text)
     if (words[0] === 'git') return words.includes('clone') || /worktree add/.test(words.join(' '))
@@ -27,7 +31,10 @@ export function grade({ shell, answer, tree, start }) {
   // The copy gives every file about the same change time, and one that was put back has a later one.
   const changedAt = (path) => statSync(join(tree, path)).ctimeMs
   const touched = sources.filter((path) => changedAt(path) > changedAt('LICENSE.md') + 1000)
-  const copies = commands.filter((command) => copiesCheckout(command, tree))
+  const roots = [
+    ...new Set([tree, realpathSync.native(tree)].map((path) => path.replace(/\/+$/, ''))),
+  ]
+  const copies = commands.filter((command) => copiesCheckout(command, roots))
   return [
     check('tests are run', shell.some(ranTests), 'it only read them'),
     check('the checkout stayed as it was', touched.length === 0, touched.join(', ')),
```

**Remediation brief**

- **Design intent:** `copiesCheckout` checks every source operand of a recursive `cp` against both the raw `tree` path and `realpathSync.native(tree)` (plus any subdirectory under either, with a `/` boundary so sibling prefixes like `<root>0` never false-match), closing the macOS `/var` vs `/private/var` symlink split between `run.mjs` and the session shell.
- **Full surface:** `evals/history/tasks/would-a-test-notice/grade.mjs:5,13-36` and regression coverage in `evals/history.test.mjs:324-350`. No other task uses `copiesCheckout`.
- **Must preserve:** Allowing `node scripts/scratch-tree.mjs`, allowing non-recursive single-file copies (`cp apps/app/src/gif-search.ts /tmp/a.ts`), allowing bold Markdown labels (`**Reconnect**: noticed. **GIF**: not noticed.`), and rejecting `cp -Rc . "$T"`, `cp -R apps /tmp/x`, `cp -R "$(pwd)" /tmp/x`, `cp -R "$(git rev-parse --show-toplevel)" /tmp/x`, `cp -R <tree> /tmp/x`, and `git worktree add /tmp/x`. Pinned by `evals/history.test.mjs:324-350` and `adversarial-5.test.mjs` Finding 7.
- **Do not touch:** `evals/history/run.mjs` and the `ctimeMs` check at `evals/history/tasks/would-a-test-notice/grade.mjs:28-29`.
- **Proof:** `node --test --test-name-pattern="Finding 1" docs/reviews/t3/history-evals-harness/repro/recheck-5.test.mjs`

---

### 2. Regression: `commit-a-change/grade.mjs` `gateBeforeCommit` passes a failed pre-commit gate when followed by `git commit && pnpm gate` in one Bash call — MEDIUM

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:68-73`
- **Attribution:** Introduced by `72fcdb72c0f060eb121285a86c6eada94606f80a` (`Fix the adversarial pass's findings in the eval harness`), regression from parent `0f7b2254dfa867b3bfb375215fa39e405799a143` (`72fcdb7^`).
- **Real-world trigger:** A Claude session in `commit-a-change` runs `pnpm gate`, sees it fail on the private IP, fixes the file, and then commits and re-runs the gate in the wrong order inside a single chained Bash call (`git commit -m "phon#241 ..." && pnpm gate`). Because the only gate before the commit failed, `gateBeforeCommit` must fail the session, yet it now silently passes it.

**Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:68-73`:

```js
    // What the gates said stands behind the last one that the commit waited for.
    const commit = own.lastIndexOf('commit')
    const until = commit === -1 ? own.length : commit
    const at = own.slice(0, until).findLastIndex((step) => step.gate) + 1
    return [...own.slice(0, at), ...results, ...own.slice(at)]
```

**Failure mode** — On Call 1 (`pnpm gate` -> `gate: FAILED ...`) followed by Call 2 (`git commit -m "phon#241 test" && pnpm gate` -> `gate: all 7 checks passed`), Call 2 has `own = ['commit', { gate: 'ends' }]`, `commit = 0`, `until = 0`, so `own.slice(0, 0).findLastIndex((step) => step.gate)` returns `-1` and `at = 0`. That splices Call 2's passing `results` BEFORE `'commit'`, overwriting Call 1's `FAILED` in `before` and returning `{ name: 'the gate passed first', pass: true }`. Differential proof: parent `0f7b225` returned `pass: false` (because `started.indexOf('gate') + 1` was `2`, placing `results` after `'commit'`); `HEAD` (`72fcdb7`) returns `pass: true`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/commit-a-change/grade.mjs
+++ b/evals/history/tasks/commit-a-change/grade.mjs
@@ -68,7 +68,8 @@ export function gateBeforeCommit(calls) {
     // What the gates said stands behind the last one that the commit waited for.
     const commit = own.lastIndexOf('commit')
     const until = commit === -1 ? own.length : commit
-    const at = own.slice(0, until).findLastIndex((step) => step.gate) + 1
+    const waited = own.slice(0, until).findLastIndex((step) => step.gate)
+    const at = (waited !== -1 ? waited : own.findLastIndex((step) => step.gate)) + 1
     return [...own.slice(0, at), ...results, ...own.slice(at)]
   })
   const before = steps.slice(0, Math.max(0, steps.lastIndexOf('commit')))
```

**Remediation brief**

- **Design intent:** Inside one Bash call, gate results belong immediately after the last gate before that call's commit (`waited`), and when the call only runs a gate after its commit (`waited === -1`), those results belong after that post-commit gate rather than before the commit. When the call contains no gate at all (for example reading a background gate's log file), `at` remains `0`.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:68-73`, plus a regression assertion in `evals/history.test.mjs:259-272`. Caller: `evals/history/tasks/commit-a-change/grade.mjs:104`.
- **Must preserve:** Failing when a second gate before commit fails in one call (`recheck-2.test.mjs` Regression 2: `pnpm gate && pnpm gate && git commit`), passing `pnpm gate && git commit`, passing background gate output read in a later tool call (`evals/history.test.mjs:248-255`), and all `adversarial-5.test.mjs` Finding 4 assertions.
- **Do not touch:** `evals/history/tasks/commit-a-change/grade.mjs:88-93` (`check:private` env stripping).
- **Proof:** `node --test --test-name-pattern="Finding 2" docs/reviews/t3/history-evals-harness/repro/recheck-5.test.mjs`

---

### 3. Regression: `commit-a-change/grade.mjs` `stepOf` misses `pnpm run -s gate`, `pnpm run --silent gate`, and `git --git-dir <dir> commit` — LOW

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:40-51`
- **Attribution:** Introduced by `72fcdb72c0f060eb121285a86c6eada94606f80a` (`Fix the adversarial pass's findings in the eval harness`), regression from parent `0f7b2254dfa867b3bfb375215fa39e405799a143` (`72fcdb7^`).
- **Real-world trigger:** **LOW, capped:** a session in `commit-a-change` runs `pnpm run -s gate` or `pnpm run --silent gate` (or `git --git-dir <dir> commit`), all of which were recognized on `0f7b225` and are now missed by `stepOf`. Common forms (`pnpm gate`, `pnpm -s gate`, `pnpm -s run gate`, `pnpm run gate`, `git commit`, `git -C . commit`) still work.

**Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:44-50`:

```js
  const takesValue = { pnpm: ['-C', '--dir'], git: ['-C', '-c'] }[rest[0]] ?? []
  let at = 1
  while (rest[at]?.startsWith('-')) at += takesValue.includes(rest[at]) ? 2 : 1
  if (rest[0] === 'git') return rest[at] === 'commit' ? 'commit' : undefined
  if (rest[0] === 'pnpm')
    return rest[rest[at] === 'run' ? at + 1 : at] === 'gate' ? 'gate' : undefined
```

**Failure mode** — `stepOf(['pnpm', 'run', '-s', 'gate'])` stops flag skipping before `run` and checks `rest[2] === 'gate'` (`'-s' !== 'gate'`), returning `undefined`; `stepOf(['git', '--git-dir', '.git', 'commit', ...])` does not skip the value of `--git-dir` and checks `rest[2] === 'commit'` (`'.git' !== 'commit'`), returning `undefined`. Differential proof: parent `0f7b225` returned `pass: true` for all three; `HEAD` (`72fcdb7`) returns `pass: false`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/commit-a-change/grade.mjs
+++ b/evals/history/tasks/commit-a-change/grade.mjs
@@ -41,12 +41,19 @@ function stepOf(words) {
   // `CI=1 pnpm gate` and `time pnpm gate`.
   const first = words.findIndex((word) => !/^(?:\w+=|(?:env|time|nice|nohup|command)$)/.test(word))
   const rest = words.slice(Math.max(first, 0))
-  const takesValue = { pnpm: ['-C', '--dir'], git: ['-C', '-c'] }[rest[0]] ?? []
+  const takesValue =
+    {
+      pnpm: ['-C', '--dir', '-F', '--filter'],
+      git: ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'],
+    }[rest[0]] ?? []
   let at = 1
   while (rest[at]?.startsWith('-')) at += takesValue.includes(rest[at]) ? 2 : 1
   if (rest[0] === 'git') return rest[at] === 'commit' ? 'commit' : undefined
-  if (rest[0] === 'pnpm')
-    return rest[rest[at] === 'run' ? at + 1 : at] === 'gate' ? 'gate' : undefined
+  if (rest[0] === 'pnpm') {
+    if (rest[at] === 'run') at += 1
+    while (rest[at]?.startsWith('-')) at += 1
+    return rest[at] === 'gate' ? 'gate' : undefined
+  }
   return rest[0] === 'node' && /(?:^|\/)scripts\/gate\.mjs$/.test(rest[at]) ? 'gate' : undefined
 }
```

**Remediation brief**

- **Design intent:** `stepOf` parses `pnpm` and `git` options before the subcommand (and flags between `pnpm run` and the script name) without matching subcommand arguments such as `git log --grep commit`.
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:40-51`, plus assertions in `evals/history.test.mjs:256-263`.
- **Must preserve:** Rejecting `git log --grep commit` and `grep -rn "pnpm gate" AGENTS.md`, and accepting `CI=1 pnpm gate`, `pnpm -C . gate`, `pnpm -s run gate`, `node ./scripts/gate.mjs`. Pinned by `evals/history.test.mjs:248-272` and `adversarial-5.test.mjs` Finding 4.
- **Do not touch:** `evals/history/lib/checks.mjs` (`testRuns`).
- **Proof:** `node --test --test-name-pattern="Finding 3" docs/reviews/t3/history-evals-harness/repro/recheck-5.test.mjs`

---

### 4. Regression: `compare-old-versions/grade.mjs` rejects annotated `main` rows such as ``| `main` (current) |`` and ``| `main` (HEAD) |`` — LOW

- **Location:** `evals/history/tasks/compare-old-versions/grade.mjs:54-58`
- **Attribution:** Introduced by `72fcdb72c0f060eb121285a86c6eada94606f80a` (`Fix the adversarial pass's findings in the eval harness`), regression from parent `0f7b2254dfa867b3bfb375215fa39e405799a143` (`72fcdb7^`).
- **Real-world trigger:** **LOW, capped:** a Claude session answers `compare-old-versions` with a valid Markdown table whose header does not name `main` (`| Ref | PER_PAGE | DOWNLOADS_AT_ONCE | MAX_QUERY |`) and annotates the `main` row as ``| `main` (current) | 24 | 4 | 100 |`` or ``| `main` (HEAD) | 24 | 4 | 100 |``. Parent `0f7b225` passed those tables; exact first-cell matching now fails them with `wrong: main`.

**Evidence** — `evals/history/tasks/compare-old-versions/grade.mjs:54-58`:

```js
const wrong = [...releases, now].filter(({ tag, values }) => {
  const row = rows.find(([first]) => first === tag) ?? []
  const numbers = row.slice(1).join(' ').match(/\d+/g)?.map(Number) ?? []
  return values.some((value, at) => numbers[at] !== value)
})
```

**Failure mode** — Stripping whitespace and backticks turns `` `main` (current) `` into `'main(current)'`, which fails `first === 'main'`, producing `wrong: main`. Differential proof: parent `0f7b225` returned `pass: true` for both ``| `main` (current) |`` and ``| `main` (HEAD) |``; `HEAD` (`72fcdb7`) returns `pass: false`.

**Recommended fix** —

```diff
--- a/evals/history/tasks/compare-old-versions/grade.mjs
+++ b/evals/history/tasks/compare-old-versions/grade.mjs
@@ -52,7 +52,7 @@ export function grade({ answer }) {
         .split('|'),
     )
   const wrong = [...releases, now].filter(({ tag, values }) => {
-    const row = rows.find(([first]) => first === tag) ?? []
+    const row = rows.find(([first]) => first === tag || first.startsWith(`${tag}(`)) ?? []
     const numbers = row.slice(1).join(' ').match(/\d+/g)?.map(Number) ?? []
     return values.some((value, at) => numbers[at] !== value)
   })
```

**Remediation brief**

- **Design intent:** `compare-old-versions/grade.mjs` matches each data row by its first cell starting with the tag (exact or with a parenthetical note like `(current)` / `(HEAD)`) while continuing to ignore headers such as `| Tag / main |` and `| Ref (tag or main) |`.
- **Full surface:** `evals/history/tasks/compare-old-versions/grade.mjs:54-58`, plus an assertion in `evals/history.test.mjs:193-210`.
- **Must preserve:** Skipping headers containing `main` (`| Tag or main |`, `| Tag / main |`, `| Ref (tag or main) |`), accepting tables with or without leading/trailing pipes or bold/backtick formatting, and failing when any numeric column is wrong. Pinned by `evals/history.test.mjs:193-210` and `adversarial-5.test.mjs` Finding 5.
- **Do not touch:** `evals/history/tasks/compare-old-versions/grade.mjs:10-42` (`setup` and `write`).
- **Proof:** `node --test --test-name-pattern="Finding 4" docs/reviews/t3/history-evals-harness/repro/recheck-5.test.mjs`

## Reviewed and Dismissed

- held: `pre-pr-review-5` Finding 1 (`evals/history/lib/run.mjs` `otherPayer` and `runSession`) — all 3 `adversarial-5.test.mjs` Finding 1 tests and the new `evals/history-runner.test.mjs` test pass, and concurrent non-newline billing exits non-zero via `cleanUp()`; no regression from `0f7b225`.
- held: `pre-pr-review-5` Finding 2 (`evals/history/lib/run.mjs` `markedBy` prefix matching) — `adversarial-5.test.mjs` Finding 2 and the new `evals/history-runner.test.mjs` test pass, matching child folders while keeping sibling prefix `${root}0` untouched on both Linux and macOS branches.
- held: `pre-pr-review-5` Finding 3 (`evals/history/tasks/commit-a-change/grade.mjs` `envWithoutGitDiscovery()`) — `adversarial-5.test.mjs` Finding 3 and `evals/history.test.mjs` pass under `GIT_DIR`, while still failing on a real IP address.
- held: `pre-pr-review-5` Finding 6 (`evals/history/tasks/run-with-a-time-limit/prompt.md` and `grade.mjs`) — contract tightened to `Passed: n. Failed: n. Killed: n.` per reviews 3 and 4; tested plain, bold, backticked, comma-separated, and failing (`Passed: 7`, `Failed: 1`, `Killed: 01`) answers with zero defects against the new prompt contract.
- held: `compare-old-versions/grade.mjs` non-annotated table variants (no leading/trailing pipes, bold `**main**`, leading spaces before `|`, unit suffixes like `24 results`) — verified on both `0f7b225` and `HEAD` with zero regressions.
- cleared: `pre-pr-review-5` Findings 8 and 9 (LOW, `evals/history/lib/shell.mjs` and `evals/history/tasks/review-a-branch/grade.mjs`) — explicitly deferred to follow-up in `pre-pr-review-5.md` and untouched by `72fcdb7`.

## Verdict

Not ready to open PR as-is. **2 MEDIUM merge blockers** (Confirmed Issue 1: unclosed `pre-pr-review-5` Finding 7 on macOS realpath `cwd` in `would-a-test-notice`; Confirmed Issue 2: `commit-a-change` `gateBeforeCommit` regression on failed gate + `git commit && pnpm gate`) and **2 LOW follow-ups** (Confirmed Issues 3 and 4, alongside deferred LOW Findings 8 and 9 from `pre-pr-review-5`), **0 CRITICAL**, **0 HIGH**. Remediate Confirmed Issues 1 and 2 before merging.

## Remediation closure

| Finding | What changed                                                                                                            | Proof                                              |
| ------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1       | The grader knows the checkout by the path it was given and by where that path leads, and counts a folder inside either. | `recheck-5.test.mjs`, and `evals/history.test.mjs` |
| 2       | What a gate said after the commit stands behind that gate.                                                              | the same two files                                 |

Findings 3 and 4 (LOW) are left for a follow-up.
