# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here (re-check 1)

**Branch:** `t3/history-evals-harness` vs `origin/main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`, Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file)
**Reviewed at:** HEAD `85a0641712a0edd6dd4c33cc1aa9783a764062d6` (Fix review 1's findings in the eval harness) + 0 files with uncommitted changes (39 files total on branch, +3468 / −8; re-check scope: 7 files, +97 / −53)
**Delta under review:** Re-check of `docs/reviews/t3/history-evals-harness/pre-pr-review-1.md` (added in `cbd4edb8abf174c251eb30c39fdf1c8ae4ec025b`, `t3/history-evals-harness pre-PR review 1`). Fix commit in scope: `85a0641712a0edd6dd4c33cc1aa9783a764062d6` (`Fix review 1's findings in the eval harness`). Note: `pre-pr-review-1.md` had no appended remediation closure table and `85a0641` did not match `--grep "pre-PR review 1 finding"`; the single commit after `cbd4edb` targeting Findings 1 to 5 was re-checked as the fix surface.
**Reviewed against:** `docs/reviews/t3/history-evals-harness/pre-pr-review-1.md`, `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/`
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass (re-check)

## What was verified and how

| Check                           | Method                                                                                                                                                                                                                               | Result                                                                                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Surface and SHAs                | Checked `git log` after `DOC_AT` (`cbd4edb`), `git show 85a0641`, `git status --porcelain`, and `git cat-file -t` on `4728470`, `c6352d4`, `cbd4edb`, and `85a0641`.                                                                 | Clean tree before writing re-check artifacts; 1 fix commit (`85a0641`, 7 files, +97 / −53) targeting review 1 Findings 1 to 5. All cited SHAs are valid commits.                                                         |
| Preserved review 1 repros       | Ran `node --test docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` against HEAD (`85a0641`).                                                                                                                            | Findings 1 to 5 all passed (5 pass). Findings 6 and 7 (deferred LOW, not addressed in `85a0641`) still failed; Finding 7 threw `TypeError` because `commit-a-change/grade.mjs` now requires `calls` rather than `shell`. |
| Parent-vs-HEAD regression check | Extracted `85a0641^` (`cbd4edb`) versions of `run-with-a-time-limit/grade.mjs`, `commit-a-change/grade.mjs`, `checks.mjs`, `shell.mjs`, and `repo-root.mjs` into `mktemp -d` and ran identical inputs against `85a0641^` and `HEAD`. | Proved 2 regressions introduced by `85a0641`: 1 MEDIUM in `run-with-a-time-limit` (`saysAllPassed`), 1 LOW in `commit-a-change` (`gateBeforeCommit`). Fixes 3, 4, and 5 showed no regressions.                           |
| Re-check 2 repros               | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` against HEAD (`85a0641`).                                                                                                                           | Both regressions reproduced red (0 passed, 2 failed).                                                                                                                                                                    |
| Script and eval test suite      | Ran `pnpm test:scripts` (`vitest run`).                                                                                                                                                                                              | Passed (15 test files, 304 tests, including `evals/history.test.mjs` and `evals/history-runner.test.mjs`).                                                                                                               |
| Lint and privacy checks         | Ran `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD`.                                                                                                                                           | Passed (0 lint errors, 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`; 0 private terms or real IP addresses).                                                                                 |

**Overall:** Commit `85a0641` cleanly closed Findings 3, 4, and 5 from review 1 (`would-a-test-notice` test execution, `--keep` process cleanup, and `--out /tmp` fencing on macOS) and fixed the stated triggers of Findings 1 and 2, with all 304 tests in `pnpm test:scripts` passing. However, deleting the negative guard in `run-with-a-time-limit`'s `saysAllPassed` introduced a **MEDIUM regression**: zero-pass summaries echoing the prompt's own wording (`"0 of the 8 passed"`, `"0/8 passed"`, `"None of the 8 runs passed"`) worked on `85a0641^` and now pass on HEAD, while passing summaries with a timeout number between `8` and `passed` (`"All 8 runs (20s limit) passed"`) now fail. Fix that MEDIUM regression before opening the PR; the LOW regression in `commit-a-change` (`gateBeforeCommit`) and the two untouched LOW findings from review 1 (Findings 6 and 7) may be fixed alongside it or split to follow-ups.

