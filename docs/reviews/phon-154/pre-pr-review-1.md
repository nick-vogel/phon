# Pre-PR review: phon#154 Keep a birthdate stored during a roster sync

**Branch:** `phon-154-under-13-race` vs `origin/main` (merge-base `d5ddf7a`, Merge pull request #148 from nick-vogel/phon-89-push-token-log)
**Reviewed at:** HEAD `a5d3c7e` (`phon#154 Keep a birthdate stored during a roster sync`) + 0 files with uncommitted changes, 6 files total, +268 / −11
**Reviewed against:** `nick-vogel/phon#154` (acceptance criteria), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                           | Method                                                                                                                                                                                                                                                                                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                   | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                                                                                        | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Lint                                                            | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                            | exit 0, 409 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                                                                                                                                                                                                                                |
| Typecheck                                                       | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                   | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Server test suite                                               | `pnpm --filter @phon/server test`                                                                                                                                                                                                                                                                                        | 46 Vitest files (957 tests, including all 41 tests in `apps/server/test/birthdate-entry.test.ts`) and 6 `node --test` suites (16 tests) pass                                                                                                                                                                                                                                                                                                                                                                        |
| Full app and script test suites                                 | not run                                                                                                                                                                                                                                                                                                                  | branch touches only `README.md` and `apps/server/`; `@phon/app` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Commit metadata and public-repo rules                           | `git log --format='%h %an <%ae> \| %cn <%ce> \| %s' origin/main..HEAD`, em/en-dash grep on added diff lines                                                                                                                                                                                                              | GitHub noreply author/committer on `a5d3c7e`, invented test names, zero em-dashes or en-dashes in added lines, no secrets or private paths                                                                                                                                                                                                                                                                                                                                                                          |
| Whole-surface audit (birthdate writers, roster sync, and holds) | `git grep` across `apps/server/src/` and read of `birthdates.ts`, `church-directory.ts`, `roster-sync.ts`, `age.ts`, and `planning-center.ts`                                                                                                                                                                            | `recordBirthdate` (`birthdates.ts:107,129`) is the sole non-sync birthdate writer and `readAndApplyRoster` (`roster-sync.ts:172`) is the sole production `applyRoster` caller; `birthdate_writes` is church-scoped, persistent across DO eviction, and upgrade-safe on directories without the table; `withNewerBirthdates` preserves drops across `people`, `roleHolders`, `memberships`, `leaders`, `dropped`, `lastOnTeams`, and `heldGroupMemberships`, and strips photos when the newer birthdate is a minor's |
| Base checkout oracle (`$BASE` = `d5ddf7a`)                      | not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers); verified by reading `git show d5ddf7a:apps/server/src/church-directory.ts` (`:278-315`, `:2107-2145`) and `git show d5ddf7a:apps/server/src/roster-sync.ts` (`:135-180`) | at `$BASE`, `applyRoster` overwrites `birthdates`, `avatars`, `people.left_at`, `memberships`, and `team_leaders` unconditionally with the older read from Services/People, so all 5 new tests in `apps/server/test/birthdate-entry.test.ts:984-1076` fail against `$BASE`                                                                                                                                                                                                                                          |
| Tautology and removal-test audit (Phase 4.5)                    | read `apps/server/test/birthdate-entry.test.ts:946-1079`, `apps/server/test/support/network.ts:91-109`, and `apps/server/test/support/services.ts:116-127`                                                                                                                                                               | 5 new tests, 0 removal tests, 0 tautology shapes; all 5 observe real Miniflare/DO HTTP, WebSocket, and SQLite state, cover every acceptance criterion of `phon#154`, and release held responses in `finally`                                                                                                                                                                                                                                                                                                        |

**Overall:** The implementation resolves `nick-vogel/phon#154` cleanly and meets every acceptance criterion and invariant. Persisting a per-church monotonic write counter in `birthdate_writes`, sampling `latestBirthdateWrite` before the first Planning Center read, and reconciling newer writes inside `applyRoster`'s single `transactionSync` keeps under-13 people out (along with their memberships, team-leader rows, and avatars), keeps newer 13-17 and 18+ birthdates on file across team members and unlisted role holders, prevents a stale adult photo from landing on a minor, and handles pre-migration directories without `birthdate_writes`. All 957 server Vitest tests, 16 server node tests, typecheck, lint, and private-term checks pass, with zero CRITICAL, HIGH, or MEDIUM findings and one LOW test-helper symmetric-pair finding (`fakeServices.addMember` left uncloned beside `setLeaders`).

## Confirmed Issues

### 1. `fakeServices.addMember` stores the caller's person reference without cloning, unlike `setLeaders` and `fakeServices` initialization — LOW

