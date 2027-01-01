# Pre-PR review of t3/compute-eval-looks, round 2

**Branch:** `t3/compute-eval-looks` vs `origin/main` (merge-base `6d2423a`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `fc20885bdda008ed93a86d2c0cd04019de11f77c` (Wait once in the runner's test without a process list), 0 uncommitted files, 0 untracked files at start, 7 files total, +357 / -14
**Delta under review:** Re-check of [round 1](pre-pr-review-1.md), added by `7536484` (t3/compute-eval-looks pre-PR review 1). The only matching commit is `231eec6` (t3/compute-eval-looks pre-PR review 1 findings 1 and 2: read the clock after the list, and end a session also without one), 2 files, +104 / -10.
**Reviewed against:** [The brief](brief.md) and round 1's findings. Round 1 has no closure table. The commit subject selected the scope. HEAD changes only the scheduling of the persistent failure test after the fix. I ran that version too.
**Date:** 2027-01-01
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                     | Method                                                                                                                                                                                           | Result                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                     | Checked the remote, instructions, status, commit subjects, objects and fix diff. Compared the runner module at the fix and HEAD.                                                                 | Same module. The fix also replaces the undated ratio in finding 3.                                                                                                                  |
| Delayed listing           | `node docs/reviews/t3/compute-eval-looks/repro/scan.mjs`                                                                                                                                         | Passed on macOS. After a 65-second delay, cleanup killed the marked child working in another folder.                                                                                |
| One failed listing        | Ran the same command with `--empty` and ran `node docs/reviews/t3/compute-eval-looks/repro/empty-session.mjs`.                                                                                   | Both passed. The child ended and the session returned 42.                                                                                                                           |
| Regression tests          | Extracted the fix parent's runner files with `git show` into a temporary folder. Ran the three new cases against that module, using the fix commit's sequential version for the persistent case. | All three failed before the fix. The child survived the simulated sleep and both failed listings reached the parser. All three passed at HEAD.                                      |
| Existing behavior and CPU | Timed `pnpm test:scripts evals/history-runner.test.mjs` once per revision in the same temporary fixture. Kept the parent's 29 tests and changed only the runner module.                          | 29/29 each. User plus system CPU seconds in run order were 27.37 on the fix parent, 32.76 on HEAD and 46.82 on the merge-base. One run each gives a direction for these tests only. |
| Persistent failure        | Ran `node docs/reviews/t3/compute-eval-looks/repro/first-error.mjs` with a different first failure and subsequent failures.                                                                      | The session returned 42 and warned once. The folder sweep rejected. The final assertion failed because both messages lost the first cause.                                          |
| Script suite              | `pnpm test:scripts` in this worktree                                                                                                                                                             | 317/317 across 16 files, including detached groups, sibling protection, late starts, interruption and billing stops.                                                                |
| Static checks             | Biome on both changed modules and the new repro, `git diff --check` against the merge-base and `pnpm check:private --range origin/main..HEAD`                                                    | Passed.                                                                                                                                                                             |
| Limits                    | macOS with stand-in sessions, delayed and failed listings                                                                                                                                        | No physical sleep, live paid sessions, Linux execution, full base checkout, app or server checks, or full gate.                                                                     |

**Overall:** Both cleanup failures from round 1 are closed. The fix kept all 29 existing runner cases green. The first failure's cause is missing from the warning when retries run out. This can follow separately.

## Prior-review closure

Two findings fully addressed, one partially addressed, none untouched.

1. **Closed.** The cutoff now uses the time after the listing returns. Both the real delay and the simulated day passed.
2. **Cleanup fixed, diagnostic detail outstanding.** A failed or empty listing triggers bounded retries. The runner still ends its known group, preserves the session result and reports a persistent failure. The remaining detail is listed below.
3. **Closed.** The comment now dates the folder lookup measurements and specifies the two process counts. I checked the wording and did not repeat that historical measurement.

## Approach decisions

- Keep the shared age filter after the listing and use the existing folder and environment checks for ownership.
- Keep the bounded shutdown loops and direct group signal. Carry the first cause to the existing warning and folder removal handler only when discovery stays unavailable.

## Confirmed Issues

### 1. The cleanup warning loses the first listing error, LOW [outside re-check]

- **Location:** `evals/history/lib/run.mjs:239-244,301-303,350-360,463-476`
- **Attribution:** Pre-existing, untouched loss of detail. The merge-base reader at `evals/history/lib/run.mjs:225-226` kept only stdout. The search for `const notListed` with `git log -S` dates the new generic warning to `231eec6`. The fix improves the warning but still loses the cause. This is a gap in the diagnostic requested in round 1, with no new cleanup regression.
- **Real-world trigger:** Process discovery keeps failing during shutdown. The operator knows work may remain but cannot tell why the first listing failed.

**Evidence**

```js
if (status !== 0 || !stdout.trim()) return null
if (unlisted > 0) console.error(`evals: ${notListed}`)
if (!processes) throw new Error(notListed)
```

**Failure mode**

The preserved repro makes the first listing exit 7 with a diagnostic and later attempts exit 8. Both paths report only that processes could still run. Neither identifies the initial failure.

**Recommended fix**

Keep the first failure for each uninterrupted run of failed listings. Include its exit status or spawn error code in the existing diagnostic, with a separate description for empty output. Clear it on recovery.

**Remediation brief**

- **Design intent:** Discovery can fail independently of session execution. The warning explains what might remain without replacing the session result or billing error.
- **Full surface:** Carry the cause from `evals/history/lib/run.mjs:239-244` through `301-303` to `340-360` and directly to `459-476`. The handler at `evals/history/run.mjs:188-195` prints the thrown message. Extend `evals/history-runner.test.mjs:87-107` to distinguish the first failure from later ones.
- **Must preserve:** A successful retry clears the warning. Keep group escalation, bounded retries, stream draining and one diagnostic per failed cleanup path. If no detail is available, retain the current warning. Keep the successful session result and avoid printing process rows or environments.
- **Do not touch:** Leave age calculation, folder boundaries and ownership matching alone.
- **Proof:** Run `node docs/reviews/t3/compute-eval-looks/repro/first-error.mjs` from the repository root. Both messages must identify the first failure. Then run `pnpm test:scripts`.

## Needs Further Investigation

None in the two original failure paths.

## Reviewed and Dismissed

- A missing listing no longer ends the search as though it succeeded. Both transient repros recovered and the persistent test observed the warning and shutdown of a child that ignored termination.

## Minor / nits

None.

## Test quality

All three added cases failed with the unfixed runner. They check actual process exit, session output and cleanup diagnostics. The persistent case accepted a generic warning, which explains why the separate proof above still fails.

## Before opening the PR

- **CI readiness:** The script suite and focused static checks passed.
- **Commit hygiene:** The only review outputs are this document and `repro/first-error.mjs`.
- **Likely reviewer ask:** The paired runs above cover the same existing tests. The three extra tests ran in the full script suite.

## Verdict

Ready with one nonblocking follow-up. No fix regression or remaining cleanup blocker. Counts are 0 CRITICAL, 0 HIGH, 0 MEDIUM and 1 LOW outside the re-check.
