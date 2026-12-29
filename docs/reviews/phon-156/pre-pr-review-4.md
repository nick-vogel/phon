# Pre-PR review: phon#156 three server faults, re-check of review 3

**Branch:** `phon-156-server-faults` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `9729502b1338a2f2435955f54e691f055698aeff` (phon#156 Review 3: name the fixes) + 0 files with uncommitted changes, 0 untracked, 17 files total, +875 / −98
**Re-checked doc:** `docs/reviews/phon-156/pre-pr-review-3.md`
**Delta under review:** the two fix commits of that doc, and nothing else on the branch:

- `0ef6560` (phon#156 pre-PR review 3 finding 1: No request to Expo carries a message deleted before it), 3 files, +54 / −5
- `a21e53a` (phon#156 pre-PR review 3 finding 3: Say that a missing EMAIL_HASH_KEY stops GIF search too), 1 file, +1 / −1

The doc's closure table names the same two commits.
**Reviewed against:** what findings 1 and 3 of review 3 said should change
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, one reader, `--recheck`, no agents

## What was verified and how

The server tests and every change to the source ran in scratch copies outside the repository. "Parent" is `0ef6560^`.

| Check                                                           | Method                                                                                                                 | Result                                                                                                                                                                                                              |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finding 1's two tests on the parent's source                    | HEAD's `push.test.ts` on the parent                                                                                    | Both red: 101 pushes where 100 were due, and 2 where none were. The other 47 pass                                                                                                                                   |
| The same file at HEAD                                           | `pnpm --filter @phon/server exec vitest run test/push.test.ts`                                                         | 49 pass                                                                                                                                                                                                             |
| A delete at a later point than the tests use                    | Throwaway test, the same input on the parent and at HEAD                                                               | 250 devices, deleted during the second request: 3 requests and 250 pushes before the fix, 2 and 200 after. Two projects, deleted during the first request sent apart: 3 requests and 2 pushes before, 2 and 1 after |
| A message nobody deletes                                        | The same throwaway test, both sides                                                                                    | Same on both sides: 250 devices take 3 requests and get 250 pushes, 2 devices of two projects take 3 and get 2, 101 devices of two projects take 4 and get 101                                                      |
| Each new check, broken on purpose                               | Three changes to `sendToExpo`, one at a time, against `push.test.ts`                                                   | All go red (see Test quality)                                                                                                                                                                                       |
| Finding 3's sentence                                            | Read against `gifs.ts`, `keyed-hash.ts` and `email-sign-in.ts`, and the tests that set the key to missing and to empty | True for all four routes, with GIF search turned on. Those tests pass                                                                                                                                               |
| Whole server suite at HEAD                                      | `vitest run` in two shards, then the Node tests                                                                        | 985 pass, 29 pass                                                                                                                                                                                                   |
| Types, lint, private terms                                      | `pnpm --filter @phon/server typecheck`, `pnpm lint`, `pnpm check:private` and with `--range origin/main..HEAD`         | Pass                                                                                                                                                                                                                |
| CI on PR #185                                                   | `gh pr checks 185` at this HEAD                                                                                        | App tests, and lint, type check and scripts pass. Server tests had not finished when this was written                                                                                                               |
| The app's tests, `pnpm test:scripts`, Expo itself, a real phone | Not run here. The two commits change no app file and no script                                                         | Not run                                                                                                                                                                                                             |

**Overall:** Both fixes close their findings, and no regression was found. No request to Expo starts once the channel has the message as deleted, both between batches and between the requests sent apart by project.

## Prior-review closure

| Finding                                                          | State                                  | Verdict                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 (MEDIUM), a deleted message still pushed by later requests     | Fixed in `0ef6560`                     | **Closed.** The channel is asked right before each request, with nothing awaited between the answer and the request. Both triggers the finding names were run. The two comments it named now say what happens, and PR #185's text no longer lists the limit of more than 100 devices |
| 2 (LOW), an admin's own message deleted while they send it again | Left open, with its reason in review 3 | Not re-checked, since no commit claims to fix it                                                                                                                                                                                                                                     |
| 3 (LOW), comment hygiene in `README.md`                          | Fixed in `a21e53a`                     | **Closed.** The sentence is the one the finding asked for                                                                                                                                                                                                                            |

## Approach decisions

- **Read the message again right before each send, with nothing awaited in between.** Finding 1's fix follows this decision of review 3.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **The check that moved from `sendPushes` into the loop of `sendToExpo`:** the first pass of the loop makes it before the first request, and with no devices left there is no request to stop. The test "is not pushed when its author deletes it while the registry says whose devices to push to" goes red without it.
- **The other callers of `sendPushes`** (`sign-in.ts:212`, `moderation.ts:82`, `birthdates.ts:47`): they pass no `stillDue`, so its default always says yes and they send as before.

## Test quality

Tests added by the fixes: 2. Red on the parent: 2. Tests that cannot fail: none.

| Break                                           | Result                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| No check before a batch                         | Two tests go red: the delete while the registry answers, and the delete during the first request        |
| The check before the first batch only           | "is in no request to Expo after the one its author deletes it during" goes red                          |
| No check before a request sent apart by project | "is not sent again by project when its author deletes it while Expo refuses the first request" goes red |

## Before opening the PR

- **PR #185 is already open** at this HEAD.
- **CI readiness:** the server tests in CI still have to pass.
- **Commit hygiene:** commit this doc.

## Verdict

**Ready to merge once CI is green.** Findings 1 and 3 are closed and neither fix broke anything found here. Finding 2 stays open as a LOW follow-up and does not block.
