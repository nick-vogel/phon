# Pre-PR review: phon#80 Clear the synced photo with a birthdate before 1900

**Branch:** `phon-80-off-roster-photo-clear` vs `origin/main` (merge-base `f30a8f4`, Merge pull request #78 from nick-vogel/phon-77-birthdate-floor)
**Reviewed at:** HEAD `066a76f` (phon#80 Clear the synced photo with a birthdate before 1900 the sync clears) + 0 files with uncommitted changes, 3 files total, +51 / −6
**Reviewed against:** `nick-vogel/phon#80` (acceptance criteria), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                      | Method                                                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                              | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                       | exit 0                                                                                                                                                                                                                                                                                                                           |
| Lint                                       | `pnpm lint` (`biome check .`)                                                                                                                                                                                                        | exit 0, 324 files checked                                                                                                                                                                                                                                                                                                        |
| Typecheck                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                               | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                            |
| Server test suite                          | `pnpm --filter @phon/server test`                                                                                                                                                                                                    | 42 Vitest files (806 tests) and 15 `node --test` tests pass, including all 10 tests in `apps/server/test/avatars.test.ts`                                                                                                                                                                                                        |
| App and script test suites                 | not run                                                                                                                                                                                                                              | branch touches only `apps/server/` and `README.md`; `@phon/app` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                               |
| Commit metadata and public-repo rules      | `git log -1 --format=fuller HEAD`, em-dash grep on added diff lines                                                                                                                                                                  | GitHub noreply author/committer, invented test names, no em-dashes, no secrets or private paths                                                                                                                                                                                                                                  |
| Whole-surface and schema audit             | `git grep` across `apps/` and `packages/` for `avatars`, `birthdates`, `EARLIEST_BIRTHDATE`, `applyRoster`, `staysWithoutRoster`, and all `CREATE TABLE` definitions                                                                 | `applyRoster` is the sole writer to `avatars` and only production deleter of `birthdates`; `member()` and `authorNames()` are the only readers of `avatars`; `applyRoster` deletes `avatars` before `birthdates` inside `transactionSync`, after the `roster.people` loop, scoped by `church_id` in both outer and inner queries |
| Base checkout oracle (`$BASE` = `f30a8f4`) | not executed (running the Miniflare Vitest suite at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers); verified by reading `git show f30a8f4:apps/server/src/church-directory.ts` | `$BASE` deletes only `birthdates` and leaves `avatars` intact, so the new test's `expect((await readMe(churchId, 'oli')).avatar).toBeNull()` fails at `$BASE`                                                                                                                                                                    |
| Tautology and boundary audit (Phase 4.5)   | read `apps/server/test/avatars.test.ts:253-288` and `git grep -n '1900' apps/ packages/`                                                                                                                                             | not a removal test and no tautology shapes; one LOW boundary gap surfaced (finding 1: `pia` uses `birthdateFor(40)` rather than `'1900-01-01'`)                                                                                                                                                                                  |

**Overall:** The implementation matches `phon#80`'s requirements and invariants cleanly: `applyRoster` deletes the `avatars` rows for every person with a stored birthdate before `EARLIEST_BIRTHDATE` (`1900-01-01`) right before deleting those `birthdates` rows in the same transaction, clearing both `/me` and channel history avatars for off-roster admins and chat admins without disturbing anyone whose birthdate is `1900-01-01` or later. All server tests (806 Vitest + 15 node tests), typecheck, lint, and private-term checks pass, and zero CRITICAL, HIGH, or MEDIUM defects were found. One LOW test-coverage gap surfaced: the new regression test checks a later date (`birthdateFor(40)`) rather than the exact `1900-01-01` floor, leaving an off-by-one `<` versus `<=` mutation on the avatar delete unpinned. Ready to open a PR as-is, with finding 1 optional or follow-up.

## Confirmed Issues

### 1. The new avatar regression test does not pin the `1900-01-01` inclusive boundary — LOW

- **Location:** `apps/server/test/avatars.test.ts:260`
- **Attribution:** introduced. `git show f30a8f4:apps/server/test/avatars.test.ts | grep -n 'before 1900'` prints nothing, and `git log --oneline --reverse -S'1899-12-31' f30a8f4..HEAD -- apps/server/test/avatars.test.ts` prints `066a76f phon#80 Clear the synced photo with a birthdate before 1900 the sync clears`.
- **Real-world trigger:** none on current code (`apps/server/src/church-directory.ts:1912` already uses strict `birthdate < ?` against `EARLIEST_BIRTHDATE = '1900-01-01'`). Only a future off-by-one regression changing `<` to `<=` on the avatar cleanup query would pass the suite undetected; LOW, capped for no user path on HEAD.

**Evidence**

```ts
const pia = { id: 'pia', name: 'Pia Lund', birthdate: birthdateFor(40), photoUrl: photo('pia') }
```

**Failure mode** — `phon#80`'s third acceptance criterion states: "The stored photo of anyone whose birthdate is 1900-01-01 or later is untouched." `git grep -n '1900' apps/server/test/` shows that `age-rules.test.ts:218` and `small-group-sync.test.ts:964` both pin `'1900-01-01'` for birthdates, while no test in `apps/server/test/` checks an avatar for a `'1900-01-01'` birthdate. Because `pia` uses `birthdateFor(40)` (~40 years ago), changing `birthdate < ?` to `birthdate <= ?` at `apps/server/src/church-directory.ts:1912` would delete a `'1900-01-01'` person's stored photo (even for someone on the roster, since the sweep runs after the `roster.people` loop) while all 806 server tests still pass.

**Recommended fix** — Use `'1900-01-01'` as `pia`'s birthdate in `apps/server/test/avatars.test.ts` so the test pins the exact floor boundary directly, matching `age-rules.test.ts` and `small-group-sync.test.ts`.

```diff
-  it('is cleared with a birthdate before 1900 a sync clears for an admin on no team, and stays for one with a later date', async () => {
+  it('is cleared with a birthdate before 1900 a sync clears for an admin on no team, and stays from 1900-01-01 on', async () => {
     const oli = {
       id: 'oli',
       name: 'Oli Nakamura',
       birthdate: birthdateFor(30),
       photoUrl: photo('oli'),
     }
-    const pia = { id: 'pia', name: 'Pia Lund', birthdate: birthdateFor(40), photoUrl: photo('pia') }
+    const pia = { id: 'pia', name: 'Pia Lund', birthdate: '1900-01-01', photoUrl: photo('pia') }
```

**Remediation brief**

- **Design intent:** `EARLIEST_BIRTHDATE` (`'1900-01-01'` in `apps/server/src/age.ts:19`) is an inclusive floor: dates strictly before it (`'1899-12-31'` and earlier) are cleared along with their stored photo in `applyRoster`, while `'1900-01-01'` and every later adult date stay untouched. Pinning both sides of the boundary (`'1899-12-31'` on `oli` and `'1900-01-01'` on `pia`) prevents a `<` versus `<=` off-by-one on the avatar delete from slipping past the suite.
- **Full surface:** `apps/server/test/avatars.test.ts:253` and `apps/server/test/avatars.test.ts:260`. No production code changes.
- **Must preserve:**
  - `oli`'s pre-1900 clearing and post-approval `null` avatar check (`apps/server/test/avatars.test.ts:282-286`) stay intact.
  - Intentionally swaps `pia`'s mid-range adult date (`birthdateFor(40)`) for the inclusive floor `'1900-01-01'`; `'1900-01-01'` is an adult date under `ageGroup` and still catches any overly broad delete of off-roster avatars while adding boundary coverage.
  - All 10 tests in `apps/server/test/avatars.test.ts` and the full `pnpm --filter @phon/server test` suite stay green.
- **Do not touch:** `apps/server/src/church-directory.ts:1910-1921` (SQL is already correct), `README.md:197`, and the other tests in `apps/server/test/avatars.test.ts`.
- **Proof:** `pnpm --filter @phon/server exec vitest run test/avatars.test.ts` passes after the edit, and temporarily mutating `birthdate < ?` to `birthdate <= ?` at `apps/server/src/church-directory.ts:1912` turns this test red on `pia`'s avatar assertion.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/src/church-directory.ts:1910-1921` orphaned `avatars` row if a church already ran a sync on `phon#77` (`f30a8f4`) before `phon#80` deployed — dismissed because `gh release list --repo nick-vogel/phon --limit 5` shows the latest production release is `server-2026-12-07.3` (15 days before `f30a8f4`), so `phon#77` has never shipped to production; once `phon#77` and `phon#80` deploy together, no production path writes an `avatars` row without a `birthdates` row or deletes `birthdates` without deleting `avatars`. (Precondition: do not release `f30a8f4` ahead of `phon#80`.)
- `apps/server/src/church-directory.ts:1910-1921` SQL statement ordering, transaction atomicity, tenant isolation, NULL semantics, and SQLite parameter limits — dismissed: both `DELETE`s execute inside `transactionSync` after `createTables()` and after the `roster.people` loop (so a person returning to the roster with a corrected birthdate keeps their new photo), `avatars` is deleted before `birthdates`, both outer and inner queries filter `church_id = ?`, `birthdates.birthdate` is `TEXT NOT NULL` in `YYYY-MM-DD`, and the query binds a fixed 3 parameters.
- `apps/server/src/church-directory.ts:1910-1921` `chat-admin` and channel-history (`authorNames`) coverage — dismissed: the `DELETE` does not filter by `role`, so `chat-admin` (`staysWithoutRoster` in `apps/server/src/permissions.ts:64-66`) takes the exact same path as `admin`, and both `member()` (line 178) and `authorNames()` (line 1176) read from `avatars` via `avatarsOf()`.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.
- `README.md:197`, `apps/server/src/church-directory.ts:1847-1850`, `apps/server/src/church-directory.ts:1907-1909`, and `apps/server/test/avatars.test.ts:275` — dismissed: all updated prose and comments are accurate, load-bearing (explaining the off-roster scope, delete ordering, and test setup), and free of em-dashes; the SQL mirrors the existing subquery delete pattern at `church-directory.ts:2010` and `2022`.

## Minor / nits

None beyond finding 1.

## Test quality

Tests added: 1 (`apps/server/test/avatars.test.ts:253-288`) · green against `$BASE` (assert nothing new): not executed (running the Miniflare Vitest suite at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers; reading `git show f30a8f4:apps/server/src/church-directory.ts` confirms the assertion on `oli`'s avatar fails at `$BASE`) · removal tests: 0 · tautology shapes found: 0 · boundary strengthening recommended: change `pia`'s birthdate from `birthdateFor(40)` to `'1900-01-01'` to pin the inclusive floor (finding 1).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/server test` all pass cleanly.
- **Commit hygiene:** working tree is clean on `066a76f` (`phon#80 Clear the synced photo with a birthdate before 1900 the sync clears`); author/committer uses a GitHub noreply address. Commit this review doc if keeping it on the branch (`phon#80 pre-PR review 1`).
- **Likely reviewer asks:** confirm `phon#80` ships in the same server release as `phon#77` (not after a release carrying only `f30a8f4`), and optionally tighten `pia`'s birthdate in `avatars.test.ts` to `'1900-01-01'`.

## Verdict

**Ready to open a PR as-is.** Zero CRITICAL, HIGH, or MEDIUM findings; only one LOW test-boundary gap (finding 1), which does not block the merge and can be tightened in-branch or skipped.
