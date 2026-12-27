# Pre-PR review: phon#67 Read the birthdate of an admin or chat admin on no team (re-check)

**Branch:** `phon-67-role-holders-birthdate` vs `origin/main` (merge-base `9037345`, `Merge pull request #141 from nick-vogel/phon-139-alerts-at-night`)
**Reviewed at:** HEAD `7c12043` (`phon#67 pre-PR review 1 closure table`) + 0 files with uncommitted changes, 13 files total on branch (+653 / −87); re-check scope: 1 fix commit (`b4a1f62`), 6 files, +77 / −23
**Re-checked doc:** `docs/reviews/phon-67/pre-pr-review-1.md` (added at `5418a30`, `phon#67 pre-PR review 1`)
**Scope:**

- `b4a1f62` (`phon#67 pre-PR review 1 finding 1: take out a role holder People marks as a child`), 6 files (`README.md`, `apps/server/src/church-directory.ts`, `apps/server/src/roster-sync.ts`, `apps/server/test/roster-sync.test.ts`, `apps/server/test/small-group-sync.test.ts`, `apps/server/test/support/planning-center.ts`), +77 / −23

**Reviewed against:** `docs/reviews/phon-67/pre-pr-review-1.md` (Finding 1, approach decisions, remediation brief, and closure table), `b4a1f62^` (`5418a30`) for regression parity, `AGENTS.md`, `.claude/rules/public-repository.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass (re-check)

## What was verified and how

| Check                                          | Method                                                                                                                                                                                                                                                         | Result                                                                                                                                                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope and closure-table match                  | `git log --reverse --format='%H %s' 5418a30..HEAD --grep "pre-PR review 1 finding"`, `git show --stat b4a1f62`, and `git show --stat 7c12043`                                                                                                                  | Exact match: single fix commit `b4a1f62` matches the `## Remediation (2026-12-27)` closure table; `7c12043` touches only `docs/reviews/phon-67/pre-pr-review-1.md` (+8)                                |
| Private terms and commit hygiene               | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, commit author/committer inspection on `5418a30..HEAD`, and em-dash grep on `b4a1f62`                                                                                                     | Exit 0 on both private-term checks; GitHub noreply author/committer on `b4a1f62` and `7c12043`; zero em-dashes in added lines of `b4a1f62`                                                             |
| Lint (fix commit files vs whole repo)          | `pnpm exec biome check` on the 6 files changed by `b4a1f62`, plus full-repo `pnpm lint` (`biome check .`)                                                                                                                                                      | All 6 files in `b4a1f62` pass (0 errors); full-repo `pnpm lint` exits 1 with 1 markdown table formatting error in `docs/reviews/phon-67/pre-pr-review-1.md:175-176` (added by `7c12043`, Finding 1)    |
| Typecheck                                      | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                         | Pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                  |
| Full server test suite on HEAD                 | `pnpm --filter @phon/server test`                                                                                                                                                                                                                              | Pass: 46 Vitest files (923 tests) and 16 `node --test` tests (6 suites) pass                                                                                                                           |
| App test suite (`@phon/app`)                   | not run                                                                                                                                                                                                                                                        | `b4a1f62` touches only `apps/server/` and `README.md`; `@phon/app` typecheck ran via `pnpm typecheck`                                                                                                  |
| Q1: Finding 1 preserved repro (parent vs HEAD) | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-67/repro/vitest.config.ts --root . f1-child-flag-role-holder.test.ts` on HEAD, and against `git show b4a1f62^:apps/server/src/roster-sync.ts` via Vite `load` hook in `mktemp -d` | Held: 2/2 fail on `b4a1f62^` (`status: 200` with `canCreate: ['open', 'private']` + avatar; and `200` on sign-in), 2/2 pass on HEAD (`7c12043`)                                                        |
| Q1: Added regression tests (parent vs HEAD)    | `apps/server/test/roster-sync.test.ts` and `apps/server/test/small-group-sync.test.ts` run against `b4a1f62^:apps/server/src/roster-sync.ts` in `mktemp -d` and on HEAD                                                                                        | Held: exactly the 3 new child-flag test cases fail and all 72 prior tests pass on `b4a1f62^` (72/75); all 75/75 pass on HEAD (`7c12043`)                                                               |
| Q1: Full brief surface and drop-path trace     | Inspected `apps/server/src/roster-sync.ts:163-216,385-395,451-525`, `apps/server/src/church-directory.ts:2118-2260,3565-3566`, `README.md:194-198,218`, and `git grep` for all `readProfile`/`readProfiles` callers                                            | Held: `unlistedRoleHolders` and `toSyncedRoster` both drop `child === true`; `applyRoster` deletes `avatars`, sets `left_at` + `role = 'member'`, clears `birthdate_requests`, and queues evictions    |
| Q2: Regression parity on `b4a1f62^` vs HEAD    | Miniflare Vitest parity probe in `mktemp -d` run on both `b4a1f62^:apps/server/src/roster-sync.ts` and HEAD covering omitted `child`, `child: false`, `child: null`, and `child: 'true'`                                                                       | Held: 4/4 pass identically on both `b4a1f62^` and HEAD (all keep adult off-roster admin access and photo), and all 72 prior tests in `roster-sync.test.ts` and `small-group-sync.test.ts` pass on both |

**Overall:** Finding 1 (MEDIUM) from `docs/reviews/phon-67/pre-pr-review-1.md` is closed by `b4a1f62`, and no code regressions were introduced. Both preserved repro cases and all 3 new regression tests fail on `b4a1f62^` and pass on HEAD, parent-vs-HEAD parity holds across non-child attribute shapes, and all 923 Vitest tests, 16 `node --test` tests, `pnpm typecheck`, and `pnpm check:private` pass. One outside-re-check formatting error remains in `docs/reviews/phon-67/pre-pr-review-1.md:175-176` (added by `7c12043`), which causes full-repo `pnpm lint` to exit 1 until formatted with Biome.

## Prior-review closure

Checking `docs/reviews/phon-67/pre-pr-review-1.md` (1 confirmed finding: 1 MEDIUM):

- **Finding 1 (MEDIUM) — Closed** (`b4a1f62`, `phon#67 pre-PR review 1 finding 1: take out a role holder People marks as a child`): `PeopleProfile` in `apps/server/src/roster-sync.ts:457-461` now carries `child: boolean`, populated strictly via `person.attributes?.child === true` in `profileOf` (`:518-524`) with `{ birthdate: null, avatar: null, child: false }` as the missing-record default in `readProfiles` (`:478-481`). `unlistedRoleHolders` (`:211-213`) drops any active role holder with `child || ageGroup(birthdate, today) === 'under-13'`, and `toSyncedRoster` (`:389-393`) symmetrically drops any Group-only person whose People profile has `child === true`, excluding them from `people` and small-group `memberships` and adding them to `dropped`. Tracing `applyRoster` (`apps/server/src/church-directory.ts:2118-2259`) confirms dropped people lose their stored `avatars` row, get `left_at` set and `role = 'member'`, have pending `birthdate_requests` cleared, and get pending evictions recorded for live sockets. Both `docs/reviews/phon-67/repro/f1-child-flag-role-holder.test.ts` (2/2) and the 3 new regression cases in `apps/server/test/roster-sync.test.ts:1006-1039` and `apps/server/test/small-group-sync.test.ts:908-925` fail on `b4a1f62^` and pass on HEAD. JSDoc comments in `roster-sync.ts` and `church-directory.ts` plus `README.md:194-198,218` match the implementation.

