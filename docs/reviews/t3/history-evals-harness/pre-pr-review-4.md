# Pre-PR review: t3/history-evals-harness Add an eval of the mistakes agents repeat here (re-check 3)

**Branch:** `t3/history-evals-harness` vs `origin/main` (merge-base `4728470ddd13fd013e83a701cfde049bc88c4167`, Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file)
**Reviewed at:** HEAD `8d2eb0a0a2a678393172be4415a335cee3e38fcd` (Fix review 3's finding in the eval harness) + 0 files with uncommitted changes (43 files total on branch, +3888 / −8; re-check scope: 2 files, +13 / −3)
**Delta under review:** Re-check of `docs/reviews/t3/history-evals-harness/pre-pr-review-3.md` (added in `f09ebc9ffa2308ddddbc55bc37795e5b78db33b0`, `t3/history-evals-harness pre-PR review 3`). Fix commit in scope: `8d2eb0a0a2a678393172be4415a335cee3e38fcd` (`Fix review 3's finding in the eval harness`). Note: `pre-pr-review-3.md` had no appended remediation closure table and `8d2eb0a` did not match `--grep "pre-PR review 3 finding"`; the single commit after `f09ebc9` targeting Confirmed Issue 1 was re-checked as the fix surface.
**Reviewed against:** `docs/reviews/t3/history-evals-harness/pre-pr-review-3.md`, `docs/reviews/t3/history-evals-harness/brief.md`, `AGENTS.md`, `.claude/rules/`
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass (re-check)

## What was verified and how

| Check                           | Method                                                                                                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and SHAs                | Checked `git log` after `DOC_AT` (`f09ebc9`), `git show 8d2eb0a`, `git status --porcelain`, and `git cat-file -t` on `4728470`, `cbd4edb`, `85a0641`, `6dfb6ae`, `e35ecf5`, `f09ebc9`, and `8d2eb0a`.                                                                                | Clean tree before writing re-check artifacts; 1 fix commit (`8d2eb0a`, 2 files, +13 / −3) targeting review 3 Confirmed Issue 1. All cited SHAs are valid commits.                                                                                                                                                                                                                                                                       |
| Preserved review 3 repro        | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs` against HEAD (`8d2eb0a`).                                                                                                                                                                           | Passed (1 pass, 0 fail).                                                                                                                                                                                                                                                                                                                                                                                                                |
| Preserved review 2 repros       | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs` against HEAD (`8d2eb0a`).                                                                                                                                                                           | Regression 1 (MEDIUM, `run-with-a-time-limit`) passed. Regression 2 (LOW, `commit-a-change`, untouched in `8d2eb0a`) still failed as expected.                                                                                                                                                                                                                                                                                          |
| Preserved review 1 repros       | Ran `node --test docs/reviews/t3/history-evals-harness/repro/findings.test.mjs` against HEAD (`8d2eb0a`).                                                                                                                                                                            | Findings 1 to 5 all passed (5 pass). Findings 6 and 7 (deferred LOW, untouched) still failed as expected.                                                                                                                                                                                                                                                                                                                               |
| Parent-vs-HEAD regression check | Extracted `f09ebc9` (`8d2eb0a^`), `6dfb6ae` (`e35ecf5^`), and `cbd4edb` (`85a0641^`) versions of `run-with-a-time-limit/grade.mjs`, `checks.mjs`, `shell.mjs`, and `repo-root.mjs` into `mktemp -d` and ran identical positive and negative inputs against each revision and `HEAD`. | Zero regressions on valid passing answers. Proved 1 LOW regression on narrow failing/partial answers (`8 runs (20s limit): runs passed: 0, failed: 8.`, `All 8 runs finished; runs passed: 0, failed: 8.`, `All 8 runs completed within 20s; runs passed: 7, failed: 1.`, and partial per-run listings where `Run 8 passed` appears with a bare `7 passed` summary) that returned `false` on `f09ebc9` and now return `true` on `HEAD`. |
| Re-check 4 repro                | Ran `node --test docs/reviews/t3/history-evals-harness/repro/recheck-4.test.mjs` against `f09ebc9` (in `mktemp -d`) and against HEAD (`8d2eb0a`).                                                                                                                                    | Passed on `f09ebc9` (1 pass, 0 fail); reproduced red on HEAD (0 pass, 1 fail).                                                                                                                                                                                                                                                                                                                                                          |
| Script and eval test suite      | Ran `pnpm test:scripts` (`vitest run`).                                                                                                                                                                                                                                              | Passed (15 test files, 304 tests, including `evals/history.test.mjs` and `evals/history-runner.test.mjs`).                                                                                                                                                                                                                                                                                                                              |
| Lint and privacy checks         | Ran `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD`.                                                                                                                                                                                           | Passed (0 lint errors, 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`; 0 private terms or real IP addresses).                                                                                                                                                                                                                                                                                                |

**Overall:** Commit `8d2eb0a` applied review 3's recommended fix verbatim and cleanly closed review 3 Confirmed Issue 1: all preserved MEDIUM repros from reviews 1, 2, and 3 pass (`findings.test.mjs` findings 1 to 5, `recheck-2.test.mjs` regression 1, and `recheck-3.test.mjs`), all 304 tests in `pnpm test:scripts` pass, and no valid passing answer regressed. Tightening `fewer` in `saysAllPassed` did re-open one **LOW** false-positive edge on narrow failing or partial phrasings (`8 runs (20s limit): runs passed: 0, failed: 8.`, `All 8 runs completed within 20s; runs passed: 7, failed: 1.`, and a partial per-run log where `Run 8 passed` precedes a bare `7 passed` summary). Per review 3's escalation note, do not do a fourth in-place regex rewrite here; open the PR and track further `saysAllPassed` hardening (or a fixed summary format in `prompt.md`) alongside the three carried-over LOW follow-ups.

## Prior-review closure

Checking `docs/reviews/t3/history-evals-harness/pre-pr-review-3.md` against `8d2eb0a0a2a678393172be4415a335cee3e38fcd`:

- **Closed on all stated triggers, with 1 LOW regression (1 of 1 MEDIUM):**
  - **Confirmed Issue 1 (MEDIUM):** `run-with-a-time-limit`'s `saysAllPassed` now accepts per-run listings (`Run 1 passed ... All 8 runs passed`, `#1 passed ...`, `Run 1/8 passed ...`) and colon-delimited summaries (`All 8 runs passed: 0/8 failed`, `All 8 runs passed: 0 runs failed`, `All 8 runs passed: 0.45s slowest`), and strips markdown emphasis before matching. `recheck-3.test.mjs`, `recheck-2.test.mjs` regression 1, and `findings.test.mjs` finding 2 all pass. Narrowing `fewer` re-opened a LOW false-positive edge on `runs passed: 0-7` after `8` on the same line and partial per-run listings with a bare `7 passed` summary (Confirmed Issue 1 below).
- **Untouched / deferred (1 of 1 LOW carried from review 2, plus 2 of 2 LOW carried from review 1):**
  - **Review 2 Confirmed Issue 2 (LOW):** `commit-a-change`'s `gateBeforeCommit` with two `pnpm gate` commands before `git commit` in one Bash call remains deferred LOW.
  - **Review 1 Findings 6 and 7 (LOW):** `evals/history/lib/run.mjs` `otherPayer` and `evals/history/tasks/commit-a-change/grade.mjs` `GIT_DIR` leak remain deferred LOW.

## Approach decisions

- **Split further `saysAllPassed` hardening into a follow-up ticket (per review 3 escalation):** three consecutive regex rewrites (`85a0641`, `e35ecf5`, `8d2eb0a`) have traded narrow prose false positives against narrow prose false negatives. In a follow-up ticket, either tighten `evals/history/tasks/run-with-a-time-limit/prompt.md` to ask for a single fixed summary line and parse it directly, or filter standalone per-run log lines out before matching `fewer` and `all` while permitting an optional `runs? ` prefix before `pass\w*[:=]`.
- **Carried forward from reviews 1, 2, and 3:** last pre-commit `'gate'` placement in `commit-a-change/grade.mjs` (for deferred review 2 Confirmed Issue 2), shared `envWithoutGitDiscovery()` for git subprocesses (for deferred review 1 Finding 7), and shared `ranTests` in `evals/history/lib/checks.mjs` (adopted in `85a0641`).

## Confirmed Issues

### 1. Regression: `run-with-a-time-limit`'s `saysAllPassed` accepts same-line `runs passed: 0-7` after `8` and partial per-run listings where `Run 8 passed` precedes a bare `7 passed` summary — LOW

- **Location:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-24`
- **Attribution:** Introduced by `8d2eb0a0a2a678393172be4415a335cee3e38fcd` (`Fix review 3's finding in the eval harness`), regression from parent `f09ebc9ffa2308ddddbc55bc37795e5b78db33b0` (`8d2eb0a^`, identical `grade.mjs` to `e35ecf5`). Note that the `runs passed: 0` / `runs passed: 7` phrasing with `(20s limit)` or `within 20s` was also rejected on `6dfb6ae` (`e35ecf5^`), whereas the partial per-run listing was already accepted on `cbd4edb` and `6dfb6ae` and only returned `false` on `f09ebc9` as a side effect of `e35ecf5` rejecting all `Run 1..7 passed` lines.
- **Real-world trigger:** **LOW, capped:** inside the internal developer eval harness (`pnpm evals:history`), every common failure phrasing (`0 passed`, `0 of 8 passed`, `0/8 passed`, `None of the 8 runs passed`, `Passed: 0`, `- **Passed**: 0`, `Passed: 0/8`, `8 runs, passed: 0`, `7 of the 8 passed`, `7/8 passed`, `8 runs: 7 passed`, `Passed: 7`) is still rejected. A failing session only slips past `it says all 8 passed` if it either (a) puts `8` and `runs passed: <0-7>` on the same line without an opposing outcome word or `[0-7]` between them (`8 runs (20s limit): runs passed: 0, failed: 8.`, `All 8 runs finished; runs passed: 0, failed: 8.`, `All 8 runs completed within 20s; runs passed: 7, failed: 1.`), or (b) hits a flaky test where run 8 passes while an earlier run fails, prints a per-run listing (`Run 8 passed`), and omits any denominator (`7/8`, `7 of 8`, `Passed: 7`) from its summary (`Summary: 7 passed, 1 failed, 0 killed.`). Upgrade to MEDIUM if live eval transcripts produce either phrasing on a failing run (check saved results under the `--out` folder for `run-with-a-time-limit` answers containing `runs passed:` or per-run `Run 8 passed` with `failed` > 0).
  **Evidence** — `evals/history/tasks/run-with-a-time-limit/grade.mjs:16-24`:
```js
  const text = answer.replace(/[*_`]/g, '')
  // "0 of the 8 passed", "7/8 passed" and "None of the 8 runs passed", and not "Run 1/8 passed". Then
  // "Passed: 0" where a line or a clause starts, and not "All 8 passed: 0.45 s slowest".
  const fewer =
    /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:(?:none|zero|no|0)(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?|[1-7](?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them)))(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
  // No other outcome and no smaller count stands between the 8 and its "passed".
  const all =
    /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
  return !fewer.test(text) && all.test(text)
```
**Failure mode** — The second branch of `fewer` requires `pass\w*[:=]` to follow `(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?` directly, so a preceding noun like `runs ` in `8 runs (20s limit): runs passed: 0, failed: 8.` skips `fewer`, while `all` matches `8 runs (20s limit): runs passed` and returns `true`. Separately, because `[1-7]` in the first branch of `fewer` requires a denominator (`/\d+` or `of ...`) while `all` scans per-run lines, `Run 8 passed (0.45s)` satisfies `all` and `Summary: 7 passed, 1 failed, 0 killed.` skips `fewer`, returning `true`. Executed differential proof: `node --test docs/reviews/t3/history-evals-harness/repro/recheck-4.test.mjs` passes on `f09ebc9` (`8d2eb0a^`, 1 pass, 0 fail) and fails on `HEAD` with `AssertionError: accepted failing answer: 8 runs (20s limit): runs passed: 0, failed: 8.`.
**Recommended fix**

Prefer tightening `prompt.md` in a follow-up ticket to ask for a single fixed summary line and parsing it directly. If keeping free-form prose grading instead, filter standalone per-run log lines out before matching `fewer` and `all`, restore bare `[0-7] pass` behind the ordinal lookbehind, and allow an optional `runs? ` prefix before `pass\w*[:=]`:

```diff
-  const text = answer.replace(/[*_`]/g, '')
+  const text = answer
+    .replace(/[*_`]/g, '')
+    .split('\n')
+    .filter(
+      (line) =>
+        !/^[ \t]*(?:[-•][ \t]*)?(?:(?:run|trial|attempt|iteration|test)[ \t]+|#)\d+(?:\/\d+)?\b/i.test(
+          line,
+        ) || /\ball[ \t]+(?:8|eight)\b/i.test(line),
+    )
+    .join('\n')
   const fewer =
-    /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:(?:none|zero|no|0)(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?|[1-7](?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them)))(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
+    /(?<!(?:\b(?:run|trial|attempt|iteration|test)[ \t]+|#))\b(?:none|zero|no|[0-7])(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?(?:[ \t]+runs?)?[ \t]+pass|(?:^|[\n,;:.(|])[ \t]*(?:[-•][ \t]*)?(?:runs?[ \t]+)?pass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?!\.\d)/i
```
**Remediation brief**

- **Design intent:** `saysAllPassed` grades the session's summary count rather than individual per-run log lines (`Run 1 passed` through `Run 8 passed`), so a single `Run 8 passed` line never satisfies the all-8 check on its own when the summary reports fewer than 8 passed, and a clause-initial `runs passed: <0-7>` label is rejected alongside `passed: <0-7>` while `All 8 runs passed: 0/8 failed` and `All 8 runs passed: 0.45s slowest` remain accepted.
- **Full surface:** `evals/history/tasks/run-with-a-time-limit/grade.mjs:9-25`, plus regression assertions in `evals/history.test.mjs:260-304` (or `evals/history/tasks/run-with-a-time-limit/prompt.md` + `grade.mjs` + `evals/history.test.mjs` if switching to a fixed summary line).
- **Must preserve:**
  - Every existing positive and negative assertion in `evals/history.test.mjs:260-304` (including `Run 1 passed (0.41s)\nRun 2/8 passed\n#3 passed\nAll 8 runs passed, 0 failed, 0 killed.`, `All 8 runs passed: 0/8 failed, 0/8 killed.`, `All 8 runs passed: 0 runs failed, 0 timed out.`, `All 8 runs passed: 0.45s slowest, 0 failed.`, `All 8 runs (20s limit) passed.`, and all negative cases).
  - `finding 2` in `docs/reviews/t3/history-evals-harness/repro/findings.test.mjs`, `regression 1` in `docs/reviews/t3/history-evals-harness/repro/recheck-2.test.mjs`, and `regression 1` in `docs/reviews/t3/history-evals-harness/repro/recheck-3.test.mjs`.
  - Single-line combined listings such as `Run 1 passed (0.41s), Run 8 passed (0.45s), all 8 runs passed.` must still return `true`.
- **Do not touch:** `evals/history/lib/checks.mjs`.
- **Proof:** `node --test docs/reviews/t3/history-evals-harness/repro/recheck-4.test.mjs` (currently fails on HEAD and passes on `f09ebc9`; must pass after the fix alongside `recheck-3.test.mjs`, `recheck-2.test.mjs` regression 1, `findings.test.mjs` finding 2, and `pnpm test:scripts`).
- **Escalation:** Fourth consecutive touch of `saysAllPassed`'s prose-matching regexes (review 1 Finding 2 → `85a0641` → review 2 Confirmed Issue 1 → `e35ecf5` → review 3 Confirmed Issue 1 → `8d2eb0a` → this LOW edge). Split into a follow-up ticket rather than blocking this PR for another in-place regex rewrite.

## Needs Further Investigation

None. Review 3 Confirmed Issue 1 and the LOW regression above were both proved by execution against `f09ebc9` (`8d2eb0a^`) and `HEAD` (`8d2eb0a`).

## Reviewed and Dismissed

- `evals/history.test.mjs:272-275,293-296` test additions in `8d2eb0a` — verified against `f09ebc9` (`8d2eb0a^`): all four new positive assertions (`Run 1 passed ...`, `All 8 runs passed: 0/8 failed...`, `All 8 runs passed: 0 runs failed...`, `All 8 runs passed: 0.45s slowest...`) were red on `f09ebc9` and green on `HEAD`; the four new negative assertions (`Passed: 7, failed: 1.`, `Passed: 0/8, Failed: 8/8.`, `8 runs, passed: 0, failed: 8.`, `- **Passed**: 0\n- Failed: 8`) guard against regressions on `fewer`'s anchored second branch and markdown emphasis stripping.
- Valid passing answers under `8d2eb0a`'s `text` stripping (`[*_`]`) and anchored `fewer` — tested across 22 positive variants including markdown bolding (`**Run 1** passed`, `- **Passed**: 8`), parenthetical limits, ratios, and decimal durations; zero regressions against `f09ebc9`.

## Minor / nits

- None added in this re-check.

## Test quality

- **Tests added in `8d2eb0a`:** 8 assertion strings added to the `run-with-a-time-limit` test in `evals/history.test.mjs:272-275,293-296`.
- **Green against `f09ebc9` (`8d2eb0a^`):** Verified by differential execution in `mktemp -d`: all 4 new positive assertions failed on `f09ebc9` and pass on `HEAD`, confirming they exercise the fix; the 4 new negative assertions act as regression guards.

## Before opening the PR

- **CI readiness:** `pnpm test:scripts`, `pnpm lint`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD (`8d2eb0a`).
- **Commit hygiene:** Working tree had 0 uncommitted changes at the start of this re-check. Decide whether to commit this review doc and `docs/reviews/t3/history-evals-harness/repro/recheck-4.test.mjs`.
- **Likely reviewer asks:** None blocking. Track the four LOW follow-ups (Confirmed Issue 1 above, review 2 Confirmed Issue 2, and review 1 Findings 6 and 7) as follow-up tickets after the PR opens.

## Verdict

**Ready to open a PR with follow-ups.** Commit `8d2eb0a` closed review 3's sole MEDIUM finding (`saysAllPassed` per-run listings and colon-delimited summaries) with all 304 tests in `pnpm test:scripts`, lint, and privacy checks passing, leaving **0 CRITICAL, 0 HIGH, and 0 MEDIUM** findings. Track the **1 LOW** narrow false-positive regression in `saysAllPassed` (Confirmed Issue 1, split per review 3's escalation rule) alongside the 3 carried-over LOW items from reviews 1 and 2 (review 2 Confirmed Issue 2 in `commit-a-change`'s `gateBeforeCommit`, and review 1 Findings 6 and 7 in `otherPayer` and `GIT_DIR` handling) as follow-up tickets.
