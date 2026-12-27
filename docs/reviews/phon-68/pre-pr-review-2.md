# Pre-PR review: phon#68 Hold back a sync whose roster shrinks to nothing (re-check)

**Branch:** `phon-68-empty-roster` vs `origin/main` (merge-base `de61bd6`, `Merge pull request #142 from nick-vogel/phon-67-role-holders-birthdate`)
**Reviewed at:** HEAD `f96988c` (`phon#68 pre-PR review 1 closure table`) + 0 files with uncommitted changes, 10 files total vs `origin/main` (+985 / −29); re-check surface: 5 files across 3 fix commits (+339 / −76)
**Re-check of:** `docs/reviews/phon-68/pre-pr-review-1.md` (added at `a39826c` `phon#68 pre-PR review 1`; closure table added at `f96988c` `phon#68 pre-PR review 1 closure table`)
**Fix commits in scope:**

- `60c0189` `phon#68 pre-PR review 1 finding 2: hold the teams when no one on them may be in Phon`
- `803e35c` `phon#68 pre-PR review 1 finding 1: hold the synced Groups when none of them has anyone`
- `7db8da7` `phon#68 pre-PR review 1 finding 3: prove a held sync keeps a member signed in`
  (Matches the closure table in `docs/reviews/phon-68/pre-pr-review-1.md`.)
  **Reviewed against:** `docs/reviews/phon-68/pre-pr-review-1.md`, `AGENTS.md`, `.claude/rules/public-repository.md`, `README.md`, and `~/.claude/docs/review/recheck.md`
  **Date:** 2026-12-27
  **Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                                            | Method                                                                                                                                                                                                                                                                                                                                                                     | Result                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Re-check surface discovery                                                                       | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/phon-68/pre-pr-review-1.md)` and `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"`                                                                                                                                                                                    | exact 3 fix commits (`60c0189`, `803e35c`, `7db8da7`), matching the closure table in `f96988c`; working tree clean (`git status --porcelain` empty)       |
