# Pre-PR review: phon#205 Skip the idle access scan (adversarial)

**Branch:** `phon-205-skip-idle-access-scan` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)
**Reviewed at:** HEAD `bb163a9e2103ebd968f7a116a18a1f15ccc587bf` (phon#205 pre-PR review 1), clean worktree, 3 files total, +103 / −1
**Reviewed against:** [phon#205](https://github.com/nick-vogel/phon/issues/205), `AGENTS.md`, repository testing, waiting and public repository rules, and `tests-can-go-red`
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

The diff covers `apps/server/src/church-directory.ts` (+4 / −1), `apps/server/test/failed-eviction.test.ts` (+40) and the prior review record (+59). The last file contributes only to the diff totals. The probes used local Durable Objects in scratch trees. Checks 1 to 8 ran with both the base and HEAD versions of the directory against the same expectations.

| Check                                 | Method                                                                                                                                   | Result                                                                                                                          |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Setup, callers                        | Traced `pendingEvictions` and `closeLostSockets` with `git grep`                                                                         | The sole production reader is in `roster-sync.ts:288`. Roster sync, Worker and birthdate flows share it.                        |
| Setup, project tests                  | `pnpm test` on unmodified HEAD in a scratch tree                                                                                         | Passed, including the socket, session, roster sync and badge tests.                                                             |
| Setup, public history                 | `pnpm check:private --range origin/main..HEAD`                                                                                           | Passed.                                                                                                                         |
| 1. Session only                       | Queued a member, an admin with oversight and a person without access                                                                     | Held. Only the first two limited the close to ended sessions.                                                                   |
| 2. Oversight only                     | Removed the session table and queued lost oversight                                                                                      | Held. One full close with no mention deduction.                                                                                 |
| 3. Membership only                    | Removed both optional tables and queued lost membership                                                                                  | Held. One full close with mention deduction requested.                                                                          |
| 4. Overlapping losses                 | Queued all three kinds for one pair and an ended session for another. Read twice and acknowledged the first pair twice.                  | Held. Two ordered entries with stable marks. Only the other pair remained.                                                      |
| 5. Restored membership                | Queued both losses for two current members and ended one member's session                                                                | Held. Only the member with an ended session stayed queued, with no mention deduction.                                           |
| 6. Late acknowledgements              | Read concurrently, signed the person out again, then acknowledged both old entries                                                       | Held. Both channels remained queued with fresh marks.                                                                           |
| 7. Access read failure                | Renamed the channels table during a call to `closeLostSockets`, restored it and read again                                               | Held. The caller logged the failure and the same eviction and mark remained.                                                    |
| 8. Queue read failure                 | Renamed the main queue with an oversight row pending, then restored it                                                                   | Held. The read threw and the next read returned the oversight row.                                                              |
| 9. Idle with unrelated rows           | Hid both people and channels, put another church's rows in every available queue and read twice for all four optional table combinations | Held. Every result was empty and all unrelated rows remained.                                                                   |
| 10. New directory                     | Compared the schema before and after asking an unseeded object for evictions                                                             | Held. Empty result and unchanged schema.                                                                                        |
| 11. First sign-out after an idle read | Started without the session table, ended sessions, acknowledged both entries and hid channels                                            | Held. The next read found both entries and the final idle read returned empty.                                                  |
| 12. Regression sensitivity            | Ran the new test with 2 people and 1 channel versus 40 people and 10 channels, swapping only the directory source                        | Held. The base failed the equality assertion at 159 versus 993 rows read. HEAD returned two empty lists with equal read counts. |

**Overall:** An idle directory answered without either access table, even when another church had pending rows. With work queued, both versions agreed on which sockets to close, when to take mentions and which rows to retain for retry.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. Session rows alone preserved the distinction between current access and lost access.
- held: 2. An oversight row alone triggered the close without taking mentions.
- held: 3. A membership row alone still requested mention removal on an older schema.
- held: 4. Overlapping rows collapsed to one entry per pair and repeated acknowledgement left the other pair intact.
- held: 5. Restored membership cleared stale losses and preserved the ended session.
- held: 6. Concurrent reads agreed and stale acknowledgements could not clear a later sign-out.
- held: 7. A failed access scan reached the caller's retry path without losing the pending mark.
- held: 8. A failed queue query surfaced and left the oversight row available for retry.
- held: 9. No idle read needed people or channels in any of the four schema combinations.
- held: 10. Reading a fresh directory created no tables.
- held: 11. A prior empty result did not mask a newly created session queue.
- held: 12. The regression test caught the base scan and passed on HEAD.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. No merge blocker or follow-up from this pass.
