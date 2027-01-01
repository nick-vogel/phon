# Pre-PR review: t3/compute-eval-looks History cleanup re-check (adversarial)

**Branch:** `t3/compute-eval-looks` vs `origin/main` (merge-base `6d2423a`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `8b32121d1a0816f618faf72d57ec5c10bc0a5343` (t3/compute-eval-looks pre-PR review 3 findings 1 and 2: confirm an empty look, and test each way to end a process alone), clean at start, 14 files total, +924 / -23
**Delta under review:** Re-check of [round 3](pre-pr-review-3.md), added by `98a1026` (t3/compute-eval-looks adversarial pass 1). HEAD is the only matching fix commit. It changed `evals/history/lib/run.mjs` (+15 / -8) and `evals/history-runner.test.mjs` (+64 / -17).
**Reviewed against:** [The brief](brief.md), round 3, `AGENTS.md`, `testing`, `tests-can-go-red`, `test-every-fallback-path` and `measured-claims`. Round 3 has no closure table. The commit names findings 1 and 2 and also replaces the assertion in 4.
**Date:** 2027-01-01
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                           | Method                                                                                                                                                                | Result                                                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                           | Verified origin, instructions, commit objects, status, fix diff and caller. Ran on macOS arm64 with local stand-ins.                                                  | One fix commit. No Linux run or paid session.                                                                                                                                                                                          |
| Grader handoff                  | Ran `node docs/reviews/t3/compute-eval-looks/repro/handoff.mjs` on the fix parent and HEAD.                                                                           | Held. The detached child survived on the parent and ended on HEAD.                                                                                                                                                                     |
| Independent group cleanup       | Ran `node docs/reviews/t3/compute-eval-looks/repro/group-fallback.mjs` on both revisions.                                                                             | Held. The parent test passed without a group kill. HEAD recorded a group kill and no direct kill of the leader.                                                                                                                        |
| Overlapping helper              | Ran `node docs/reviews/t3/compute-eval-looks/repro/overlap.mjs` on both revisions.                                                                                    | Held. The parent assertion failed. HEAD passed. The other helper stayed alive in both runs.                                                                                                                                            |
| Regression tests                | Ran HEAD's runner tests filtered with `-t 'middle of a look                                                                                                           | says so when they never can be'`against the parent module in a scratch tree. Then disabled group signals there by replacing`return process.kill(-group, name)`with`return false` in the HEAD module and reran the second test.         | Both tests failed on the parent. The grader child and the worker marked by its environment survived. With signals disabled, the second test failed on its own helper's live PID at line 159. Both passed on unmodified HEAD. |
| Existing runner cases and CPU   | Timed `/usr/bin/time -p pnpm test:scripts evals/history-runner.test.mjs` in the same scratch tree, keeping the parent's 32 tests and swapping only the runner module. | Held. 32/32 on each. One sample per module on this Mac gave 27.92 CPU seconds on the parent and 30.82 on HEAD, user plus system. Elapsed times were 17.46 and 18.04 seconds. This comparison measures the fix against its parent only. |
| HEAD suites                     | Ran `pnpm test:scripts evals/history-runner.test.mjs` and `pnpm test:scripts evals/history.test.mjs`.                                                                 | 33/33 and 71/71 passed. The 33-test run took 31.38 CPU seconds and 18.90 seconds elapsed.                                                                                                                                              |
| Confirmation at the retry limit | Ran [last-look.mjs](repro/last-look.mjs) against the parent and HEAD.                                                                                                 | Broke on both. The only successful list was the twentieth. Both returned success. See follow-up 1.                                                                                                                                     |
| Static checks                   | Biome on both changed files and the new probe, `git diff --check origin/main...HEAD` and `pnpm check:private --range origin/main..HEAD`.                              | Passed.                                                                                                                                                                                                                                |

**Overall:** Both MEDIUM reproductions are closed. The revised test also ignores another run's helper. No regression was proved. Cleanup still gives no warning if the first successful empty list arrives on the last attempt.

## Prior-review closure

Three original failures closed, one untouched. The additional exhaustion safeguard requested under finding 1 remains incomplete.

1. **Closed for the reported handoff.** A fresh scan finds the child after its launcher exits. A failed listing or a match resets the empty count. See follow-up 1 for the limit.
2. **Closed.** The folder sweep and session use separate roots. Disabling group signals now makes the test fail.
3. **Untouched.** The backward clock cutoff is unchanged and outside the fix commit. Its LOW follow-up remains open. I did not rerun the clock probe.
4. **Closed by the same test change.** The assertion checks the recorded helper PID in the session's own folder.

## Confirmed Issues

### 1. Cleanup can report success after just one empty list at the retry limit, LOW [outside re-check]

- **Location:** `evals/history/lib/run.mjs:463-484`, `evals/history/run.mjs:188-196`
- **Attribution:** Pre-existing, untouched at exhaustion. `git show 6d2423a:evals/history/lib/run.mjs` lines 424-438 already allowed successful exhaustion. The fix parent at lines 459-477 accepted a single successful empty list. `git log -S'if (empty === 2)' origin/main..HEAD -- evals/history/lib/run.mjs` points to HEAD for the new confirmation rule. The final return still permits the same outcome.
- **Real-world trigger:** Process listing recovers on the last attempt during cleanup. The probe forced that timing on an empty tree. No surviving worker or real occurrence of this timing was demonstrated.

**Evidence**

```js
empty = processes && found.length === 0 ? empty + 1 : 0
if (empty === 2) return
```

After the loop, the only error check is `if (!processes) throw new Error(notListed)`.

**Failure mode**

The first 19 age listings fail. The twentieth succeeds with no match. The count reaches one and the function falls through. Both runs printed `{ looks: 20, result: 'resolved' }`. The caller can proceed to folder removal without the confirmation requested in round 3.

**Recommended fix**

Keep the early return after two consecutive empty lists. On exhaustion keep the existing error when the final listing failed and throw a distinct cleanup error when the listing succeeded but confirmation is incomplete.

**Remediation brief**

- **Design intent:** Only confirmed emptiness should allow removal. The caller already catches cleanup failures and reports them without replacing the run's original error.
- **Full surface:** Change the exit at `evals/history/lib/run.mjs:483`. Cover final-attempt recovery beside `evals/history-runner.test.mjs:85-94` with the existing age-list helper. The shared handler at `evals/history/run.mjs:188-196` serves both calls at lines 204 and 281.
- **Must preserve:** Keep the 20 attempts, immediate confirmation, reset after failures or matches, best-effort sweep and persistent listing error. Keep both history suites green. If the final listing also fails, the existing listing error must still reach the warning handler.
- **Do not touch:** The group fallback, test root separation and PID checks passed independently.
- **Proof:** `node docs/reviews/t3/compute-eval-looks/repro/last-look.mjs` exits 1 on HEAD. It should exit 0 with 20 looks and a cleanup error.

## Reviewed and Dismissed

- held: The original grader handoff now ends the child before returning.
- held: Group escalation ran independently, and disabling it made the revised test fail.
- held: The overlapping helper stayed alive without failing the revised test.
- held: All 32 parent runner cases passed with each module, including interruption, changed folders, sibling protection and simulated sleep.

## Verdict

Zero CRITICAL, zero HIGH, zero MEDIUM, one LOW outside the re-check. No merge blocker from this pass. The prior LOW clock follow-up remains separate.