Summary: 1 of 1 confirmed findings fully closed; 0 partially closed; 0 untouched; 0 code regressions.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-67/pre-pr-review-1.md`:

- Enforce People `attributes.child === true` on `PeopleProfile` in `apps/server/src/roster-sync.ts`, mirroring `readOrganizationAdministrator` (`apps/server/src/planning-center.ts:193`), `keptOutByAge` (`apps/server/src/sign-in.ts:231`), and `readGroups` (`apps/server/src/small-groups.ts:70`).

## Confirmed Issues

### 1. Closure table formatting in `docs/reviews/phon-67/pre-pr-review-1.md` fails `pnpm lint` — LOW [outside re-check]

- **Location:** `docs/reviews/phon-67/pre-pr-review-1.md:175-176`
- **Attribution:** introduced outside the fix commit (`b4a1f62` passes `biome check` cleanly). `git show 7c12043` (`phon#67 pre-PR review 1 closure table`) appended the unpadded Markdown table lines `173-179`.
- **Real-world trigger:** Running `pnpm lint` (`biome check .`) locally or in CI fails with exit code 1 until `docs/reviews/phon-67/pre-pr-review-1.md` is formatted. Rated `LOW [outside re-check]` per `~/.claude/docs/review/recheck.md` (not a Finding 1 gap and not a regression in `b4a1f62`).