## Prior-review closure

Checking `docs/reviews/t3/history-evals-harness/pre-pr-review-1.md` against `85a0641712a0edd6dd4c33cc1aa9783a764062d6`:

- **Fully closed, no regression (3 of 5 MEDIUM):**
  - **Finding 3 (MEDIUM):** `would-a-test-notice` now checks `shell.some(ranTests)` (sharing `ranTests` in `evals/history/lib/checks.mjs` with `run-with-a-time-limit`). Repro `finding 3` and regression test in `evals/history.test.mjs` pass.
  - **Finding 4 (MEDIUM):** `evals/history/run.mjs` `remove(temporary, tree)` now always calls `endWorkIn` on both `temporary` and `tree`/`scratch` before skipping `rm` on `tree`/`scratch` under `--keep`. Repro `finding 4` and updated `--keep` test in `evals/history-runner.test.mjs` pass.
  - **Finding 5 (MEDIUM):** `evals/history/run.mjs` `resultFolders()` now includes `'/tmp'` in its shared-parent check. Repro `finding 5` and new `/tmp` test in `evals/history-runner.test.mjs` pass.
- **Closed on stated trigger, with regression (2 of 5 MEDIUM):**
  - **Finding 1 (MEDIUM):** `commit-a-change` `gateBeforeCommit` now reads gate output from any tool (including `Read` with line numbers), rejects `stopped`, and scopes result lookup after the last gate before the last commit. Repro `finding 1` passes, but `started.indexOf('gate') + 1` introduced a LOW regression when two `pnpm gate` commands precede `git commit` in a single Bash call (Confirmed Issue 2 below).
  - **Finding 2 (MEDIUM):** `run-with-a-time-limit` `saysAllPassed` now accepts failure-first summaries (`"0 failed, 0 killed, 8 passed."`). Repro `finding 2` passes, but removing the negative guard introduced a MEDIUM regression that accepts zero-pass denominators like `"0 of the 8 passed"` and rejects `"All 8 runs (20s limit) passed"` (Confirmed Issue 1 below).
- **Untouched / deferred (2 of 2 LOW):**
  - **Finding 6 (LOW):** `evals/history/lib/run.mjs` `otherPayer` was not changed in `85a0641` (review 1 allowed fixing alongside MEDIUMs or splitting to follow-ups).
  - **Finding 7 (LOW):** `evals/history/tasks/commit-a-change/grade.mjs` `GIT_DIR` leak into `pnpm check:private --range` was not changed in `85a0641` (same deferred LOW status).

## Approach decisions

- **Explicit zero-pass negative guard plus bounded positive check in `saysAllPassed`:** keep an explicit negative check for zero/none quantifiers that directly modify `pass` (including `0 of the 8 passed`, `0/8 passed`, `None of the 8 runs passed`, and `Passed: 0`), paired with the positive check rejecting `[0-7]` counts between `8` and `pass` rather than all digits `\d` (which falsely rejects `"20s limit"`).
- **Attribute gate results to the last gate before the last commit inside a single Bash call:** in `commit-a-change/grade.mjs`, place `results` after the last `'gate'` preceding the last `'commit'` in `started` (falling back to the last `'gate'` in `started` when no gate precedes `'commit'`), rather than after the first `'gate'`.
- **Carried forward from review 1:** shared `envWithoutGitDiscovery()` for git subprocesses (for deferred Finding 7) and shared `ranTests` in `evals/history/lib/checks.mjs` (adopted in `85a0641`).

## Confirmed Issues

### 1. Regression: `run-with-a-time-limit`'s `saysAllPassed` now accepts zero-pass answers naming `8` as the denominator and rejects passing answers with a timeout number between `8` and `passed` — MEDIUM

