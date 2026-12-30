# Pre-PR review: phon#219 Check the channel on wake (adversarial)

**Branch:** `phon-219-check-on-wake` vs `origin/main` (merge-base `a3aa2a2`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)  
**Reviewed at:** HEAD `e60f37400b1f71669b06b3c9a4bedb5cffe9fe7c` (phon#219 pre-PR review 3), clean worktree, 15 files total vs merge-base, +979 / -35  
**Re-checked:** `docs/reviews/phon-219/pre-pr-review-2.md`, added in `64ad10b` (phon#219 pre-PR review 2). The three fix commits below match its closure table and together change 9 files, +279 / -113.  
**Reviewed against:** [phon#219](https://github.com/nick-vogel/phon/issues/219), review 2, AGENTS.md and the repository testing and public-repository rules  
**Date:** 2026-12-30  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass (re-check)

## Prior-review closure

All three MEDIUM findings are fully fixed. None are partial or untouched.

| Finding | Fix commit                                                                                                               | Result                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 1       | `b1a98d5` phon#219 pre-PR review 2 finding 1: an answer from before a sleep could end the check after it                 | A return after the deadline and tolerance replaces the old check. Only the new answer can clear it.                             |
| 3       | `4282d44` phon#219 pre-PR review 2 finding 3: the regular timeout could mark a message not sent in its first six seconds | Either heartbeat timeout during the check leaves pending attempts on their original clocks. A retry has its own attempt number. |
| 2       | `4f46405` phon#219 pre-PR review 2 finding 2: sending during the check held back the reconnect of a silent channel       | Pending sends no longer extend the five-second check. The screen keeps the delivery wait across reconnection.                   |

## What was verified and how

| Check                    | Method                                                                                                                                                                                                       | Result                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkout and scope       | Checked the remote, instructions, ticket, commit subjects and closure table. Read each fix and traced the heartbeat through socket events to the screen and pending sends.                                   | The session resumed after review 3 was committed. The only change since `8222ea8` (phon#219 pre-PR review 2 remediation record) was that document. Repeated verification at the new HEAD.                                                                                |
| Parent comparisons       | In a scratch tree, loaded all five changed production files from each fix's parent with `git show`. Repeated the same inputs on HEAD. Checked the restored files against the checkout before the full suite. | The former failures below appeared on the corresponding parents. No passing control failed on HEAD.                                                                                                                                                                      |
| 1. Queued answer         | Ran `node --test docs/reviews/phon-219/repro/queued-pong.mjs` and the socket event tests, including three orders of foreground, old answer and overdue timer.                                                | Held. The parent received no drop after the 60-second sleep. HEAD dropped once after five seconds. A new answer kept the connection open, and ordinary repeated returns kept the first deadline.                                                                         |
| 2. Send on return        | Ran `sh docs/reviews/phon-219/repro/run-send-deadline.sh` with no regular ping outstanding and the router tests for sends before and during the check.                                                       | Held. The parent still had one connection at six seconds. HEAD had two, with the message still sending at 14.9 seconds and marked not sent at 15.1 seconds.                                                                                                              |
| 3. Regular timeout first | Ran the same script with a regular ping outstanding for 12 seconds. Also ran the seven router tests from the fix commit before the later test refactor against its parent and HEAD.                          | Held. The parent showed a failed send at six seconds. HEAD kept it pending through 14.9 seconds. The three formerly failing router cases passed, including refused reconnects, a retry followed by a drop, and recovery of a stored message after a failed history read. |
| Regression controls      | Ran `channel-socket-events.test.ts`, `pending-sends.test.ts`, `dead-connection.test.tsx` and `channel-send-delivery.test.tsx` with the preserved cases.                                                      | On HEAD all 33 Node cases and 23 router cases passed, including ordinary drops, healthy returns, refusals and settlement.                                                                                                                                                |
| Project tests            | Ran `pnpm test` in the scratch tree at HEAD without the extra router repro.                                                                                                                                  | An initial run ran out of disk space while writing caches. The rerun passed all 403 app unit, 250 router, 1,013 server Vitest and 30 server Node tests. Both standalone repro commands also passed.                                                                      |

**Overall:** The observed reconnect and message deadlines now hold together in both send cases. The sleep case rejects the queued answer and still accepts a fresh one. These tests control time and socket delivery and do not measure phone or network latency.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. A reply queued before sleep could not cancel the replacement check.
- held: 2. Sending did not delay reconnection beyond six seconds on the test clock.
- held: 3. The earlier regular timeout preserved the current attempt's wait without extending that protection to a retry.

## Verdict

No proven break. Zero CRITICAL, HIGH, MEDIUM or LOW findings. All three prior blockers are closed. Nick owns the merge under phon#219.