**Evidence** — `docs/reviews/phon-67/pre-pr-review-1.md:173-177`:

```text
## Remediation (2026-12-27)

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `b4a1f62` take out a role holder People marks as a child | red to green: `roster-sync.test.ts`, `small-group-sync.test.ts` and the repro | 0 new, 7 existing doc comments updated | proved by execution |
```

**Failure mode** — `pnpm lint` (`biome check .`) reports 1 formatting error in `docs/reviews/phon-67/pre-pr-review-1.md` (column padding on lines 175-176) and exits 1.

**Recommended fix** — Format the review doc with `pnpm exec biome check --write docs/reviews/phon-67/pre-pr-review-1.md` before pushing or opening the PR.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Held: Finding 1 closure on `docs/reviews/phon-67/repro/f1-child-flag-role-holder.test.ts` (off-roster admin with `child: true` and adult birthdate + photo; team-removed chat admin with `child: true` and `birthdate: null`); failed 2/2 on `b4a1f62^` and passes 2/2 on HEAD (`7c12043`).
- Held: Finding 1 closure on the 3 regression test cases added by `b4a1f62` (`apps/server/test/roster-sync.test.ts:1006-1039` and `apps/server/test/small-group-sync.test.ts:908-925`); all 3 fail on `b4a1f62^` while all 72 prior tests in those two files pass on `b4a1f62^`, and all 75/75 pass on HEAD (`7c12043`).
- Held: Regression parity between `b4a1f62^` and HEAD (`apps/server/src/roster-sync.ts`); `profileOf` uses strict `person.attributes?.child === true`, `toSyncedRoster` uses `profiles.get(person.personId)?.child !== true` (preserving Services-team members whose `profiles.get(...)` is `undefined`), the 4-case parity probe (omitted `child`, `child: false`, `child: null`, `child: 'true'`) passes 4/4 identically on both `b4a1f62^` and HEAD, and all 923 Vitest tests and 16 `node --test` tests pass on HEAD.
- Held: `holdProfile` and `profileRecord` in `apps/server/test/support/planning-center.ts:86-90,385-391,451-464`; `child` defaults to `false` when omitted, keeping every existing test fixture intact without altering `unknown`/`inactive`/`missing` response paths.

## Minor / nits

None.

## Test quality

Re-check scope (`b4a1f62`): 3 server regression test cases added (`apps/server/test/roster-sync.test.ts:1008`, `:1025-1039`, and `apps/server/test/small-group-sync.test.ts:908-925`) · red on `b4a1f62^`, green on HEAD: 3/3 · preserved repro (`docs/reviews/phon-67/repro/f1-child-flag-role-holder.test.ts`): red 2/2 on `b4a1f62^`, green 2/2 on HEAD · removal tests: 0 · tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm typecheck`, and `pnpm --filter @phon/server test` (46 Vitest files / 923 tests + 16 `node --test` tests) all pass on `7c12043`. `pnpm lint` currently exits 1 solely on `docs/reviews/phon-67/pre-pr-review-1.md:175-176` (Finding 1 above); run `pnpm exec biome check --write docs/reviews/phon-67/pre-pr-review-1.md` so `pnpm lint` is green before opening the PR.
- **Commit hygiene:** working tree was clean on `7c12043` before writing this review doc; all commits use a GitHub noreply author and committer. Format `docs/reviews/phon-67/pre-pr-review-1.md` (and commit `docs/reviews/phon-67/pre-pr-review-2.md` with subject `phon#67 pre-PR review 2` if keeping it on the branch).
- **Likely reviewer asks:** none beyond confirming the `child: true` policy on People profiles, which now matches `readOrganizationAdministrator`, `keptOutByAge`, and `readGroups`, and is documented in `README.md`.

## Verdict

**Ready to open a PR** (after formatting `docs/reviews/phon-67/pre-pr-review-1.md` with `pnpm exec biome check --write docs/reviews/phon-67/pre-pr-review-1.md` so `pnpm lint` passes). Finding 1 (MEDIUM) from `docs/reviews/phon-67/pre-pr-review-1.md` is closed with executed proof, and `b4a1f62` introduced no code regressions.