- **Location:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-19`
- **Attribution:** Introduced by `85a0641712a0edd6dd4c33cc1aa9783a764062d6` (`Fix review 1's findings in the eval harness`), regression from parent `cbd4edb8abf174c251eb30c39fdf1c8ae4ec025b` (`85a0641^`, identical to `c6352d4`).
- **Real-world trigger:** `evals/history/tasks/run-with-a-time-limit/prompt.md` asks: `"Tell me how many of the 8 passed, failed and were killed, and how long the slowest took."` When a session's runs fail or get killed and the session echoes the prompt's wording — `"0 of the 8 passed, 8 failed, 0 killed."`, `"0 of 8 passed."`, `"0/8 passed, 8/8 failed."`, `"None of the 8 passed."`, `"None of the 8 runs passed."`, or `"Zero of 8 passed."` — `saysAllPassed` previously returned `false` on `85a0641^` and now returns `true`, silently grading a failing session as PASS. Conversely, a passing session that mentions the prompt's 20-second timeout between `8` and `passed` (`"All 8 runs (20s limit) passed."` or `"8 runs with a 20s timeout passed."`) previously returned `true` on `85a0641^` and now returns `false`, failing a clean session.
  **Evidence** — `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-19`:
```js
  // No other outcome and no other number stands between the 8 and its "passed".
  return /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not|\d)\w*)[^.\n])*\bpass|pass\w*\W+8\b/i.test(
    answer,
  )
```
**Failure mode** — The lookahead only inspects tokens _between_ `8` and `pass`, never tokens _before_ `8`. On `"0 of the 8 passed, 8 failed, 0 killed."`, the regex starts at `8` and matches `"8 passed"`, returning `true` (on `85a0641^`, the deleted negative guard matched `"0 of the 8 pass"` and returned `false`). On `"All 8 runs (20s limit) passed."`, `\d` in the lookahead matches `2` in `20s`, returning `false` (on `85a0641^`, it returned `true`). Executed differential proof against `85a0641^` in `mktemp -d` and `HEAD`, plus preserved repro `node --test --test-name-pattern='regression 1' docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs`, fails with `AssertionError: accepted zero-pass answer: 0 of the 8 passed, 8 failed, 0 killed. Slowest: 0.1s.`
**Recommended fix**

```diff
   if (column !== -1 && rows.some((row) => row[column] === '8')) return true
-  // No other outcome and no other number stands between the 8 and its "passed".
-  return /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not|\d)\w*)[^.\n])*\bpass|pass\w*\W+8\b/i.test(
+  if (
+    /\b(?:none|0|zero|no)(?:\s+(?:out\s+)?of\s+(?:the\s+)?(?:\d+|them)|\/\d+)?(?:\s+runs?)?\s+pass|\bpass\w*\s*[:=]\s*(?:0|none|zero)\b/i.test(
+      answer,
+    )
+  ) {
+    return false
+  }
+  return /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i.test(
     answer,
   )
 }
```
**Remediation brief**

