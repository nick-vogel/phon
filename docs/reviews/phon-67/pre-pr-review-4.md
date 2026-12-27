# Pre-PR review: phon#67 read the birthdate and photo of an admin or chat admin on no team (adversarial, re-check)

**Branch:** `phon-67-role-holders-birthdate` vs `origin/main` (merge-base `9037345ef5f21f7d822f6937be0d516ca5a32e07`, `Merge pull request #141 from nick-vogel/phon-139-alerts-at-night`)
**Reviewed at:** HEAD `326140a15997157d125bd3196a7e9e29eece9520` (`phon#67 pre-PR review 3 closure table`), clean working tree, 16 files total on branch (+1094 / -93); re-check scope: 1 fix commit (`29ec561e185bcf451c50d30255d41434948f48b5`), 3 files, +72 / -7
**Re-checked doc:** `docs/reviews/phon-67/pre-pr-review-3.md` (added at `313af1a7ca697e4c14672009f3b4b974caf33d6e`, `phon#67 pre-PR review 3`)
**Scope:**

- `29ec561e185bcf451c50d30255d41434948f48b5` (`phon#67 pre-PR review 3 finding 1: no old birthdate or photo for an admin who comes back`), 3 files (`README.md`, `apps/server/src/church-directory.ts`, `apps/server/test/connect.test.ts`), +72 / -7

**Reviewed against:** `docs/reviews/phon-67/pre-pr-review-3.md` (Finding 1, remediation brief, preserved repro, and closure table), `29ec561^` (`313af1a7ca697e4c14672009f3b4b974caf33d6e`) for regression parity, `AGENTS.md`, `.claude/rules/public-repository.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial re-check

## What was verified and how

| Check                                                              | Method                                                                                                                                                                                                              | Result                                                                                                                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and closure-table match                                      | `git log --reverse --format='%H %s' 313af1a..HEAD --grep "pre-PR review 3 finding"`, `git show --stat 29ec561`, and `git show 326140a`                                                                              | Exact match: single fix commit `29ec561` matches the `## Remediation (2026-12-27)` closure table; `326140a` updates only `docs/reviews/phon-67/pre-pr-review-3.md`                                                  |
| Full server test suite on HEAD                                     | `pnpm --filter @phon/server test`                                                                                                                                                                                   | Passed: 46 Vitest files (925 tests) and 16 `node --test` tests (6 suites) pass                                                                                                                                      |
| Typecheck, lint, private terms, and commit hygiene                 | `pnpm typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, author/committer inspection on `29ec561` and `326140a`, and em-dash grep                                       | Passed: all 3 packages typecheck cleanly, Biome checked 391 files with 0 issues, 0 private-term violations, GitHub noreply author/committer, 0 em-dashes in added lines                                             |
| Q1: Preserved repro (`adv1-stale-profile-on-admin-return.test.ts`) | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-67/repro/vitest.config.ts --root . ../../docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts` on HEAD and `29ec561^` | **Held**: fails 2/2 on `29ec561^` (`ageGroup: 'adult'`, `canCreate: ['open', 'private']`, `staffStatus: 200`, stale avatar on inactive path); passes 2/2 on HEAD (`326140a`)                                        |
| Q1: Added regression tests (`apps/server/test/connect.test.ts`)    | `apps/server/test/connect.test.ts` run against `git show 29ec561^:apps/server/src/church-directory.ts` via Vite `load` hook in `mktemp -d`, and on HEAD                                                             | **Held**: on `29ec561^`, exactly the 2 new cases (`:848-908`) fail and all 34 prior tests pass (34/36); on HEAD (`326140a`), all 36/36 pass                                                                         |
| Q1: Additional stated trigger (under-13 drop -> 15yo return)       | Executed Vitest probe in `mktemp -d` on both `29ec561^` and HEAD: off-roster adult admin dropped by sync for `birthdateFor(11)`, corrected to `birthdateFor(15)`, then reconnecting via `POST /auth/connect`        | **Held**: fails on `29ec561^` (`canCreate: ['open', 'private']`); passes on HEAD (`326140a`) with `avatar: null`, `canCreate: []`, `404` on private channel history, and `ageGroup: 'minor'`                        |
| Q2: Direct-caller regression parity (`clearReturning` callers)     | Executed 3-case Vitest parity probe in `mktemp -d` on both `29ec561^` and HEAD covering active team member connect, `already-admin` reconnect, and returning team member via `applyRoster`                          | **Held**: 3/3 pass identically on both `29ec561^` and HEAD; active and `already-admin` callers keep birthdate and photo, and returning roster members receive fresh synced birthdate/photo with old sessions closed |

