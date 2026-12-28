# Pre-PR review: phon#181 Fix six small server faults from the code audit (adversarial, re-check of review 6)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `4f7db4e` (phon#181 Review 6: name the fix) + 0 files with uncommitted changes, 0 untracked, 30 files total, +1858 / −122
**Re-checked doc:** `docs/reviews/phon-181/pre-pr-review-6.md` (added at `77b8023`, phon#181 pre-PR review 6)
**Scope:** the one fix commit, which matches the closure table

- `93bc81b` finding 1: The directory stays in memory while an approval is being written

**Reviewed against:** phon#181, `pre-pr-review-6.md`, `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass, one reader

## What was verified and how

"Parent" is `93bc81b^`, unpacked in a temporary folder with the worktree's `node_modules`. Everything ran on Node 26.3.0. The repro files of review 6 were not in this folder, so they were copied from the reviewer's scratch folder. Nothing broke, so no repro file is kept here.

| Check                                        | Method                                                                                                                                                             | Result                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Finding 1's own repro                        | `hold-lost-on-eviction.test.ts` on the parent and at HEAD: a forced eviction, and 13 seconds with no call to the directory                                         | Parent: both fail, the entry answers 200 and the adult date replaces it. HEAD: both pass                                           |
| The stated trigger, for longer               | The same race after 45 quiet seconds, on the parent and at HEAD                                                                                                    | Parent: the entry answers 200 and the adult date replaces it. HEAD: the entry answers 502, and only the approval's date is written |
| The fix's regression test                    | `birthdate-entry.test.ts` from `93bc81b`, run on the parent; at HEAD it ran with the suite                                                                         | Parent: that test fails, the other 58 pass. HEAD: 59 pass                                                                          |
| The timer is cleared when an approval ends   | After an approval that succeeded and one that Planning Center refused: evict the directory, then enter a birthdate                                                 | The eviction finishes within its 5-second limit both times. The entry answers 409 and 200, the same as on the parent               |
| The timer when the end never comes           | `endApproval` made to throw, then 61 real seconds                                                                                                                  | The entry answers 502 at first and 200 after the minute, and the directory can then be evicted                                     |
| What worked on the parent                    | Review 6's `approval-hold.test.ts` and review 5's `slow-approval-over-under-18.test.ts` on both sides                                                              | All pass on both sides                                                                                                             |
| The platform's rule                          | Cloudflare's [lifecycle page](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/), fetched on 2026-12-28                         | A pending `setTimeout` prevents hibernation, and prevents eviction for up to 15 minutes, which is longer than the one-minute hold  |
| Existing tests                               | All server Vitest files at HEAD in three shards with a 30-second test limit; the server's Node tests; the three server type checks; Biome on the two changed files | 986 and 30 pass, types and lint pass                                                                                               |
| App tests, a phone, the real Planning Center | Not run                                                                                                                                                            | The fix commit changes no app file. No credentials were used. Eviction was tested in the local runtime only, not on Cloudflare     |

**Overall:** The fix closes the finding. While an approval is being written, the directory now stays in memory for up to the full minute, so a quiet church no longer loses the hold. The timer goes away when the approval ends, and nothing that worked on the parent broke.

## Prior-review closure

| Finding of review 6 | Marked             | Verdict |
| ------------------- | ------------------ | ------- |
| 1 (MEDIUM)          | Fixed in `93bc81b` | Closed  |

This also closes the open part of finding 1 of review 5. Findings 2 and 3 of review 5 (both LOW) have no fix and were not re-checked.

What stays open is what review 6 accepted: a real restart of the directory, such as a deploy or a crash, and a write longer than a minute. The comment on `approveBirthdate` in `apps/server/src/birthdates.ts` says so.

To run the proof from the repo root: `pnpm --dir apps/server exec vitest run test/birthdate-entry.test.ts --testTimeout 30000`.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: an under-18 entry after a forced eviction during the write is refused with 502.
- held: an under-18 entry after 13 quiet seconds during the write is not replaced by the adult date.
- held: an under-18 entry after 45 quiet seconds during the write is refused with 502, and only the approval's date is written.
- held: an approval that succeeded and one that was refused leave no timer that keeps the directory in memory.
- held: when the end of an approval never arrives, the hold and the timer are gone after a real minute.
- held: another person's entry, an entry after a failed approval, a second approval during the write, and a decline after it answer the same on both sides.

## Verdict

No proven break: 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. The fix for review 6 closes its finding and caused no regression, so nothing from this re-check blocks the merge.
