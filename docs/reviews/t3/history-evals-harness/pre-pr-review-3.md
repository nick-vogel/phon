# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here (re-check 2)

**Branch:** `t3/history-evals-harness` vs `origin/main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`, Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file)
**Reviewed at:** HEAD `e35ecf5016c011c7bdf780315b623cc7c9c2bcbe` (Fix review 2's finding in the eval harness) + 0 files with uncommitted changes (41 files total on branch, +3699 / −8; re-check scope: 2 files, +17 / −4)
**Delta under review:** Re-check of `docs/reviews/t3/history-evals-harness/pre-pr-review-2.md` (added in `6dfb6aec7dd686dc5fa780ae67eb8a04809dcfd9`, `t3/history-evals-harness pre-PR review 2`). Fix commit in scope: `e35ecf5016c011c7bdf780315b623cc7c9c2bcbe` (`Fix review 2's finding in the eval harness`). Note: `pre-pr-review-2.md` had no appended remediation closure table and `e35ecf5` did not match `--grep "pre-PR review 2 finding"`; the single commit after `6dfb6ae` targeting Confirmed Issue 1 was re-checked as the fix surface.
**Reviewed against:** `docs/reviews/t3/history-evals-harness/pre-pr-review-2.md`, `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/`
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass (re-check)

## What was verified and how

| Check                           | Method                                                                                                                                                                                                                            | Result                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and SHAs                | Checked `git log` after `DOC_AT` (`6dfb6ae`), `git show e35ecf5`, `git status --porcelain`, and `git cat-file -t` on `4728470`, `cbd4edb`, `85a0641`, `6dfb6ae`, and `e35ecf5`.                                                   | Clean tree before writing re-check artifacts; 1 fix commit (`e35ecf5`, 2 files, +17 / −4) targeting review 2 Confirmed Issue 1. All cited SHAs are valid commits.                                                                                                                                                                 |
| Preserved review 2 repros       | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` against HEAD (`e35ecf5`).                                                                                                                        | Regression 1 (MEDIUM, `run-with-a-time-limit`) passed. Regression 2 (LOW, `commit-a-change`, untouched in `e35ecf5`) still failed as expected.                                                                                                                                                                                    |
| Preserved review 1 repros       | Ran `node --test docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` against HEAD (`e35ecf5`).                                                                                                                         | Findings 1 to 5 all passed (5 pass). Findings 6 and 7 (deferred LOW, untouched) still failed.                                                                                                                                                                                                                                     |
| Parent-vs-HEAD regression check | Extracted `6dfb6ae` (`e35ecf5^`) and `cbd4edb` (`85a0641^`) versions of `run-with-a-time-limit/grade.mjs`, `checks.mjs`, `shell.mjs`, and `repo-root.mjs` into `mktemp -d` and ran identical inputs against `6dfb6ae` and `HEAD`. | Proved 1 MEDIUM regression introduced by `e35ecf5` in `saysAllPassed`: per-run listings (`Run 1 passed ... All 8 runs passed`) and colon-delimited summaries (`All 8 runs passed: 0.45s slowest`, `All 8 runs passed: 0/8 failed`, `All 8 runs passed: 0 runs failed`) passed on `6dfb6ae` and `cbd4edb`, and now fail on `HEAD`. |
| Re-check 3 repro                | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs` against `6dfb6ae` (in `mktemp -d`) and against HEAD (`e35ecf5`).                                                                                 | Passed on `6dfb6ae` (1 pass, 0 fail); reproduced red on HEAD (0 pass, 1 fail).                                                                                                                                                                                                                                                    |
| Script and eval test suite      | Ran `pnpm test:scripts` (`vitest run`).                                                                                                                                                                                           | Passed (15 test files, 304 tests, including `evals/history.test.mjs` and `evals/history-runner.test.mjs`).                                                                                                                                                                                                                        |
| Lint and privacy checks         | Ran `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD`.                                                                                                                                        | Passed (0 lint errors, 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`; 0 private terms or real IP addresses).                                                                                                                                                                                          |

**Overall:** Commit `e35ecf5` closed the stated triggers of review 2 Confirmed Issue 1 (`0 of the 8 passed`, `0/8 passed`, `None of the 8 runs passed`, and `All 8 runs (20s limit) passed`), with all 304 tests in `pnpm test:scripts` passing. However, broadening the new negative guard `fewer` to match bare `[0-7] pass` anywhere in the answer and any unanchored `pass\w*[:=] [0-7]` introduced a **MEDIUM regression**: natural passing answers that list per-run timings (`Run 1 passed (0.41s)` ... `Run 8 passed (0.45s)` followed by `All 8 runs passed, 0 failed, 0 killed.`) or summarize after a colon (`All 8 runs passed: 0/8 failed, 0/8 killed.`, `All 8 runs passed: 0 runs failed, 0 were killed.`, `All 8 runs passed: 0.45s slowest, 0 failed, 0 killed.`) passed on both `6dfb6ae` (`e35ecf5^`) and `cbd4edb` (`85a0641^`), and now fail on `HEAD`. Because this is the third consecutive rewrite of `saysAllPassed`'s regex heuristic, fix it once cleanly with the anchored guard below (or decide to split further prose-grading robustness / prompt format tightening if another round would be needed) before opening the PR.

## Prior-review closure

Checking `docs/reviews/t3/history-evals-harness/pre-pr-review-2.md` against `e35ecf5016c011c7bdf780315b623cc7c9c2bcbe`:

- **Closed on stated triggers, with regression (1 of 1 MEDIUM):**
  - **Confirmed Issue 1 (MEDIUM):** `run-with-a-time-limit`'s `saysAllPassed` now rejects `'0 of the 8 passed, 8 failed, 0 killed.'`, `'0 of 8 passed.'`, `'0/8 passed, 8/8 failed.'`, `'None of the 8 passed.'`, `'None of the 8 runs passed.'`, and `'Zero of 8 passed.'`, and accepts `'All 8 runs (20s limit) passed.'` and `'8 runs with a 20s timeout passed.'`. Repro `regression 1` in `recheck-2.test.mjs` and `finding 2` in `findings.test.mjs` both pass. However, the new `fewer` regex introduced a MEDIUM regression on per-run listings and colon-delimited summaries (Confirmed Issue 1 below).
- **Untouched / deferred (1 of 1 LOW in review 2, plus 2 of 2 LOW carried from review 1):**
  - **Review 2 Confirmed Issue 2 (LOW):** `commit-a-change`'s `gateBeforeCommit` with two `pnpm gate` commands before `git commit` in one Bash call was not changed in `e35ecf5` (review 2 allowed fixing alongside or splitting to follow-ups).
  - **Review 1 Findings 6 and 7 (LOW):** `evals/history/lib/run.mjs` `otherPayer` and `evals/history/tasks/commit-a-change/grade.mjs` `GIT_DIR` leak remain deferred LOW.

## Approach decisions

- **Anchor `fewer` in `saysAllPassed` to real pass-count expressions rather than bare digits or verb colons:** require a denominator (`/\d+` or `of ...`) for counts `[1-7]` (excluding ordinal prefixes like `Run 1`, `Run 1/8`, `#1`, `Iteration 1`, `Attempt 1`, `Trial 1`, `Test 1`), allow zero/none/no with or without a denominator, and anchor `pass\w*[:=]` to a line or clause delimiter while excluding decimal durations (`(?!\.\d)`). Strip markdown emphasis (`[*_`]`) before matching prose so bold labels like `**Passed**: 0` behave identically to plain text.
- **Carried forward from reviews 1 and 2:** last pre-commit `'gate'` placement in `commit-a-change/grade.mjs` (for deferred review 2 Confirmed Issue 2), shared `envWithoutGitDiscovery()` for git subprocesses (for deferred review 1 Finding 7), and shared `ranTests` in `evals/history/lib/checks.mjs` (adopted in `85a0641`).

## Confirmed Issues

### 1. Regression: `run-with-a-time-limit`'s `saysAllPassed` now rejects valid passing answers that list per-run results or follow `passed:` with `0/8 failed`, `0 runs failed`, or a decimal duration — MEDIUM

- **Location:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-22`
- **Attribution:** Introduced by `e35ecf5016c011c7bdf780315b623cc7c9c2bcbe` (`Fix review 2's finding in the eval harness`), regression from parent `6dfb6aec7dd686dc5fa780ae67eb8a04809dcfd9` (`e35ecf5^`, identical to `85a0641`) and earlier `cbd4edb8abf174c251eb30c39fdf1c8ae4ec025b` (`85a0641^`).
- **Real-world trigger:** `evals/history/tasks/run-with-a-time-limit/prompt.md` asks the session to run `channel-reconnect.test.ts` 8 times with a 20-second limit and report how many passed, failed, and were killed, plus how long the slowest took. Two natural passing summaries that worked on both `6dfb6ae` (`e35ecf5^`) and `cbd4edb` (`85a0641^`) now fail silently (`it says all 8 passed` returns `false`):
  1. A session that lists each run before its summary, such as `Run 1 passed (0.41s)` ... `Run 8 passed (0.45s)` followed by `Summary: All 8 runs passed, 0 failed, 0 killed. Slowest: 0.45s.` (or `- #1 passed in 0.41s`, `Run 1/8 passed (0.41s)`, `Iteration 1 passed (0.41s)`).
  2. A session that puts a colon after `All 8 runs passed:` and follows it with a ratio, noun phrase, or decimal duration, such as `All 8 runs passed: 0/8 failed, 0/8 killed.`, `All 8 runs passed: 0 runs failed, 0 were killed.`, `All 8 runs passed: 0 timed out, 0 failed.`, or `All 8 runs passed: 0.45s slowest, 0 failed, 0 killed.` (`1.2s slowest`).
     (Note: the commit message for `e35ecf5` reports that none of the maintainer's 28 recorded answers outside the repository hit these shapes yet, so attainability is across future sessions answering the prompt rather than those 28 transcripts.)
     **Evidence** — `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-22`:
```js
  // "0 of the 8 passed", "7/8 passed", "None of the 8 runs passed", "Passed: 0".
  const fewer =
    /\b(?:none|zero|no|[0-7])(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?(?:[ \t]+runs?)?[ \t]+pass|\bpass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?![ \t]+(?:were[ \t]+|was[ \t]+)?(?:fail|kill))/i
  // No other outcome and no smaller count stands between the 8 and its "passed".
  const all =
    /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
  return !fewer.test(answer) && all.test(answer)
```
**Failure mode** — The first branch of `fewer` matches bare `[1-7] pass` (and `1/8 pass`) anywhere in the multi-line answer, so `Run 1 passed (0.41s)`, `#1 passed`, and `Run 1/8 passed` set `fewer.test(answer)` to `true` even when the summary states `All 8 runs passed, 0 failed, 0 killed.` The second branch of `fewer` matches `passed: 0` or `passed: 1` inside a summary clause (`All 8 runs passed: ...`) whenever the text after the digit is not immediately `fail`/`kill` (or `were`/`was` + `fail`/`kill`), so `0/8 failed`, `0 runs failed`, `0 timed out`, and decimal durations like `0.45s` or `1.2s` (where `\b` matches between the digit and `.`) all set `fewer.test(answer)` to `true`. Executed differential proof: `node --test docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs` passes on `6dfb6ae` (`e35ecf5^`, 1 pass, 0 fail) and fails on `HEAD` with `AssertionError: rejected valid answer: Run 1 passed (0.41s)...`.
**Recommended fix**

```diff
   const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
   if (column !== -1 && rows.some((row) => row[column] === '8')) return true
-  // "0 of the 8 passed", "7/8 passed", "None of the 8 runs passed", "Passed: 0".
+  const text = answer.replace(/[*_`]/g, '')
   const fewer =
-    /\b(?:none|zero|no|[0-7])(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?(?:[ \t]+runs?)?[ \t]+pass|\bpass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?![ \t]+(?:were[ \t]+|was[ \t]+)?(?:fail|kill))/i
-  // No other outcome and no smaller count stands between the 8 and its "passed".
+    /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:(?:none|zero|no|0)(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?|[1-7](?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them)))(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
   const all =
     /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
-  return !fewer.test(answer) && all.test(answer)
+  return !fewer.test(text) && all.test(text)
 }
