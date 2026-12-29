# Pre-PR review: phon#181 Fix six small server faults from the code audit (re-check, not carried out)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `07d2543` (phon#181 pre-PR review 1) + 0 files with uncommitted changes, 0 untracked
**Re-checked doc:** `docs/reviews/phon-181/pre-pr-review-1.md` (added at `07d2543`, phon#181 pre-PR review 1)
**Scope:** none. The re-check's list of fix commits is empty
**Reviewed against:** `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, one reader

## What was verified and how

| Check                                                            | Method                                                                                                                                   | Result                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| The list of fix commits                                          | `git log --reverse --format='%H %s' 07d2543..HEAD --grep "pre-PR review 1 finding"`                                                      | Empty                                             |
| The same subject anywhere on the branch                          | `git log --format='%h %s' origin/main..HEAD --grep "pre-PR review 1 finding"`                                                            | Empty                                             |
| The list against the closure table                               | The table in `pre-pr-review-1.md` against `git log origin/main..HEAD`                                                                    | They differ: the table names five commits (below) |
| Four server test files at HEAD                                   | In `apps/server`: `pnpm exec vitest run test/badge.test.ts test/birthdate-entry.test.ts test/connect.test.ts test/broken-escape.test.ts` | 124 of 124 pass, on Node 26.3.0                   |
| Two app test files at HEAD                                       | In `apps/app`: `node --test test/channel-preview.test.ts` and `pnpm exec jest test/router/birthdate-conflict.test.tsx`                   | 20 of 20 and 9 of 9 pass, on Node 26.3.0          |
| Whether each finding is closed, and whether a fix broke anything | Not run: with an empty list there is no surface to check                                                                                 | No verdict on any finding                         |

**Overall:** No fix was re-checked. The list is empty for two reasons: no commit subject on the branch holds `pre-PR review 1 finding`, and the doc was committed after the fixes, so no commit follows it. The passing tests show only that HEAD is green in those files. They are not a verdict on the fixes.

## Confirmed Issues

None, because nothing was checked. **This doc is not a clean re-check and must not count as one.**

## The commits the closure table names

All five come before `07d2543`, the commit that added the doc.

| Finding    | Commit    | Subject                                                                                        |
| ---------- | --------- | ---------------------------------------------------------------------------------------------- |
| 1 (MEDIUM) | `126ae10` | phon#181 Approvals: check the waiting birthdate again right before it is written               |
| 2 (MEDIUM) | `c97df66` | phon#181 Badge: test that a list load keeps every pending eviction                             |
| 3 (LOW)    | `281a649` | phon#181 Declines: an admin declines only the birthdate they saw                               |
| 5 (LOW)    | `b500588` | phon#181 Channel list: a preview never ends in half an emoji                                   |
| 6 (LOW)    | `fe8f727` | phon#181 Comments and README: say what the badge, the connect refusals and the approval do now |

Finding 4 has no commit. The table marks it open.

## Test quality

Audit not run, for the same reason.

## Before opening the PR

Run the re-check again with its commits named, since the branch is pushed and new subjects would need a force push. `~/.claude/docs/review/gate-procedures.md` already has that form for a ticket's review passes: "with the fix commits <sha>,<sha>,... as its whole surface, in place of its doc lookup". The commits are `126ae10`, `c97df66`, `281a649`, `b500588` and `fe8f727`.

## Verdict

**Not ready to open the PR on this pass.** Findings 1 and 2, the two that `pre-pr-review-1.md` made the gate, are marked fixed by their author and have no independent verdict yet.
