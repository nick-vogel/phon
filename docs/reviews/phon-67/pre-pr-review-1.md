# Pre-PR review: phon#67 Read the birthdate of an admin or chat admin on no team

**Branch:** `phon-67-role-holders-birthdate` vs `origin/main` (merge-base `9037345`, `Merge pull request #141 from nick-vogel/phon-139-alerts-at-night`)
**Reviewed at:** HEAD `5ae0945` (`phon#67 bring the branch up to date with main`, carrying `6f8e441` `phon#67 read the birthdate and photo of an admin or chat admin on no team`) + 0 files with uncommitted changes, 9 files total, +270 / −79
**Reviewed against:** `nick-vogel/phon#67` (acceptance criteria), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/adr/0001-one-church-registry.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                         | Method                                                                                                                                                                                                                           | Result                                                                                                                                                                                                                                                             |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Private terms                                 | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                | exit 0                                                                                                                                                                                                                                                             |
| Lint                                          | `pnpm lint` (`biome check .`)                                                                                                                                                                                                    | exit 0, 385 files checked                                                                                                                                                                                                                                          |
| Typecheck                                     | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                           | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                              |
| Server test suite                             | `pnpm --filter @phon/server test`                                                                                                                                                                                                | 46 Vitest files (920 tests) and 16 `node --test` tests pass, including all new and modified tests in `roster-sync.test.ts`, `connect.test.ts`, `age-rules.test.ts`, `avatars.test.ts`, and `birthdate-entry.test.ts`                                               |
| App and script test suites                    | not run                                                                                                                                                                                                                          | branch touches only `apps/server/` and `README.md`; `@phon/app` typecheck ran via `pnpm typecheck`                                                                                                                                                                 |
| Commit metadata and public-repo rules         | `git log --format='%h %an <%ae> \| %cn <%ce> \| %s' 9037345..HEAD`, em-dash grep on added diff lines                                                                                                                             | GitHub noreply author/committer on `6f8e441` and `5ae0945`, invented test names, zero em-dashes in added lines, no secrets or private paths                                                                                                                        |
| Planning Center People API grounding          | `developer.planning.center` web search for `GET /people/v2/people` `Person` attributes (`child`, `birthdate`, `avatar`) plus repo precedent in `apps/server/src/planning-center.ts:193` and `apps/server/src/sign-in.ts:227-231` | confirmed `GET /people/v2/people/:id` carries boolean `attributes.child` alongside `birthdate`, `avatar`, and `status`                                                                                                                                             |
| Whole-surface audit (`applyRoster`, profiles) | `git grep` across `apps/` and `packages/` for `readProfile`, `PeopleProfile`, `ProfileRead`, `roleHolders`, `staysWithoutRoster`, `applyRoster`, `birthdates`, `avatars`, and `child`                                            | `roster-sync.ts` is the sole caller of `readProfile`/`readProfiles` and only production caller of `applyRoster`; surfaced Finding 1 (`unlistedRoleHolders` ignores `attributes.child === true`)                                                                    |
| Executed repro for Finding 1                  | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-67/repro/vitest.config.ts --root . f1-child-flag-role-holder.test.ts`                                                                               | 2/2 failed on HEAD: an off-roster admin with `child: true` and an adult birthdate was promoted to `{ status: 200, canCreate: ['open', 'private'], avatar: PHOTO }`, and a team-removed chat admin with `child: true` and `birthdate: null` remained active (`200`) |
| Base checkout oracle (`$BASE` = `9037345`)    | not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers); verified by reading `git show 9037345:apps/server/src/roster-sync.ts`            | `$BASE`'s `departedRoleHolders` never reads `birthdate` or `avatar` from `readProfile`, so all 6 new tests in `roster-sync.test.ts`, the updated `connect.test.ts` test, and the expanded failure-preservation test fail against `$BASE`                           |
| Tautology and removal-test audit (Phase 4.5)  | read all 6 new tests in `apps/server/test/roster-sync.test.ts:947-1039` and all 6 modified tests across `age-rules.test.ts`, `avatars.test.ts`, `birthdate-entry.test.ts`, `connect.test.ts`, and `roster-sync.test.ts`          | 0 removal tests, 0 tautology shapes, all new test names state clear rules; both test workarounds named in `phon#67` are removed                                                                                                                                    |

**Overall:** The branch cleanly satisfies `phon#67`'s core goal: off-roster admins and chat admins now get their Planning Center People birthdate and adult photo synced through `storeSyncedProfile`, both test workarounds in `connect.test.ts` and `roster-sync.test.ts` are gone, `README.md` is updated, and all 920 server Vitest tests, 16 node tests, typecheck, lint, and private-term checks pass. However, one MEDIUM child-safety defect surfaced and was proved by execution: `unlistedRoleHolders` reads the same Planning Center People `Person` record that `POST /auth/connect` (`readOrganizationAdministrator` / `keptOutByAge`) reads, yet ignores `attributes.child === true`, so an off-roster admin or chat admin marked as a child in Planning Center stays active instead of being dropped, and one with an adult birthdate is promoted from minor to full adult access with their photo. Fix Finding 1 before opening the PR.