**Overall:** Finding 1 (MEDIUM) from `docs/reviews/phon-67/pre-pr-review-3.md` is closed by `29ec561`, and no regressions were introduced. Both preserved repro cases, both new regression tests in `connect.test.ts`, and the third stated trigger (under-13 sync drop followed by a 15-year-old reconnect) fail on `29ec561^` and pass on HEAD. Parent-vs-HEAD parity holds across both callers of `clearReturning` (`connectChurch` and `applyRoster`), and all 925 Vitest tests, 16 `node --test` tests, `pnpm typecheck`, `pnpm lint`, and `pnpm check:private` pass cleanly.

## Prior-review closure

Checking `docs/reviews/phon-67/pre-pr-review-3.md` (1 confirmed finding: 1 MEDIUM):

- **Finding 1 (MEDIUM): Closed** (`29ec561e185bcf451c50d30255d41434948f48b5`, `phon#67 pre-PR review 3 finding 1: no old birthdate or photo for an admin who comes back`): `clearReturning` (renamed from `endSessionsOfReturning` at `apps/server/src/church-directory.ts:1934-1962`) checks `left_at IS NOT NULL` and calls `this.storeSyncedProfile(churchId, { personId, birthdate: null, avatar: null })` alongside deleting prior `sessions` and `devices` and preserving pending session evictions. `connectChurch` (`apps/server/src/church-directory.ts:1762-1790`) still checks the age rule (`:1766-1769`) and `already-admin` (`:1770-1774`) before calling `clearReturning` (`:1775`) and clearing `left_at` (`:1776-1782`). `applyRoster` (`apps/server/src/church-directory.ts:2101-2120`) calls `clearReturning` for `roster.people` and immediately writes each person's fresh synced birthdate and photo via `storeSyncedProfile` inside the same `transactionSync`. `README.md:198` documents the returning-admin rule accurately. Verified red-to-green across `docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts` (2/2), `apps/server/test/connect.test.ts:848-908` (2/2), and an additional `under-13` drop -> 15-year-old reconnect probe.

Summary: 1 of 1 confirmed findings fully closed; 0 partially closed; 0 untouched; 0 regressions.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Finding 1 preserved repro (`docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts`) failed 2/2 on `29ec561^` and passed 2/2 on HEAD (`326140a`), confirming returning off-roster admins after `child: true` drop or `inactive` departure get `canCreate: []`, `avatar: null`, `404` on private channel history, and `ageGroup: 'minor'`.
- held: Finding 1 regression tests (`apps/server/test/connect.test.ts:848-908`) failed 2/2 on `29ec561^` while all 34 prior tests in `connect.test.ts` passed (34/36), and all 36/36 passed on HEAD (`326140a`).
- held: Finding 1 under-13 sync-drop trigger (off-roster adult admin dropped for `birthdateFor(11)`, corrected to `birthdateFor(15)`, then reconnecting via `POST /auth/connect`) failed on `29ec561^` and passed on HEAD (`326140a`).
- held: Regression parity across direct callers of `clearReturning` (`apps/server/src/church-directory.ts:1775,2101`) passed 3/3 identically on `29ec561^` and HEAD (`326140a`), preserving birthdate and photo for active team members connecting as admin and for `already-admin` reconnects, and applying fresh synced birthdate/photo with old session invalidation for returning roster members via `applyRoster`, backed by the full 925-test Vitest suite and 16 `node --test` tests on HEAD.

## Verdict

**No proven break**: 0 breaks (0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW). Finding 1 (MEDIUM) from `docs/reviews/phon-67/pre-pr-review-3.md` is closed with executed proof, and `29ec561` introduced no regressions. Ready to merge.