- **Location:** `apps/server/test/support/services.ts:117-120`
- **Attribution:** pre-existing, untouched (`git show d5ddf7a:apps/server/test/support/services.ts` lines 117-120 already pushed `person` directly; `a5d3c7e` fixed the sibling `setLeaders` at `:124` for the same fixture-mutation hazard while leaving `addMember` uncloned, per `whole-surface-of-a-change`)
- **Real-world trigger:** Test-only helper; no production user path (capped at LOW). Triggered whenever a test passes a shared module-level `FakeServicesPerson` constant to `services.addMember` (as `apps/server/test/roster-sync.test.ts:326,343,426,867,1086,1327,1328`, `apps/server/test/email-sign-in.test.ts:688`, and `apps/server/test/team-channel-minimum.test.ts:141` do) and later calls `services.setBirthdate` or `services.setPhoto` (or receives a fake People `onBirthdate` callback), mutating that shared fixture object for subsequent tests in the file.

**Evidence** — `apps/server/test/support/services.ts:116-126`

```ts
    /** Puts a person on a team. */
    addMember(teamId: string, person: FakeServicesPerson): void {
      team(teamId).members.push(person)
      planningCenter.ensureProfile(person.id)
    },

    /** Replaces a team's leaders. */
    setLeaders(teamId: string, leaders: FakeServicesPerson[]): void {
      team(teamId).leaders = structuredClone(leaders)
      for (const leader of leaders) planningCenter.ensureProfile(leader.id)
    },
```

**Failure mode** — `setBirthdate` (`:132-136`) and `setPhoto` (`:144-148`) mutate `person.birthdate` and `person.photoUrl` in place on every entry in `[...changed.members, ...changed.leaders]`. Because `addMember` pushes the caller's object directly instead of a clone, calling `services.addMember(teamId, fixture)` followed by `services.setBirthdate(fixture.id, ...)` or `services.setPhoto(fixture.id, ...)` overwrites `fixture` across later tests in the same file, the exact bug `a5d3c7e` fixed in `setLeaders`.

**Recommended fix**

```diff
--- a/apps/server/test/support/services.ts
+++ b/apps/server/test/support/services.ts
@@ -115,7 +115,7 @@ export function fakeServices(
 
     /** Puts a person on a team. */
     addMember(teamId: string, person: FakeServicesPerson): void {
-      team(teamId).members.push(person)
+      team(teamId).members.push(structuredClone(person))
       planningCenter.ensureProfile(person.id)
     },
```

**Remediation brief**

