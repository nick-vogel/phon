# Pre-PR review: phon#160 give sign out a time limit (adversarial)

**Branch:** `phon-160-sign-out-limit` vs `origin/main` (merge-base `72771be1309be225fd8f170509689107723b1c51`, `Merge pull request #166 from nick-vogel/phon-159-speak-status-lines`)
**Reviewed at:** HEAD `233f22b54e3ac6cb1393aab2c7578e3dfea95171` (`phon#160 check the ended read itself, not Jest's count of timers`), clean working tree, 14 files total, +1061 / -34
**Delta under review:** Re-check of [pre-pr-review-3.md](pre-pr-review-3.md), finding 1. The only matching fix is `3b8ead92ea8582cb6fa0668eb47e9b7514f7c345` (`phon#160 pre-PR review 3 finding 1: a member answer still arriving is not cut off`).
**Reviewed against:** [phon#160](https://github.com/nick-vogel/phon/issues/160), review 3 and its closure table
**Date:** 2026-12-28
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The fix changed four files under `apps/app/` (+161 / -13). They are `src/api/body-parts.ts` (+43), `src/api/client.ts` (+6/-3), `src/api/time-limit.ts` (+20/-9) and `test/router/slow-network.test.tsx` (+92/-1). The comparison used the fix's parent `ac67f7ebd09874e4032328e7a911a55b0aff4de2` (`phon#160 pre-PR review 3`). The app source at HEAD matches the fix. The tests ran with HEAD's updated assertions.

## What was verified and how

| Check                       | Method                                                                                                                                                  | Result                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope          | Checked origin, Phon instructions, status, commit objects and the fix subject after review 3                                                            | Clean start. The commit list matches the closure table.                                                                                 |
| Parent comparison           | Loaded the parent's client and timer from a temporary directory with the same repro and router tests as HEAD                                            | 39 of 42 passed on the parent. Only the repro and the two timing tests failed. All 42 passed at HEAD.                                   |
| R1. Original failure        | `pnpm --dir apps/app exec jest --runInBand --config ../../docs/reviews/phon-160/repro/deadline.config.cjs`                                              | Held. Both readers timed out on the parent. At HEAD both received the member from one request with parts at 8,500, 9,700 and 10,600 ms. |
| R2. Progress and completion | `slow-network.test.tsx` split a name inside a UTF-8 character and ended the response at 27 seconds                                                      | Held. The parent timed out. At HEAD both readers got the full name and the signal stayed live ten seconds after completion.             |
| R3. Stalled body            | Sent bytes at nine seconds and an empty part five seconds later                                                                                         | Held. The parent failed early. HEAD waited until 19 seconds, cancelled the stream once and let the next request succeed.                |
| R4. Replacement read        | Ran the new test for late success and repeated review 3's A8 with the old timeout five seconds into the replacement read                                | Held on both versions. Neither outcome displaced the new read.                                                                          |
| R5. Error and fallback      | Ran identical temporary tests of invalid JSON and a stalled response with no stream on both versions                                                    | Held on both. Invalid JSON rejected both callers. The stalled read expired after ten seconds. Each next read succeeded.                 |
| R6. Existing callers        | Compared the 38 prior cases in the slow network and channel notices suites on the parent and HEAD                                                       | Held on both, including sign out, notice deadlines and member retry.                                                                    |
| Project tests               | `pnpm test`                                                                                                                                             | Passed. App 360 unit and 181 router tests, server 961 worker and 16 unit tests. Jest forced one worker to exit.                         |
| Worker warning              | `pnpm --dir apps/app exec jest --runInBand --detectOpenHandles --runTestsByPath test/router/slow-network.test.tsx test/router/channel-notices.test.tsx` | All 41 passed. No open handle reported in these suites.                                                                                 |

**Overall:** The member read now gets ten seconds from the last nonempty part. The original failure is closed and the comparison found no regression. The tests used simulated timing and response streams. They did not measure network behaviour on a phone.

## Prior-review closure

1 fully fixed, 0 partially fixed, 0 untouched. Review 3 finding 1 (MEDIUM) closed. R1 to R3 failed before the fix and passed at HEAD. The late success case in R4 passed on both versions and checks preservation of the replacement read.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: R1. The original three-part response reached both readers.
- held: R2. A split character survived the long read and no later timeout aborted it.
- held: R3. An empty part did not extend the wait and retry worked after cancellation.
- held: R4. An old success or timeout left the replacement intact.
- held: R5. Malformed JSON and a stalled whole-body read allowed retry.
- held: R6. Existing callers kept their deadlines and recovery behaviour.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. No merge blocker from this re-check.