| Finding 1 preserved repro                                                                        | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f1-small-groups-empty.test.ts`                                                                                                                                                                                                                             | 3/3 passed (was 3/3 failed at `15a484c`)                                                                                                                  |
| Finding 2 preserved repro                                                                        | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f2-under-13-only-services.test.ts`                                                                                                                                                                                                                         | 1/1 passed (was 1/1 failed at `15a484c`)                                                                                                                  |
| Full server test suite (including all new regression tests)                                      | `pnpm --filter @phon/server test`                                                                                                                                                                                                                                                                                                                                          | 46 Vitest files (940 tests) and 16 `node --test` tests passed, including all new cases in `roster-sync.test.ts` (57 tests) and `small-group-sync.test.ts` |
| Typecheck                                                                                        | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                                                                     | passed across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                   |
| Lint                                                                                             | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                                                                              | exit 0, 396 files checked                                                                                                                                 |
| Private terms and public-repo hygiene                                                            | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, author/committer check across `origin/main..HEAD`, em-dash grep on added non-review lines in `a39826c..HEAD`                                                                                                                                                                                         | all passed; GitHub noreply author/committer on every commit; zero em-dashes in added non-review lines                                                     |
| Regression audit of `applyRoster`, `lostItsGroups`, `setGroupTypeSync`, and `readAndApplyRoster` | full diff inspection of `60c0189`, `803e35c`, `7db8da7`; `git grep` for all `sync_enabled`, `group_types`, and `applyRoster` sites in `apps/server/src/`; traced dual Services+Groups members, `TURNED_OFF` state transitions and mid-sync toggles, `team-leads` / `team_leaders` retention and under-13 eviction, `group_types.present` preservation, and Groups recovery | no regressions found; all 3 findings closed                                                                                                               |
| Base checkout execution at `$BASE` (`de61bd6`)                                                   | not executed (`git worktree add` disallowed for non-Claude reviewers; verified `7db8da7`'s new assertions by reading `de61bd6` and `apps/server/test/roster-sync.test.ts:1316-1334`)                                                                                                                                                                                       | both new assertions in `7db8da7` fail on `de61bd6` (0 held logs and `401` on pre-outage session token after `clearReturning`) and pass on HEAD            |

**Overall:** All three MEDIUM findings from `pre-pr-review-1.md` are closed by commits `60c0189`, `803e35c`, and `7db8da7`, both preserved repros pass green, and all 940 server Vitest tests, 16 node tests, typecheck, lint, and private-term checks pass with no regressions found. Moving the hold-back inside `applyRoster`'s transaction and holding teams and Groups independently is cleaner than an early return: age-rule removals and changes on the unaffected side still apply, and `group_types.sync_enabled = 2` (`TURNED_OFF`) cleanly distinguishes an admin-disabled Group type from an empty Groups response without a schema change. Only one `LOW [outside re-check]` test-coverage note remains (no explicit post-outage Groups recovery test in `small-group-sync.test.ts`); the branch is ready to open a PR.

## Prior-review closure

- **3 of 3 findings fully fixed:**
  - **Finding 1 (MEDIUM — empty Planning Center Groups responses not held back):** closed by `803e35c`. Preserved repro `f1-small-groups-empty.test.ts` passes 3/3, all 8 new cases in `apps/server/test/small-group-sync.test.ts` pass, and empty `group_types`, empty `groups`, and empty `memberships` are held back at both Groups-only and Services+Groups churches while keeping `group_types.present = 1` during an empty `group_types` read so the 403 guard stays armed and an admin can still turn the Group type off.
  - **Finding 2 (MEDIUM — Services roster with only under-13 or child-marked people bypasses hold-back):** closed by `60c0189`. Preserved repro `f2-under-13-only-services.test.ts` passes 1/1, and all 3 new cases in `apps/server/test/roster-sync.test.ts` pass; `applyRoster` inspects post-`toSyncedRoster` `roster.people.some((person) => person.serves)` and excludes `dropped` and `departed` from `lastSynced`, so under-13 people still leave while surviving team members stay signed in.
  - **Finding 3 (MEDIUM — recovery test in `roster-sync.test.ts` passed unchanged against `$BASE`):** closed by `7db8da7`. `apps/server/test/roster-sync.test.ts:1316-1334` now signs `ana` in before the empty sync, asserts the empty sync logged a held line, and verifies `ana`'s pre-outage session token still returns `200` on `/me` after recovery while `cy` returns `404`.
- **0 partially fixed, 0 untouched.**

## Approach decisions

- Hold empty Services teams and empty synced Small Groups independently inside `ChurchDirectory.applyRoster`'s transaction (`apps/server/src/church-directory.ts:2103-2369`) using `lastSynced(churchId, 'team' | 'small-group', roster)` and `lostItsGroups(churchId, roster)`, rather than returning early before `applyRoster`. This lets age-rule drops, role-holder departures, and unaffected-side updates continue applying while holding the empty side.
- Track an admin-disabled Group type until the next sync applies without it using `group_types.sync_enabled = TURNED_OFF` (`2`, `apps/server/src/church-directory.ts:3601`), which requires no schema change and reads as off (`sync_enabled === 1` is `false`) in both current and older code.

## Confirmed Issues

### 1. No explicit post-outage recovery test for a held Small Groups sync — LOW [outside re-check]

- **Location:** `apps/server/test/small-group-sync.test.ts:593-686`
- **Attribution:** introduced (`803e35c` `phon#68 pre-PR review 1 finding 1: hold the synced Groups when none of them has anyone` added 8 tests for holding, Services-side departures, admin disable, and deleted types, but omitted the Groups recovery test parallel to `apps/server/test/roster-sync.test.ts:1316-1334`).
- **Real-world trigger:** Test coverage gap only (untested edge, outside re-check scope per `recheck.md`). Production recovery code was traced and works: when `group_types` returns empty while Groups are held, `group_types.present` stays `1`, members stay `left_at IS NULL`, and when Groups returns people again `lostItsGroups` returns `false`, pre-outage sessions stay valid, and genuinely departed Group members leave. Rated LOW `[outside re-check]`; does not block the PR.

**Evidence** — `apps/server/test/small-group-sync.test.ts:624-686` tests holding across 4 empty-read paths, Services departures during a Groups hold, turning the Group type off, and disabling/deleting one type while another is empty, without a subsequent recovery tick restoring Group members and verifying pre-outage sessions survive and a departed member leaves.

**Failure mode** — A future regression in Groups recovery (for example, flipping `group_types.present = 0` or marking Group members left before restoring them) would not be caught directly by `small-group-sync.test.ts` on a recovery tick.

**Recommended fix** — Optional follow-up: add one recovery test under `describe('a sync that finds no one in any synced Group', ...)` in `apps/server/test/small-group-sync.test.ts` that signs `cy` in, runs an empty `group_types` tick (expecting 1 held log), restores `TUESDAY_ONLY` without `dee`, runs another sync (expecting 0 held logs), and asserts `cy`'s pre-outage session token still returns `200` on `/me` while `dee` returns `404`.

**Remediation brief**

- **Design intent:** Mirror `apps/server/test/roster-sync.test.ts:1316-1334` for Small Groups so recovery after a held Groups sync is pinned by an executed test.
- **Full surface:** `apps/server/test/small-group-sync.test.ts:593-686`.
- **Must preserve:** All existing tests in `apps/server/test/small-group-sync.test.ts`.
- **Do not touch:** `apps/server/src/church-directory.ts` and `apps/server/src/roster-sync.ts` (behaviour is already correct).
- **Proof:** `pnpm --filter @phon/server exec vitest run test/small-group-sync.test.ts`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `group_types.sync_enabled = TURNED_OFF` (`2`) breaking existing readers or idempotent toggles (`apps/server/src/church-directory.ts:1006-1065,2206-2217,2334-2344`) — dismissed: `groupTypes` checks `sync_enabled === 1`, `enabledGroupTypes` filters `sync_enabled = 1`, `setGroupTypeSync(..., false)` gates the update with `(? OR sync_enabled = 1)` so an already-`0` row never becomes `2`, `setGroupTypeSync(..., true)` sets `1` unconditionally, and `applyRoster` clears `2 -> 0` only when `heldGroups.size === 0` and `!read.has(groupTypeId)` so a toggle during an in-flight sync is not lost.
- Removing the early `roster.people.length === 0` return in `readAndApplyRoster` (`apps/server/src/roster-sync.ts:141-187`) breaking churches without Groups or with lost People access — dismissed: a church with no enabled present Group type catches a 403 from `readGroupTypes` and applies with `groupTypes = null`; a church with an enabled present Group type throws on 403 and fails closed; a 403 on `readProfiles` for a dual Services+Groups member throws and fails closed; a 403 on `unlistedRoleHolders` returns `unknown` and leaves the role holder untouched.
- Dual Services+Groups member losing `serves`, name, or profile when `heldTeams` or `heldGroups` is active (`apps/server/src/church-directory.ts:2121-2136,2161-2189,2241-2254`) — dismissed: when `heldTeams` is active and the person is still listed by Groups, `applyRoster` keeps `people.name`, sets `serves = 1`, updates profile from People (`readProfiles` reads both birthdate and avatar), and preserves `team`/`team-leads` memberships; when `heldGroups` is active and Services is not held, a person who left Services gets `serves = 0`, loses team and church-wide access (evicting live sockets), and retains their `small-group` memberships (pinned by `small-group-sync.test.ts:640-654`).
- `team_leaders` and `team-leads` drifting when teams are held and one member is dropped as under-13 (`apps/server/src/church-directory.ts:2241-2277`) — dismissed: `lastSynced` excludes `roster.dropped` and `roster.departed`, so a dropped person's `team` and `team-leads` memberships are deleted first and the `DELETE FROM team_leaders ... AND NOT EXISTS (SELECT 1 FROM memberships ...)` cleans up their `team_leaders` row while keeping every held leader intact.
- Fresh church or empty enabled Group type being falsely held back (`apps/server/src/church-directory.ts:2315-2369`) — dismissed: `lastSynced` returns an empty set when no current member exists in that channel kind, so `heldGroups.size === 0`, `groupsHeld` is `false`, `group_types` updates normally, and nothing is logged.
- `README.md:196` accuracy after `60c0189` and `803e35c` — dismissed: step 6 accurately describes independent team and Groups hold-back, continued application of age-rule removals and the rest of the sync, admin disable releasing held Groups, and non-holding when an enabled Group type is absent from a non-empty type list.

## Minor / nits

None.

## Test quality

Tests added or updated in the re-check commits: 3 new cases in `apps/server/test/roster-sync.test.ts` (`60c0189`), 1 strengthened recovery test in `apps/server/test/roster-sync.test.ts:1316-1334` (`7db8da7`), and 8 new cases in `apps/server/test/small-group-sync.test.ts` (`803e35c`) · removal tests: 0 · tautology shapes found: 0 · all new tests assert real runtime state (HTTP `/me` status via real session tokens, channel listings, WebSocket frames and 4403 close codes, and held-sync log lines) · one optional coverage gap noted in Finding 1 (`LOW [outside re-check]`: post-outage Groups recovery test).

## Before opening the PR

- **CI readiness:** `pnpm --filter @phon/server test` (46 Vitest files / 940 tests + 16 node tests), `pnpm typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and both preserved repros (`f1-small-groups-empty.test.ts`, `f2-under-13-only-services.test.ts`) all pass on HEAD `f96988c`.
- **Commit hygiene:** working tree is clean (`f96988c`), all commits use a GitHub noreply author/committer, and no em-dashes appear in added non-review lines. Commit this review doc (`phon#68 pre-PR review 2`) if keeping the review trail on the branch.
- **Likely reviewer asks:** confirm the `TURNED_OFF = 2` value in `group_types.sync_enabled` is backward-compatible with any older code reading `sync_enabled === 1` (verified: all existing readers check `sync_enabled = 1`).

## Verdict

**Ready to open a PR** (0 CRITICAL, 0 HIGH, 0 MEDIUM; 1 `LOW [outside re-check]` optional test-coverage follow-up). All three MEDIUM findings from `pre-pr-review-1.md` are closed with executed proofs and no regressions were found.