- **Design intent:** `fakeServices` isolates its internal mutable `teams` state from caller-owned test fixtures by cloning inputs on entry (`structuredClone(options.teams)` at `:52` and `structuredClone(leaders)` at `:124`), because `setBirthdate` and `setPhoto` mutate member and leader objects in place. `addMember` is the remaining entry point that accepts `FakeServicesPerson` objects into `teams` and should clone on entry too.
- **Full surface:** `apps/server/test/support/services.ts:118` (`addMember`). Checked sibling `apps/server/test/support/groups.ts:171` (`fakeGroups.addMember`) and confirmed `fakeGroups` never mutates `FakeGroupMember` fields in place.
- **Must preserve:** `planningCenter.ensureProfile(person.id)` side effect and `FakeServicesPerson` shape across `apps/server/test/roster-sync.test.ts`, `apps/server/test/email-sign-in.test.ts`, `apps/server/test/team-channel-minimum.test.ts`, and `apps/server/test/birthdate-entry.test.ts`.
- **Do not touch:** `apps/server/test/support/groups.ts:171` (Reviewed and Dismissed below).
- **Proof:** `pnpm --filter @phon/server exec vitest run test/roster-sync.test.ts test/birthdate-entry.test.ts test/email-sign-in.test.ts test/team-channel-minimum.test.ts`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/src/church-directory.ts:291-299` (`INSERT INTO birthdate_writes ... SELECT ... WHERE church_id = ? ON CONFLICT ...`) — dismissed: the `WHERE church_id = ?` clause resolves SQLite's `INSERT ... SELECT ... ON CONFLICT` parsing ambiguity, `BIRTHDATE_WRITES_TABLE` is created inside the same `transactionSync`, writes strictly increase `MAX(number)` per `church_id` (rows are never deleted), and the SQLite upsert runs and passes across all 41 tests in `apps/server/test/birthdate-entry.test.ts`.
- `apps/server/src/church-directory.ts:331-339` (`latestBirthdateWrite` on an uninitialized or pre-migration directory) — dismissed: `this.tableExists('birthdate_writes')` queries `sqlite_master` without writing anything and returns `0` when the table is absent, leaving no storage behind on an empty Durable Object, and `SELECT COALESCE(MAX(number), 0) AS latest` always returns one row when the table exists.
- `apps/server/src/church-directory.ts:2135-2142,2346-2382` (interaction between `withNewerBirthdates` and `teamsHeld` / `heldGroupMemberships` / `clearReturning`) — dismissed: `withNewerBirthdates` runs inside `applyRoster`'s single `transactionSync` after `createTables()`, filters `left` people out of `people`, `roleHolders`, `memberships`, and `leaders`, and appends them to `dropped`; `clearReturning` never sees them, `lastOnTeams` and `heldGroupMemberships` both exclude `p.left_at IS NOT NULL` and `roster.dropped`, `applyRoster` deletes their synced `memberships`, `team_leaders`, and `avatars` while keeping their `birthdates` row, and `teamsHeld` behaves identically to an under-13 drop in `toSyncedRoster` when no eligible team member remains.
- `apps/server/src/church-directory.ts:2351-2369` (`withNewerBirthdates` photo guard, UTC midnight boundary, and cleared-birthdate edge case) — dismissed: keying `left` off `p.left_at !== null` (not re-evaluating `ageGroup` on `b.birthdate`) keeps someone taken out just before UTC midnight out until the next sync; `LEFT JOIN birthdates` preserves `null` if a newer sync cleared the birthdate; `avatar: isMinor(birthdate) ? null : person.avatar` strips a stale adult photo from both `people` and `roleHolders` whenever the newer birthdate is a minor's or `null`; and anyone already dropped by `roster` stays dropped.
- `apps/server/src/church-directory.ts:1788-1807` (`connectChurch` bypass check after an under-13 entry during sync) — dismissed: `connectChurch` checks `birthdateOf(identity)` and returns `not-eligible` when `ageGroup(birthdate) === 'under-13'`, so an under-13 person cannot re-enter by reconnecting the church before the next sync.
- `apps/server/src/roster-sync.ts:145-146,178` (placement of `latestBirthdateWrite` in `readAndApplyRoster`) — dismissed: called after `backfillName` (which only reads `/people/v2` organization name, not any person's birthdate) and strictly before `readRoster(accessToken)` (the first person read), so every birthdate written while any Services, Groups, People, or unlisted-role-holder read is in flight has a higher number than `birthdatesAsOf`.
- `apps/server/test/support/network.ts:96-109` and `apps/server/test/birthdate-entry.test.ts:951-961` (`holdNextPath` and `whileSyncing` deadlock and cleanup) — dismissed: `holdNextPath` restores the original `stub` and awaits `stub(request)` before resolving `reached`, so a concurrent call to the same path inside `during()` (such as `/people/v2/people/oli` in test 5) neither deadlocks nor corrupts the held response, `whileSyncing` releases the hold and awaits `sync` in `finally`, and `apps/server/test/support/setup.ts` calls `network.reset()` after every test.
- `apps/server/test/support/groups.ts:171` (`fakeGroups.addMember` not cloning `person`) — dismissed: `fakeGroups` exposes no in-place mutator analogous to `fakeServices.setBirthdate` or `setPhoto`, so caller fixtures are never mutated through it.
- `README.md:196,218`, `apps/server/src/church-directory.ts` comments, and `apps/server/src/roster-sync.ts` comments — dismissed: every added and updated sentence matches the shipped behaviour, carries load-bearing context, and adds zero em-dashes or private terms.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

None.

## Test quality

Tests added: 5 (`apps/server/test/birthdate-entry.test.ts:984-1076`) · green against `$BASE` (assert nothing new): not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers; reading `git show d5ddf7a:apps/server/src/church-directory.ts` and `roster-sync.ts` confirms all 5 tests fail against `$BASE`) · removal tests: 0 · tautology shapes found: 0 · no changes needed.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/server test` (957 Vitest tests + 16 node tests) all pass cleanly.
- **Commit hygiene:** working tree is clean on `a5d3c7e` (`phon#154 Keep a birthdate stored during a roster sync`); author and committer use a GitHub noreply address. Commit this review doc if keeping it on the branch (`phon#154 pre-PR review 1`).
- **Likely reviewer asks:** none expected; the fix is strictly scoped to `phon#154`, keeps `applyRoster` single-transaction, mirrors the `MENTION_TOTALS_TABLE` migration precedent, and tests under-13 self-entry, 13-17 self-entry on a pre-migration directory, Planning Center 409 conflict with stale adult photo stripping, admin 18+ approval, and unlisted chat-admin People profile reads.

## Verdict

**Ready with follow-ups.** Zero CRITICAL, HIGH, or MEDIUM findings block opening the PR. Finding 1 (LOW) clones the person passed to `fakeServices.addMember` to match `setLeaders` and can be applied in one tiny commit before opening the PR or left as a follow-up.