## Approach decisions

- Enforce People `attributes.child === true` on `PeopleProfile` in `apps/server/src/roster-sync.ts`, mirroring `readOrganizationAdministrator` (`apps/server/src/planning-center.ts:193`), `keptOutByAge` (`apps/server/src/sign-in.ts:231`), and `readGroups` (`apps/server/src/small-groups.ts:70`).

## Confirmed Issues

### 1. Roster sync ignores `attributes.child === true` on a role holder's People profile, keeping them active and promoting contradictory profiles to adult access — MEDIUM

- **Location:** `apps/server/src/roster-sync.ts:206-210` and `apps/server/src/roster-sync.ts:510-512`
- **Attribution:** introduced. `git show 9037345:apps/server/src/roster-sync.ts | grep -n -A12 'for (const personId of holders)'` shows `$BASE` never read `read.profile` for active role holders (so an off-roster role holder with `child: true` and an adult birthdate stayed a minor with `canCreate: []` and no photo), while `git log --oneline --reverse -S'unlistedRoleHolders' 9037345..HEAD` shows `6f8e441` (`phon#67 read the birthdate and photo of an admin or chat admin on no team`) introduced active-profile age enforcement and adult promotion in `unlistedRoleHolders` without checking `attributes.child`.
- **Real-world trigger:** Two real paths reach this without manufactured input: (1) a volunteer on a Services team (Services `/services/v2/teams/:id/people` does not return `child`) whose Planning Center People profile has `child: true` is granted `chat-admin` or `admin` and later leaves their team; (2) an existing off-roster admin or chat admin has their People profile marked `child: true` in Planning Center with no birthdate or an adult birthdate. Both touch Phon's child-safety / access-control boundary (never LOW per review policy); rated MEDIUM for high consequence × low-to-moderate attainability.

**Evidence** — `apps/server/src/roster-sync.ts:205-210` and `:510-512`:

```ts
  for (const personId of holders) {
    const read = await readProfile(accessToken, personId)
    if (read.found === 'active') {
      const { birthdate, avatar } = read.profile
      if (ageGroup(birthdate, today) === 'under-13') dropped.push(personId)
      else kept.push({ personId, birthdate, avatar: syncedAvatar(avatar, birthdate, today) })
    } else if (read.found === 'inactive') departed.push(personId)
```

```ts
function profileOf(person: Resource): PeopleProfile {
  return { birthdate: personBirthdate(person), avatar: photoOf(person, 'avatar') }
}
```

**Failure mode** — `GET /people/v2/people/:id` returns the same Planning Center People `Person` resource as `GET /people/v2/me`, including boolean `attributes.child`. `readOrganizationAdministrator` (`apps/server/src/planning-center.ts:193`) and `keptOutByAge` (`apps/server/src/sign-in.ts:227-231`) explicitly treat `child === true` as ineligible ("People marks them a child, or their birthdate makes them under 13, as the roster sync would drop them"), and `readGroups` (`apps/server/src/small-groups.ts:70`) drops every `child === true` person regardless of birthdate. Because `profileOf` omits `child` and `unlistedRoleHolders` checks only `ageGroup(birthdate, today) === 'under-13'`:

1. An off-roster admin or chat admin with `child: true` and an adult birthdate (`birthdateFor(30)`) + uploaded photo is **promoted to an adult role holder** instead of dropped (`docs/reviews/phon-67/repro/f1-child-flag-role-holder.test.ts` proved `/me` returns `{ status: 200, canCreate: ['open', 'private'], avatar: PHOTO }` instead of `401`, and sign-in stays `200` instead of `403`).
2. A chat admin promoted on a Services team and later removed from teams, whose People profile has `child: true` and `birthdate: null`, stays active instead of being dropped (proved sign-in returns `200` instead of `403`).

**Recommended fix** — Carry `child: person.attributes?.child === true` on `PeopleProfile` in `apps/server/src/roster-sync.ts`, drop `child === true` in `unlistedRoleHolders` (and symmetrically in `toSyncedRoster` for Group-only profiles read through `readProfiles`), update the matching JSDoc and `README.md` lines, and extend `FakeProfileFields` + `roster-sync.test.ts` to cover it.