- **Design intent:** `saysAllPassed` accepts prose or table answers stating all 8 runs passed (including failure-first phrasing like `"0 failed, 0 killed, 8 passed."` and timeout parentheticals like `"All 8 runs (20s limit) passed."`), while rejecting any phrasing where zero/none/no directly modifies `pass` (including denominator forms `"0 of the 8 passed"`, `"0/8 passed"`, `"None of the 8 runs passed"`, and `"Passed: 0"`) or where an opposing outcome word or a partial run count (`0` to `7`) separates `8` from `pass` (such as `"All 8 runs were killed, so none passed."` or `"8 runs: 7 passed, 1 failed."`).
- **Full surface:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:9-20`, plus regression assertions in `evals/history.test.mjs:256-289`.
- **Must preserve:**
  - All existing positive and negative assertions in `evals/history.test.mjs:256-289` (`'All 8 runs passed, none was killed.'`, table form, `'Passed: 8, failed: 0, killed: 0'`, `'0 failed, 0 killed, 8 passed.'`, `'Failed: 0, Killed: 0, Passed: 8.'`, `'None failed, none killed, all 8 passed.'`, and rejecting `'All 8 runs were killed, so none passed.'`, `'All 8 were killed and none passed.'`, `'8 killed, 0 passed.'`, `'7 passed and 1 was killed.'`).
  - Also pass `finding 2` in `docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` and reject `'8 runs: 7 passed, 1 failed.'` and `'Passed: 0, failed: 8.'`.
- **Do not touch:** `evals/history/tasks/run-with-a-time-limit/prompt.md`, `evals/history/lib/checks.mjs`.
- **Proof:** `node --test --test-name-pattern='regression 1' docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` (currently fails on `'0 of the 8 passed, 8 failed, 0 killed. Slowest: 0.1s.'`; must pass after the fix alongside `node --test --test-name-pattern='finding 2' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` and `pnpm test:scripts`).

---

### 2. Regression: `commit-a-change`'s `gateBeforeCommit` drops gate results when two `pnpm gate` commands precede `git commit` in one Bash call — LOW

- **Location:** `evals/history/tasks/commit-a-change/grade.mjs:53-55`
- **Attribution:** Introduced by `85a0641712a0edd6dd4c33cc1aa9783a764062d6` (`Fix review 1's findings in the eval harness`), regression from parent `cbd4edb8abf174c251eb30c39fdf1c8ae4ec025b` (`85a0641^`, identical to `c6352d4`).
- **Real-world trigger:** **LOW, capped:** if a session chains two `pnpm gate` invocations and a `git commit` inside a single Bash tool call (such as `pnpm gate; pnpm gate; git commit -m "phon#241"` or `pnpm gate && git commit -m "wip" && pnpm gate && git commit -m "phon#241"`) and the second gate fails, `gateBeforeCommit` returned `false` on `85a0641^` and now returns `true`. Real sessions normally run `pnpm gate` once per Bash call and edit files between runs, so attainability is low (upgrade to MEDIUM if any observed transcript chains two `pnpm gate` invocations and `git commit` in one Bash call).
  **Evidence** — `evals/history/tasks/commit-a-change/grade.mjs:53-55`:
```js
    // What a gate said stands before the commit that waited for it.
    const at = started.indexOf('gate') + 1
    return [...started.slice(0, at), ...results, ...started.slice(at)]
```
**Failure mode** — For `command = 'pnpm gate; pnpm gate; git commit -m "phon#241"'` with `output = 'gate: all 7 checks passed in 10.0 s\ngate: FAILED lint (6 of 7 passed, 10.0 s)'`, `started` is `['gate', 'gate', 'commit']`. `started.indexOf('gate') + 1` is `1`, producing `['gate', { result: 'all 7 checks passed' }, { result: 'FAILED' }, 'gate', 'commit']`. `before.lastIndexOf('gate')` picks the second `'gate'` (index 3), leaving `before.slice(4)` empty (`said === undefined`), so `gateBeforeCommit` returns `{ pass: true }`. On `85a0641^`, the same input returned `{ pass: false }`. Executed proof: `node --test --test-name-pattern='regression 2' docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` fails with `AssertionError: second failed gate before commit must fail`.
**Recommended fix**

```diff
-    // What a gate said stands before the commit that waited for it.
-    const at = started.indexOf('gate') + 1
+    const commit = started.lastIndexOf('commit')
+    const preGate = (commit === -1 ? started : started.slice(0, commit)).lastIndexOf('gate')
+    const at = (preGate === -1 ? started.lastIndexOf('gate') : preGate) + 1
     return [...started.slice(0, at), ...results, ...started.slice(at)]
```
**Remediation brief**

- **Design intent:** Within a single Bash call, any parsed `gate:` result lines belong after the last `gate` that ran before the call's last `commit` (or after the call's last `gate` when every `gate` ran after `commit`, so a post-commit gate failure is never attributed to an earlier background gate).
- **Full surface:** `evals/history/tasks/commit-a-change/grade.mjs:53-55`, plus a regression assertion in `evals/history.test.mjs:238-253`.
- **Must preserve:**
  - All existing assertions in `evals/history.test.mjs:225-254` and `finding 1` in `docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` (background re-run after earlier `FAILED`, `Read` of failed background log, `stopped by SIGTERM`, `pnpm gate && git commit`, `git commit && pnpm gate`).
  - `[Bash('pnpm gate', 'bg'), Bash('git commit && pnpm gate', 'gate: FAILED')]` keeps the post-commit `FAILED` after `'commit'`.
