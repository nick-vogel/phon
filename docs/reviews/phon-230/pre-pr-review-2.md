# Pre-PR review: phon#230 Show a photo I posted from my phone's own file (re-check)

**Branch:** `phon-230-own-photo-from-file` vs `origin/main` (merge-base `a3aa2a2`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)
**Reviewed at:** HEAD `055d59b` (`phon#230 pre-PR review 1 remediation`) + 0 files with uncommitted changes, 3 files changed since `735a84b` (+112 / -15; 7 files total vs `origin/main`, +943 / -22 including review docs and repro)
**Re-checking:** `docs/reviews/phon-230/pre-pr-review-1.md` (added at `735a84b`, `phon#230 pre-PR review 1`)
**Scope (fix commits):** `9acac06` (`phon#230 pre-PR review 1 finding 1: an upload outlived its session`; `apps/app/src/api/images.ts` +37 / -7, `apps/app/test/router/own-photo.test.tsx` +65 / -8)
**Reviewed against:** `docs/reviews/phon-230/pre-pr-review-1.md` (Finding 1 and remediation table), `AGENTS.md`, and `.claude/rules/public-repository.md`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                  | Method                                                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                      |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Re-check surface                                       | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/phon-230/pre-pr-review-1.md)` (`735a84b`) and `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"`                                                            | 1 fix commit (`9acac06`), matching `pre-pr-review-1.md`'s remediation table (`055d59b` only appended the remediation table)                                                                                                                 |
| Finding 1 preserved repro (HEAD)                       | `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/jest.config.cjs`                                                                                                                                                                  | pass: 4/4 passed on `055d59b`                                                                                                                                                                                                               |
| Finding 1 preserved repro (parent `9acac06^`)          | Temporary Jest transform under `mktemp -d` swapping `git show 9acac06^:apps/app/src/api/images.ts` (no `git worktree add`)                                                                                                                                      | fail: 4/4 failed on `9acac06^`, confirming red-to-green                                                                                                                                                                                     |
| New and tightened regression tests (HEAD)              | `pnpm --filter @phon/app exec jest test/router/own-photo.test.tsx --detectOpenHandles`                                                                                                                                                                          | pass: 13/13 passed, exits cleanly with zero open handles                                                                                                                                                                                    |
| New and tightened regression tests (parent `9acac06^`) | Same `mktemp -d` swap of `9acac06^:apps/app/src/api/images.ts` against `test/router/own-photo.test.tsx`                                                                                                                                                         | 4 failed, 9 passed, 13 total (the tightened `waiting = true` session-end test and the 3 new cross-session tests fail red on `9acac06^`; the 4th new test guards same-session re-save against over-clearing)                                 |
| Direct callers and related image/session suites        | `git grep` across `apps/` for `localImage`, `localGif`, `sendImage`, `forgetImages`, and `pnpm --filter @phon/app exec jest test/router/forget-images.test.tsx test/router/native-image-clients.test.tsx test/router/auth-routing.test.tsx --detectOpenHandles` | pass: 3 suites, 19/19 passed, zero open handles; all call sites (`_layout.tsx:104`, `[channelId].tsx:548, 839, 865-866`) verified                                                                                                           |
| Full app test suite                                    | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                  | pass: 384 `node --test` tests (78 suites) and 256 Jest router tests (29 suites)                                                                                                                                                             |
| Typecheck                                              | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                          | pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                 |
| Lint                                                   | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                   | exit 0, 571 files checked (only 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                                                  |
| Private terms and public-repo hygiene                  | `pnpm check:private --range origin/main..HEAD`, `git log --format=fuller 735a84b..HEAD`, em-dash and home-path grep on added `apps/` lines                                                                                                                      | exit 0; GitHub noreply author/committer, zero em-dashes, zero home paths, clean working tree                                                                                                                                                |
| Server/script suites and live device run               | Not run                                                                                                                                                                                                                                                         | Outside the re-check surface (only `apps/app/src/api/images.ts` and `apps/app/test/router/own-photo.test.tsx` changed in `9acac06`; server and root script suites already passed at `8a5cc7f`); no Simulator or device run in this re-check |

**Overall:** Commit `9acac06` cleanly closes Finding 1 (MEDIUM) from `docs/reviews/phon-230/pre-pr-review-1.md` with no regressions on the fix's changed lines or its callers. Both the preserved 4-case session-boundary repro and the 4 cross-session regression tests in `own-photo.test.tsx` fail on `9acac06^` and pass on HEAD, and the full `@phon/app` suite, lint, typecheck, and `check:private` are green. Two non-blocking LOW items from round 1 remain deferred (the double-failure fallback test from Finding 2 and the single pre-existing comment update in Finding 3); the branch is ready to open a PR.

## Approach decisions

- Carried forward from `pre-pr-review-1.md` and confirmed in `9acac06`: `apps/app/src/api/images.ts` subscribes to `subscribeSession` from `apps/app/src/api/session.ts`, deletes uploads whose `session !== bearerToken()` on session change (preserving active uploads on same-token `saveSession` re-emissions), aborts in-flight `copySent` waits immediately on session change with cleanup in `finally`, and throws before `File.downloadFileAsync` if `bearerToken() !== session`.

## Prior-review closure

Review `docs/reviews/phon-230/pre-pr-review-1.md` had 3 confirmed findings (1 MEDIUM, 2 LOW):

- **Fully fixed (1):** Finding 1 (MEDIUM, session-boundary isolation in `apps/app/src/api/images.ts`) fixed in `9acac06` and verified closed by both code inspection and red-to-green execution against `9acac06^` and HEAD.
- **Partially fixed (1):** Finding 2 (LOW, `apps/app/test/router/own-photo.test.tsx`) half fixed in `9acac06` (the `waiting = true` session-end test now asserts `expect(mockDownloads).toEqual([])` and fails red on `9acac06^`); the fallback-failure test (`test-every-fallback-path`, where both copy and fallback download fail) remains open as deferred.
- **Untouched (1):** Finding 3 (LOW, Comment hygiene at `apps/app/app/channels/[channelId].tsx:104`) deferred as recorded in the remediation table.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/app/src/api/images.ts:41-43` (`if (bearerToken() !== session)` guard before `File.downloadFileAsync` when called signed out): checked against `native-image-clients.test.tsx:50`, where `bearerToken()` and `session` are both `null`, so `null !== null` is `false` and signed-out downloads and 426 detection continue unchanged.
- `apps/app/src/api/images.ts:76-81` (`subscribeSession` deleting from `uploads` during `for...of` iteration and on same-token `saveSession` re-emissions): safe under ECMA-262 `Set` iteration semantics, and `upload.session !== current` preserves active uploads on same-token `saveSession`, pinned by `own-photo.test.tsx:307-318` and `auth-routing.test.tsx`.
- `apps/app/src/api/images.ts:119-141` (`copySent` `subscribeSession` listener lifecycle on timeout, match, error, or mid-copy session end): `unsubscribe` runs in `finally` on all exits, `withinLimit` clears its timer in `finally`, a copy failure after session end hits `fetchOnce`'s `bearerToken() !== session` throw before `File.downloadFileAsync`, and a copy completing after session end hits `keptFile`'s existing `bearerToken() !== session` delete-and-throw check.
- `apps/app/src/api/images.ts:6` (adding `subscribeSession` import from `./session` vs `test/router/reset.ts` lazy-import invariant): `images.ts` already imported `bearerToken` from `./session`, so module load order is unchanged and `jest.isolateModules` in `native-image-clients.test.tsx` isolates both modules cleanly.
- `apps/app/src/api/images.ts:27-35` (`downloading` map entry while a cancelled `copySent` settles): `copySent`'s `subscribeSession` callback resolves synchronously on session change so `fetchOnce` rejects and removes `image.id` from `downloading` on microtask flush without waiting 2 s; this strictly narrows the pre-existing window from `9acac06^` and `a3aa2a2`, so it is not a regression.

## Minor / nits

None.

## Test quality

Fix commit `9acac06` strengthened 1 existing test (`own-photo.test.tsx:254-268`, adding `changePerson()` and `expect(mockDownloads).toEqual([])`) and added 4 tests (`own-photo.test.tsx:270-318`). Against `9acac06^`, 4 of those 5 tests fail red (`waiting = true` session-end download, upload failure after session end, next-session load not copying old upload, and next-session load not stalling on hanging old upload); the 5th test (`is still its own when the same session is saved again before the answer`) is a non-tautological guard on the new `subscribeSession` listener. All 13 tests in `own-photo.test.tsx` pass on HEAD with zero open handles. The deferred fallback-failure test from Finding 2 (LOW) remains open.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/app test`, and the preserved Finding 1 repro are all green on `055d59b`. Run `pnpm gate` before pushing if not already run after `9acac06`.
- **Commit hygiene:** Working tree on `055d59b` was clean before this re-check; only `docs/reviews/phon-230/pre-pr-review-2.md` was added. Author and committer use a GitHub noreply address.
- **Likely reviewer asks:** Confirming whether to keep the two deferred LOW items (Finding 2's double-failure fallback test and Finding 3's comment hygiene line) as follow-ups or fold them in before merge.

## Verdict

**Ready to open a PR** (with the two deferred LOW items from `pre-pr-review-1.md` tracked as optional follow-ups). No blocking findings remain, Finding 1 (MEDIUM) is verified closed, and no regressions were introduced by `9acac06`.