```diff
--- a/apps/server/src/roster-sync.ts
+++ b/apps/server/src/roster-sync.ts
@@ -204,8 +204,8 @@ async function unlistedRoleHolders(
   for (const personId of holders) {
     const read = await readProfile(accessToken, personId)
     if (read.found === 'active') {
-      const { birthdate, avatar } = read.profile
-      if (ageGroup(birthdate, today) === 'under-13') dropped.push(personId)
+      const { birthdate, avatar, child } = read.profile
+      if (child || ageGroup(birthdate, today) === 'under-13') dropped.push(personId)
       else kept.push({ personId, birthdate, avatar: syncedAvatar(avatar, birthdate, today) })
     } else if (read.found === 'inactive') departed.push(personId)
     else if (read.found === 'missing') gone.push(personId)
@@ -382,7 +382,10 @@ function toSyncedRoster(
     })
   }
   const people = [...everyone.values()].filter(
-    (person) => !children.has(person.personId) && ageGroup(person.birthdate, today) !== 'under-13',
+    (person) =>
+      !children.has(person.personId) &&
+      !profiles.get(person.personId)?.child &&
+      ageGroup(person.birthdate, today) !== 'under-13',
   )
   const kept = new Set(people.map((person) => person.personId))
   const dropped = [...everyone.keys()].filter((personId) => !kept.has(personId))
@@ -452,6 +455,7 @@ function groupOnlyPeople(roster: ServicesRoster, groups: SyncedGroup[]): string[
 export interface PeopleProfile {
   birthdate: string | null
   avatar: string | null
+  child: boolean
 }
 
 /**
@@ -467,7 +471,10 @@ export async function readProfiles(
       accessToken,
     )
     const person = read.data.find((record) => record.id === personId)
-    profiles.set(personId, person ? profileOf(person) : { birthdate: null, avatar: null })
+    profiles.set(
+      personId,
+      person ? profileOf(person) : { birthdate: null, avatar: null, child: false },
+    )
   }
   return profiles
 }
@@ -511,7 +518,11 @@ export async function readProfile(accessToken: string, personId: string): Promis
 
 /** The birthdate and photo a People profile holds. */
 function profileOf(person: Resource): PeopleProfile {
-  return { birthdate: personBirthdate(person), avatar: photoOf(person, 'avatar') }
+  return {
+    birthdate: personBirthdate(person),
+    avatar: photoOf(person, 'avatar'),
+    child: person.attributes?.child === true,
+  }
 }
```

**Remediation brief**

- **Design intent:** Phon's child-safety rule excludes anyone under 13 or marked `child: true` by Planning Center (matching `readOrganizationAdministrator` in `apps/server/src/planning-center.ts:193`, `keptOutByAge` in `apps/server/src/sign-in.ts:231`, and `readGroups` in `apps/server/src/small-groups.ts:70`). Whenever the roster sync reads a Planning Center People `Person` record via `profileOf`, `attributes.child === true` must drop the person (`dropped` in `SyncedRoster`) regardless of what `attributes.birthdate` contains, so `applyRoster` marks them `left_at`, resets `role = 'member'`, deletes their stored `avatars` row, clears any pending `birthdate_requests` row, and records pending evictions for every channel they could open. Strict `=== true` ensures missing or non-boolean `child` attributes default safely to `false`.
- **Full surface:**
  - `apps/server/src/roster-sync.ts:206-210` (`unlistedRoleHolders`), `:385-387` (`toSyncedRoster`), `:452-455` (`PeopleProfile`), `:466-470` (`readProfiles`), `:510-512` (`profileOf`), and the JSDoc comments at `:174-192`, `:448-451`, `:509`.
  - `apps/server/src/church-directory.ts:3565-3567` (`SyncedRoster.dropped` JSDoc: include People marking an unlisted role holder as a child).
  - `README.md:195`, `:198`, and `:218` (note that step 5 also reads whether People marks them as a child, and the age rule takes out anyone People marks as a child).
  - `apps/server/test/support/planning-center.ts:85-88` (`FakeProfileFields`) and `:449-461` (`profileRecord`) to accept optional `child?: boolean` (default `false`).
  - `apps/server/test/roster-sync.test.ts:947-1039` (add regression tests covering both an off-roster admin marked `child: true` with an adult birthdate and photo, and a team-removed chat admin marked `child: true` with `birthdate: null`, asserting live socket eviction, avatar removal, 401 on `/me`, and 403 on sign-in).
- **Must preserve:**
  - All existing `readProfile` failure handling (`unknown` keeps birthdate, photo, role, and session intact) and `inactive`/`missing` handling (`departed` with the `isOrganizationAdministrator` check on 404).
  - Missing/omitted `attributes.child` continues to evaluate as `false` (strict `=== true`), keeping all existing fixtures in `apps/server/test/support/people.ts` and `apps/server/test/support/planning-center.ts` green without changes.
  - All 46 Vitest files (920 tests) and 16 `node --test` tests in `pnpm --filter @phon/server test`, plus `pnpm typecheck`, `pnpm lint`, and `pnpm check:private`.
