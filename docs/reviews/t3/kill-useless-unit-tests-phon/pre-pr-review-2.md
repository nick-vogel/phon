# Pre-PR review 2: re-check of the fixes for review 1

**Branch:** `t3/kill-useless-unit-tests-phon` vs `origin/main` (merge-base `e04d7e019b033f3136724795a9faaaffd7ba1b89`)
**Reviewed at:** HEAD `df82ca2ba237aaa6c928ed683a367b789ebd0432` (Record the fixes of review 1), 0 uncommitted files, 0 untracked files
**Re-check of:** `docs/reviews/t3/kill-useless-unit-tests-phon/pre-pr-review-1.md`, added by `0fff5ae` (Test purge pre-PR review 1)
**Scope:** the fix commits, and nothing else on the branch:

- `5dcbfd4` Test purge pre-PR review 1 finding 1: the token could rotate after the registration had ended
- `6d297f3` Test purge pre-PR review 1 finding 2: hold again that an install goes through no linked package folder
- `9c33445` Put back three cases that were the only guard against a break (finding 3)

**Reviewed against:** the findings of review 1, and `docs/reviews/t3/kill-useless-unit-tests-phon/brief.md` (no issue)
**Date:** 2027-01-01
**Reviewer:** Claude Opus 5.6, one reader, no subagents

The subject search for "pre-PR review 1 finding" gives the first two commits only. The closure table also names `9c33445` for finding 3, whose subject has other words. It was checked too, since the table marks the finding as fixed. `ffc6dd7` (Correct the counts after review 1) changes only `report.md`, and its counts were read because the briefs ask for them.

## What was verified and how

Each break ran in a scratch tree of HEAD and in one of the fix commit's parent.

| Check                                                                 | On the parent           | On HEAD                                                                      |
| --------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| Finding 1: `repro/rotation-dropped-event-late.patch`                  | 9 passed, break missed  | 1 failed, the rotation test                                                  |
| Finding 1: event held back 80 ms, product code whole                  | Not run                 | 9 passed, 3 of 3 runs                                                        |
| Finding 1: registrations no longer queued, event on time              | 3 failed, 3 of 3 runs   | The same 3 failed, 3 of 3 runs                                               |
| Finding 2: `repro/install-skips-package-link-check.patch`             | 26 passed, break missed | 1 failed of 27, `packages/types` with an install                             |
| Finding 3: a stopped history read reports a failure when it answers   | 66 passed, break missed | 1 failed of 66, "passes on nothing from a read still in flight once stopped" |
| Finding 3: the smoke check accepts any JSON object                    | 11 passed, break missed | 1 failed of 12, "an object with no list"                                     |
| Finding 3: an `application/octet-stream` upload is typed by its bytes | 36 passed, break missed | 1 failed of 37, the `application/octet-stream` row                           |

| Check on whole code at HEAD                          | Result                                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| The five changed test files                          | All pass: push registration 9, channel messages 66, images 37, scratch tree and smoke check 39 |
| Biome on those five files                            | Clean                                                                                          |
| `pnpm check:private --range origin/main..HEAD`       | Pass                                                                                           |
| CI on HEAD, pull request #246                        | The required check and every job it needs succeeded                                            |
| Counts in `report.md` and in the pull request's text | Agree: 2,092 - 35 - 9 + 10 = 2,058, with 14 tests and 21 rows cut                              |
| `pnpm gate --all`, the local times, the CI times     | Not run again: the fixes change test files only, and CI ran every suite                        |

**Overall:** All three fixes close their findings, and none broke anything. The one risk worth a run was in fix 1: the test now lets the first registration end right after the rotation, which could have hidden a break where registrations run side by side. It does not: that break still fails the test every time.

## Prior-review closure

- **Fully fixed: 3.** Findings 1 and 2 (MEDIUM) and finding 3 (LOW).
- **Partially fixed: 1.** Finding 5 (LOW): the report's sentence on the package list is corrected, and its three other entries are deferred.
- **Untouched: 1.** Finding 4 (LOW), deferred.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **A held answer that never comes, when the rotation test fails before `answerFirst()`:** the test has then failed already, and `beforeEach` clears `heldExpoAnswers`. The test for a session that ends during its registration works the same way.
- **The comment above the image types, "The last two are names every JavaScript object holds":** still true, since `application/octet-stream` went in before them.

## Test quality

No new test shape. The fixes change how one test holds a registration open, and put back three rows and one assertion that `main` has. Each goes red on its break, as the table shows.

## Before opening the PR

- **CI readiness:** green on HEAD.
- **Commit hygiene:** commit this document.

## Verdict

**Ready, with follow-ups.** Nothing from review 1 blocks pull request #246 from leaving draft. Finding 4 and the rest of finding 5 stay open as LOW follow-ups.