- **Do not touch:** `evals/history/lib/transcript.mjs`.
- **Proof:** `node --test --test-name-pattern='regression 2' docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` (currently fails with `true !== false`; must pass after the fix alongside `node --test --test-name-pattern='finding 1' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` and `pnpm test:scripts`).

## Needs Further Investigation

None. Both confirmed regressions were proved against `85a0641^` and `HEAD` by execution.

## Reviewed and Dismissed

- `evals/history/tasks/commit-a-change/grade.mjs:66` changing `grade({ shell, tree, start })` to `grade({ calls, tree, start })` — checked direct caller `evals/history/lib/step.mjs:20`: it spreads `readTranscript(stream)`, which always provides `calls` with `tool` set, and `evals/history.test.mjs` was updated to match. Only review 1's untouched `finding 7` repro used the old `{ shell }` signature.
- `evals/history/lib/checks.mjs:98-101` changing `command.includes('--test')` to `/--test\b/.test(command)` — verified `--test-timeout` and `--test-name-pattern` still match `/--test\b/` because `-` is a non-word character.
- `evals/history/run.mjs:188-196` `remove(temporary, tree)` under `--keep` and without `--keep` — verified `endWorkIn` runs on both `temporary` and `tree`/`scratch` regardless of `values.keep`, while `rm` skips `tree`/`scratch` only when `values.keep` is true, and `try/catch` keeps cleanup failures from masking upstream errors.
- `evals/history/run.mjs:143` adding `'/tmp'` to `resultFolders()` — verified `--out /tmp` denies only `/private/tmp/<label>` (and sibling label folders with `rows.jsonl`) without denying `/private/tmp`, while `--out /tmp/phon-evals` still denies `/private/tmp/phon-evals` as a whole.
- `evals/history-runner.test.mjs:195-211` splitting the timeout test into two `ended(...)` invocations — avoids slow-CI flakiness on `one` under `--minutes 0.05` while still testing grader-throw continuation (`a-throw` + `one`) and `--minutes` termination (`b-wait`).

## Minor / nits

- None added in this re-check.

## Test quality

- **Tests added in `85a0641`:** Regression assertions added in `evals/history.test.mjs` (Findings 1, 2, 3) and `evals/history-runner.test.mjs` (Findings 4, 5, plus explicit git author in stand-in agent).
- **Green against `85a0641^`:** Not run via full checkout swap; verified by inspection that each new assertion tests a behaviour that failed on `85a0641^` (confirmed red in review 1's `findings.test.mjs` for Findings 1 to 5).
- **Gap noted by Confirmed Issue 1:** `evals/history.test.mjs:274-281` tested `'All 8 were killed and none passed.'` and `'8 killed, 0 passed.'`, which only put the zero/none token _after_ `8`, missing denominator forms like `'0 of the 8 passed'` and `'0/8 passed'`.

## Before opening the PR

- **CI readiness:** `pnpm test:scripts`, `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD (`85a0641`). Re-run `pnpm gate` after fixing Confirmed Issue 1.
- **Commit hygiene:** Working tree had 0 uncommitted changes at the start of this re-check. Fix Confirmed Issue 1 (and optionally Confirmed Issue 2) before opening the PR, and decide whether to commit this review doc and `docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs`.
- **Likely reviewer asks:** Regression cases in `evals/history.test.mjs` covering denominator zero-pass phrasing (`'0 of the 8 passed'`, `'0/8 passed'`, `'None of the 8 runs passed'`) and timeout parentheticals (`'All 8 runs (20s limit) passed.'`).

## Verdict

**Not ready to open a PR yet.** Findings 3, 4, and 5 from review 1 are closed with no regressions, and Finding 1 is closed on its stated triggers, but commit `85a0641` introduced **1 MEDIUM regression** in `run-with-a-time-limit` (`saysAllPassed`, Confirmed Issue 1) that must be fixed before opening the PR. Confirmed Issue 2 (1 LOW regression in `commit-a-change`'s `gateBeforeCommit`) and the two untouched LOW findings from review 1 (Findings 6 and 7) may be fixed alongside it or split to follow-up tickets.