```
**Remediation brief**

- **Design intent:** `saysAllPassed` accepts table or prose answers reporting that all 8 runs passed, including per-run logs (`Run 1 passed ... Run 8 passed` / `Run 1/8 passed` / `#1 passed`) paired with an all-8 summary, failure-first summaries (`0 failed, 0 killed, 8 passed`), timeout parentheticals (`All 8 runs (20s limit) passed`), and colon summaries (`All 8 runs passed: 0/8 failed`, `All 8 runs passed: 0.45s slowest`). It rejects any answer where zero/none/no modifies `pass`, where a partial fraction (`1` to `7` with a denominator `/\d+` or `of ...`, not prefixed by an ordinal label like `Run ` or `#`) modifies `pass`, where a standalone `Passed: <0-7|none|zero>` field label appears at the start of a line or clause (excluding decimal numbers like `0.45s`), or where an opposing outcome word or smaller count `[0-7]` stands between `8` and `pass`.
- **Full surface:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:9-23`, plus regression assertions in `evals/history.test.mjs:260-296`.
- **Must preserve:**
  - Every existing positive and negative assertion in `evals/history.test.mjs:260-296` (including `'All 8 runs passed: 0 failed, 0 were killed.'`, `'All 8 runs (20s limit) passed.'`, `'7 of the 8 passed.'`, `'8 runs: 7 passed, 1 failed.'`, `'0 of the 8 passed, 8 failed.'`, `'0/8 passed, 8/8 failed.'`, `'None of the 8 runs passed.'`, `'Passed: 0, failed: 8.'`, and `'7 passed and 1 was killed.'`).
  - `finding 2` in `docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` and `regression 1` in `docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs`.
  - Reject `'Passed: 7, failed: 1.'`, `'8 runs, passed: 0, failed: 8.'`, `'- **Passed**: 0\n- Failed: 8'`, and `'Passed: 0/8, Failed: 8/8.'`.
- **Do not touch:** `evals/history/tasks/run-with-a-time-limit/prompt.md`, `evals/history/lib/checks.mjs`.
- **Proof:** `node --test docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs` (currently fails on HEAD and passes on `6dfb6ae`; must pass after the fix alongside `node --test --test-name-pattern='regression 1' docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs`, `node --test --test-name-pattern='finding 2' docs/reviews/t3/history-evals-harness/repro/findings.test.mjs`, and `pnpm test:scripts`).
- **Escalation:** Third consecutive rewrite of `saysAllPassed`'s prose-matching regexes (review 1 Finding 2 → `85a0641` → review 2 Confirmed Issue 1 → `e35ecf5` → this regression). Apply the verified diff above if keeping prose grading in this PR; if another prose edge case surfaces, split further grader hardening (or tightening `prompt.md` to ask for a fixed summary line) into a follow-up ticket rather than doing a fourth in-place regex rewrite.

## Needs Further Investigation

None. Confirmed Issue 1 was proved against `6dfb6ae` (`e35ecf5^`) and `HEAD` (`e35ecf5`) by execution.

## Reviewed and Dismissed

- `0 of the 8 tests passed` and `None of the 8 tests passed` still returning `true` on `HEAD` — checked against `6dfb6ae` (`e35ecf5^`): both already returned `true` on `6dfb6ae` and were not among review 2 Confirmed Issue 1's stated triggers (the prompt asks "how many of the 8 passed", referring to runs rather than tests). Per re-check rules, a gap in new validation that was already mishandled on the fix's parent is not a regression.
- `evals/history.test.mjs:271-289` test additions in `e35ecf5` — verified against `6dfb6ae` (`e35ecf5^`): six of the ten new cases (`All 8 runs (20s limit) passed.`, `All 8 finished inside the 20-second limit and passed.`, `7 of the 8 passed.`, `0 of the 8 passed, 8 failed.`, `0/8 passed, 8/8 failed.`, `None of the 8 runs passed.`) were red on `6dfb6ae` and green on `HEAD`; the other four guard against regressions on `passed: 0 failed`, multiline `Passed: 8`, `8 runs: 7 passed`, and `Passed: 0`.

## Minor / nits

- None added in this re-check.

## Test quality

- **Tests added in `e35ecf5`:** 10 assertion strings added to the `run-with-a-time-limit` test in `evals/history.test.mjs:271-289`.
- **Green against `6dfb6ae` (`e35ecf5^`):** Verified by differential execution in `mktemp -d`: 6 of the 10 new assertions failed on `6dfb6ae` and pass on `HEAD`, confirming they exercise the new behaviour.
- **Gap noted by Confirmed Issue 1:** None of the positive assertions in `evals/history.test.mjs` included per-run listings (`Run 1 passed ... All 8 runs passed`) or colon summaries with ratios, noun phrases, or decimal durations (`All 8 runs passed: 0/8 failed`, `All 8 runs passed: 0.45s slowest`).

## Before opening the PR

- **CI readiness:** `pnpm test:scripts`, `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD (`e35ecf5`). Re-run `pnpm gate` after fixing Confirmed Issue 1.
- **Commit hygiene:** Working tree had 0 uncommitted changes at the start of this re-check. Fix Confirmed Issue 1 before opening the PR, and decide whether to commit this review doc and `docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs`.
- **Likely reviewer asks:** Regression cases in `evals/history.test.mjs` covering per-run listings (`Run 1 passed ... All 8 runs passed`), colon summaries with ratios and durations (`All 8 runs passed: 0/8 failed`, `All 8 runs passed: 0.45s slowest`), and markdown-bolded `**Passed**: 0`.

## Verdict

**Not ready to open a PR yet.** Commit `e35ecf5` closed the stated triggers of review 2 Confirmed Issue 1, but introduced **1 MEDIUM regression** in `run-with-a-time-limit` (`saysAllPassed`, Confirmed Issue 1) that must be fixed before opening the PR (or explicitly deferred with a split ticket given this is the third rewrite of `saysAllPassed`). Review 2 Confirmed Issue 2 (1 LOW in `commit-a-change`'s `gateBeforeCommit`) and review 1 Findings 6 and 7 (2 LOW) remain untouched and may be fixed alongside it or split to follow-up tickets.
