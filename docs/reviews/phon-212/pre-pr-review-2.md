# Pre-PR review: phon#212 Load the photos on screen first when a channel opens (re-check)

**Branch:** `phon-212-photos-in-view-first` vs `origin/main` (merge-base `150c6ff`, Merge pull request #211 from nick-vogel/phon-208-reports-together)
**Reviewed at:** HEAD `bc04df8` (phon#212 pre-PR review 1: record the fix of finding 1) + 0 files with uncommitted changes, 0 untracked (branch total vs merge-base: 8 files, +664 / -26; re-check scope: 1 fix commit `6fac3e0`, 1 file, +26 / -1)
**Delta under review:** `--recheck docs/reviews/phon-212/pre-pr-review-1.md` (fix commits after `1a6c479`, `phon#212 pre-PR review 1`: `6fac3e0`, `phon#212 pre-PR review 1 finding 1: test the photo already on the phone and its fallback`)
**Reviewed against:** `docs/reviews/phon-212/pre-pr-review-1.md` (Finding 1 and remediation closure table), `AGENTS.md`, `.claude/rules/public-repository.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass, `--recheck`

## What was verified and how

| Check                                                              | Method                                                                                                                                                                                            | Result                                                                                                                                                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Re-check surface and closure table match                           | `git log --reverse --format='%H %s' 1a6c479..HEAD --grep "pre-PR review 1 finding"` compared with `docs/reviews/phon-212/pre-pr-review-1.md` Remediation table; checked `git show dad8f86 --stat` | Exact match: single fix commit `6fac3e0` (`apps/app/test/router/forget-images.test.tsx`, +26 / -1); merge commit `dad8f86` (`phon#212 Merge main`) touched only `apps/server/*` and `docs/reviews/phon-205/207/208/*` |
| Parent vs HEAD regression check (`forget-images.test.tsx`)         | Ran `npx jest test/router/forget-images.test.tsx --verbose` in scratch trees at `6fac3e0^` (`dad8f86`) and at HEAD (`bc04df8`) via `node scripts/scratch-tree.mjs`                                | Parent `dad8f86`: 4/4 passed; HEAD `bc04df8`: 6/6 passed (all 4 original tests preserved plus both new tests)                                                                                                         |
| Finding 1 red-check mutation A (`keptImage` returns `null`)        | Replaced `keptImage` body in `apps/app/src/api/images.ts` with `return null` in a scratch tree at HEAD and ran `npx jest test/router/forget-images.test.tsx --verbose`                            | Failed red (1 failed, 5 passed): `a downloaded photo is found at once by keptImage, and gone once the session ends` failed (`Expected: "cache/images/image-1.jpg", Received: null`)                                   |
| Finding 1 red-check mutation B (`keptImage` without `try / catch`) | Removed `try / catch` from `keptImage` in `apps/app/src/api/images.ts` in a scratch tree at HEAD and ran `npx jest test/router/forget-images.test.tsx --verbose`                                  | Failed red (1 failed, 5 passed): `when checking the cache throws, keptImage falls back to localImage and its failure still surfaces` failed with uncaught `Error: cache unreadable`                                   |
| Full app unit and router suites on HEAD                            | `pnpm --filter @phon/app test`                                                                                                                                                                    | Pass: 391/391 `node --test` unit tests (79 suites) and 249/249 Jest router tests (29 suites)                                                                                                                          |
| Typecheck                                                          | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                            | Pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                 |
| Lint                                                               | `pnpm lint` (`biome check .`)                                                                                                                                                                     | Exit 0, 565 files checked (1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                                 |
| Private terms and commit hygiene                                   | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and `git log --format='%h \| %an <%ae> \| %cn <%ce> \| %s' 1a6c479..HEAD --first-parent`                                    | Exit 0 on both private checks; GitHub noreply author and committer on `dad8f86`, `6fac3e0`, and `bc04df8`; clean working tree before doc write                                                                        |
| Server and root script suites                                      | Not run locally; fix commit `6fac3e0` touches only `apps/app/test/router/forget-images.test.tsx`                                                                                                  | Not run locally                                                                                                                                                                                                       |

**Overall:** Commit `6fac3e0` cleanly closes Finding 1 (MEDIUM) from `docs/reviews/phon-212/pre-pr-review-1.md` without touching production code or regressing any existing test. Both new tests in `apps/app/test/router/forget-images.test.tsx` were proved red by mutation in scratch trees (returning `null` from `keptImage` and removing its `try / catch` each fail only their matching new test), and all 391 unit tests, 249 Jest router tests, typecheck, lint, and private-term checks pass on HEAD. Finding 2 (LOW, comment hygiene) remains deferred as recorded in the round 1 closure table. No confirmed issues remain; the branch is ready to merge.

## Prior-review closure

Reviewing `docs/reviews/phon-212/pre-pr-review-1.md` (2 findings total: 1 MEDIUM, 1 LOW):

- **Fully fixed (1 of 2):** Finding 1 (MEDIUM: `keptImage` and its `catch` fallback had no test coverage, `test-every-fallback-path`) was closed by `6fac3e0` (`phon#212 pre-PR review 1 finding 1: test the photo already on the phone and its fallback`). Both the cached-photo path (before download, after `localImage`, and after `clearSession`) and the `file.exists` throw fallback path (where `keptImage` returns `null` and `localImage` rejects with the same error) are verified and proved red by mutation.
- **Partially fixed (0 of 2):** None.
- **Untouched / deferred (1 of 2):** Finding 2 (LOW: comment hygiene at `apps/app/app/channels/[channelId].tsx:1043-1044`) was intentionally skipped as below MEDIUM in the round 1 remediation pass and remains deferred.

## Approach decisions

- **Test `keptImage` happy path and `catch`-fallback failure in `apps/app/test/router/forget-images.test.tsx`** (carried forward from `pre-pr-review-1.md`, confirmed in `6fac3e0`): shares the existing `expo-file-system` in-memory fake (`mockFiles`) and verifies `keptImage` against the same cache paths `localImage` writes without adding a new Jest file.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Finding 1 (`keptImage` cached-file and `catch`-fallback coverage in `apps/app/test/router/forget-images.test.tsx`) - verified closed in `6fac3e0`: matches the round 1 brief, leaves `apps/app/src/api/images.ts` untouched, resets `mockExistsError` to `null` in `afterEach`, preserves `localImage` `downloading` map cleanup on rejection (verified by the subsequent `PHOTO` test in the same file passing), and fails red under both targeted mutations.
- Regression check on `6fac3e0` vs `6fac3e0^` (`dad8f86`) - cleared: all 4 pre-existing tests in `apps/app/test/router/forget-images.test.tsx` pass identically on parent and HEAD, and the full `@phon/app` suite (391 unit + 249 router tests) passes on HEAD.
- Merge commit `dad8f86` (`phon#212 Merge main`) - checked and cleared: brought in only `apps/server/*` and prior review docs for `phon#205`, `phon#207`, and `phon#208`, with zero edits to `apps/app/*`.

## Minor / nits

None.

## Test quality

Tests added in re-check scope: 2 (in `apps/app/test/router/forget-images.test.tsx` by `6fac3e0`). Green against pre-fix production code mutations: 0 of 2 (mutating `keptImage` to `return null` fails the cached-photo test; removing `keptImage`'s `try / catch` fails the cache-throw fallback test). Tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/app test` (391 unit + 249 Jest router tests) all pass on HEAD `bc04df8`.
- **Commit hygiene:** Working tree had 0 uncommitted changes before writing this review doc; `dad8f86`, `6fac3e0`, and `bc04df8` all use GitHub noreply author and committer addresses. Only `docs/reviews/phon-212/pre-pr-review-2.md` is untracked.
- **Likely reviewer asks:** None beyond confirming Finding 1 is closed (verified here); Finding 2 (LOW comment hygiene) remains optional.

## Verdict

**Ready to merge.** 0 confirmed issues (0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW). Finding 1 (MEDIUM) from `docs/reviews/phon-212/pre-pr-review-1.md` is closed and proved by mutation with no regressions; Finding 2 (LOW) remains deferred below MEDIUM.