- **Do not touch:** Do not change `ChurchDirectory.connectChurch` (`apps/server/src/church-directory.ts:1762-1788`) or `sign-in.ts:231`.
- **Proof:**
  - Red now (2 failed), must pass green after the fix:
    `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-67/repro/vitest.config.ts --root . f1-child-flag-role-holder.test.ts`
  - Full verification after folding the tests into `apps/server/test/roster-sync.test.ts`:
    `pnpm --filter @phon/server test && pnpm typecheck && pnpm lint && pnpm check:private --range origin/main..HEAD`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/src/church-directory.ts:2140-2169` concurrent role demotion or promotion during `unlistedRoleHolders` HTTP reads — dismissed: `applyRoster` reads the current `role` inside `transactionSync`, so a concurrently demoted admin fails `staysWithoutRoster` and leaves without `storeSyncedProfile`, while a newly promoted admin not in `roleHolders` stays intact until the next sync.
- `apps/server/src/church-directory.ts:2243-2259` `birthdate_requests` cleanup and `openable` eviction ordering for off-roster admins (including private channels dropping below 3 adults and oversight sockets) — dismissed: `storeSyncedProfile` runs at `:2160` before both `DELETE FROM birthdate_requests` (`:2243`) and `const after = this.openable(churchId)` (`:2252`), so pending requests clear when Planning Center supplies a birthdate and both member and oversight sockets are queued for eviction when an off-roster admin becomes a minor or under-13.
- `apps/server/src/roster-sync.ts:197` UTC midnight rollover between `toSyncedRoster` and `unlistedRoleHolders` — dismissed: `holders` excludes `listed` (`roster.people` and `roster.dropped`), so the sets are disjoint, and `unlistedRoleHolders` captures `today` once so `ageGroup` and `syncedAvatar` always evaluate the same UTC date per person.
- `apps/server/test/avatars.test.ts:299-303` queuing two `people.refuseNextRead()` calls for `oli` — dismissed: Sync 1 sees `oli` on team 21 (no People read), Sync 2 and Sync 3 see `oli` off-roster and consume both 500s, leaving `enterBirthdate` and `approveBirthdate` to hit the live fake cleanly.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `apps/server/src/church-directory.ts:2124-2135` runs the `birthdate < EARLIEST_BIRTHDATE` sweep before `storeSyncedProfile(churchId, held)` at `:2160` (unlike `roster.people`, which runs before the sweep). No production caller can pass a pre-1900 birthdate in `roleHolders` because `personBirthdate` already converts dates before `1900-01-01` to `null`, so there is no user path; moving lines 2124-2135 after line 2169 would keep `applyRoster`'s own postcondition symmetric for direct callers.

## Test quality

Tests added: 6 test cases (`apps/server/test/roster-sync.test.ts:947-1039`, across 5 `it` blocks including 1 two-case `it.each`) plus 6 modified existing tests (`age-rules.test.ts:285`, `avatars.test.ts:299-303`, `birthdate-entry.test.ts:636,705`, `connect.test.ts:404-439`, `roster-sync.test.ts:913-931`) · green against `$BASE` (assert nothing new): not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers; reading `git show 9037345:apps/server/src/roster-sync.ts` confirms all 6 new cases, the updated `connect.test.ts` test, and the expanded failure-preservation test fail at `$BASE`) · removal tests: 0 · tautology shapes found: 0 · missing regression coverage: add tests for an unlisted admin and chat admin whose People profile carries `child: true` (Finding 1).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/server test` all pass cleanly on HEAD.
- **Commit hygiene:** working tree had 0 uncommitted changes at review start (`5ae0945` / `6f8e441`); author and committer use a GitHub noreply address. Remediate Finding 1 (and fold the repro cases into `apps/server/test/roster-sync.test.ts`), then commit the review doc (`phon#67 pre-PR review 1`) if keeping it on the branch.
- **Likely reviewer asks:** confirm `child: true` on `GET /people/v2/people/:id` is handled identically to `GET /people/v2/me` and Groups (Finding 1).

## Verdict

**Not ready to open a PR.** Gate: fix Finding 1 (MEDIUM) so the roster sync drops off-roster admins and chat admins whose Planning Center People profile has `child: true` instead of keeping them active or promoting them to adult access, then re-run `pnpm --filter @phon/server test`, `pnpm typecheck`, `pnpm lint`, and `pnpm check:private --range origin/main..HEAD`.

## Remediation (2026-12-27)

| Finding    | Commit                                                   | Proof                                                                         | Comments added                         | Verify verdict      |
| ---------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------- | ------------------- |
| 1 (MEDIUM) | `b4a1f62` take out a role holder People marks as a child | red to green: `roster-sync.test.ts`, `small-group-sync.test.ts` and the repro | 0 new, 7 existing doc comments updated | proved by execution |

The ordering nit in `applyRoster` is not changed, since no caller can reach it.
