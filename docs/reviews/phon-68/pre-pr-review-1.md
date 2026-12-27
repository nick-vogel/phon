# Pre-PR review: phon#68 Hold back a sync whose roster shrinks to nothing

**Branch:** `phon-68-empty-roster` vs `origin/main` (merge-base `de61bd6`, `Merge pull request #142 from nick-vogel/phon-67-role-holders-birthdate`)
**Reviewed at:** HEAD `15a484c` (`phon#68 merge main`, carrying `85496db` `phon#68 hold back a sync that finds no one on any Services team`) + 0 files with uncommitted changes, 5 files total, +113 / −4
**Reviewed against:** `nick-vogel/phon#68` (acceptance criteria), `nick-vogel/phon#93` (parent epic), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/adr/0001-one-church-registry.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                       | Method                                                                                                                                                                                                                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                               | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                              | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Lint                                                                        | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                  | exit 0, 392 files checked                                                                                                                                                                                                                                                                                                                                                                                                     |
| Typecheck                                                                   | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                         | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                         |
| Server test suite                                                           | `pnpm --filter @phon/server test`                                                                                                                                                                                                                              | 46 Vitest files (929 tests) and 16 `node --test` tests pass, including all new tests in `roster-sync.test.ts` and updated tests in `email-sign-in.test.ts`                                                                                                                                                                                                                                                                    |
| App and script test suites                                                  | not run                                                                                                                                                                                                                                                        | branch touches only `apps/server/` and `README.md`; `@phon/app` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                            |
| Commit metadata and public-repo rules                                       | `git log --format='%h %an <%ae> \| %cn <%ce> \| %s' de61bd6..HEAD`, em-dash grep on added diff lines                                                                                                                                                           | GitHub noreply author/committer on `85496db` and `15a484c`, invented test names, zero em-dashes in added lines, no secrets or private paths                                                                                                                                                                                                                                                                                   |
| Planning Center API grounding                                               | `developer.planning.center` web search on Services and Groups permissions / empty lists vs 403                                                                                                                                                                 | confirmed Planning Center grants permissions per product (`Services`, `Groups`, `People`) and per Group Type / Service Type, and narrowed permissions can answer empty lists (`{ "data": [] }`) rather than 403 on both Services and Groups endpoints                                                                                                                                                                         |
| Whole-surface audit (`readAndApplyRoster`, `hasTeamMembers`, `applyRoster`) | `git grep` across `apps/` and `packages/` for `applyRoster`, `readRoster`, `hasTeamMembers`, `SYNCED_KINDS`, `enabledGroupTypes`, `INTO memberships`, and `left_at`                                                                                            | `roster-sync.ts` is the sole caller of `hasTeamMembers` and sole production caller of `applyRoster`; surfaced Finding 1 (Groups half unguarded) and Finding 2 (raw `roster.people` checked before `toSyncedRoster` age/child filtering)                                                                                                                                                                                       |
| Executed repro for Finding 1                                                | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f1-small-groups-empty.test.ts`                                                                                                                 | 3/3 failed on HEAD: empty `/groups/v2/group_types` or empty `/groups/v2/group_types/21/groups` at a Groups-only church and at a Services+Groups church returned `{ heldLogs: 0, meStatus: 401 }` instead of `{ heldLogs: 1, meStatus: 200 }`                                                                                                                                                                                  |
| Executed repro for Finding 2                                                | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f2-under-13-only-services.test.ts`                                                                                                             | 1/1 failed on HEAD: a Services response listing only an under-13 person at a church with adult team members returned `{ heldLogs: 0, meStatus: 401 }` instead of `{ heldLogs: 1, meStatus: 200 }`                                                                                                                                                                                                                             |
| Base checkout oracle (`$BASE` = `de61bd6`)                                  | not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers); verified by reading `git show de61bd6:apps/server/src/roster-sync.ts` and `apps/server/test/support/church.ts` | `$BASE` had no empty-roster check: the 2 `it.each` hold-back cases fail at `$BASE`; the fresh-church negative-branch test (`roster-sync.test.ts:1264`) passes at `$BASE` by design (guards against over-holding); the recovery test (`roster-sync.test.ts:1278`) passes unchanged at `$BASE` because it discards the held sync's log output and checks `/me` via `asMember` instead of a pre-outage session token (Finding 3) |
| Tautology and removal-test audit (Phase 4.5)                                | read all 4 new test cases in `apps/server/test/roster-sync.test.ts:1215-1293` and the 2 updated tests in `apps/server/test/email-sign-in.test.ts:202-209,686-691`                                                                                              | 0 removal tests; 1 test (`roster-sync.test.ts:1278-1293`) passes unchanged against `$BASE` and needs stronger assertions (Finding 3)                                                                                                                                                                                                                                                                                          |

**Overall:** The branch guards an empty Services read (`no teams` and `teams with no one on them`) at a church that previously had Services team members, logs the held sync naming the church, keeps ordinary departures working, and passes all 929 server Vitest tests, 16 node tests, typecheck, lint, and private-term checks. However, three MEDIUM findings surfaced: (1) Small Groups has no symmetric empty-response hold-back, so an empty Groups read signs out every ordinary member of a Groups-only church (shrinking the whole roster to nothing) and every Group-only member of a Services+Groups church; (2) checking raw `roster.people.length === 0` before `toSyncedRoster` misses a Services response whose only listed people are under 13 or marked a child, shrinking the applied Services roster to nothing; and (3) the new recovery test in `roster-sync.test.ts:1278-1293` passes unchanged against `$BASE` without verifying that the intermediate empty sync was held back or kept pre-outage sessions alive. Fix all three findings before opening the PR.

## Approach decisions

- Generalize `ChurchDirectory.hasTeamMembers(churchId)` to `hasSyncedMembers(churchId, kind: 'team' | 'small-group')` using the existing `memberships JOIN channels JOIN people WHERE m.church_id = ? AND c.kind = ? AND p.left_at IS NULL LIMIT 1` query, mirroring `SYNCED_KINDS` in `apps/server/src/church-directory.ts:3509`.
- Keep the early raw-empty Services short-circuit in `readAndApplyRoster` (to avoid wasted Groups/People HTTP calls), and add post-`toSyncedRoster` hold-back checks for both Services (`!synced.people.some((person) => person.serves)`) and Small Groups (when `groupTypes !== null`, `enabledTypes.some((type) => type.present)`, `(groupTypes.length === 0 || syncedTypeIds.length > 0)`, zero small-group memberships survive filtering, and `hasSyncedMembers(churchId, 'small-group')`), preserving admin-disabled Group types and individually deleted Group types when other Group types are still returned.

## Confirmed Issues

### 1. Empty Planning Center Groups responses are not held back, signing out every member of a Groups-only church and every Group-only member of a Services+Groups church — MEDIUM

- **Location:** `apps/server/src/roster-sync.ts:145-175` and `apps/server/src/church-directory.ts:1810-1823`
- **Attribution:** introduced (incomplete guard in `85496db` `phon#68 hold back a sync that finds no one on any Services team`). `git show de61bd6:apps/server/src/roster-sync.ts` confirms `$BASE` had no empty-roster hold-back for either Services or Groups; `git log --oneline --reverse -S'hasTeamMembers' de61bd6..HEAD` shows `85496db` added the guard for Services teams (`c.kind = 'team'`) only, leaving the symmetric Small Groups roster path unguarded contrary to `whole-surface-of-a-change` and `phon#68`'s Done-when ("A sync whose roster would shrink to nothing is held back, not applied").
- **Real-world trigger:** Planning Center scopes API access per product (`Services`, `Groups`, `People`) and per Group Type (`Group Type Manager`). Two real operator paths hit this: (1) a church with no Services teams and enabled Small Groups sync whose sync account loses Groups access and receives `{ "data": [] }` from `/groups/v2/group_types` or `/groups/v2/group_types/:id/groups`, wiping every ordinary member in the church so only admins and chat admins remain; (2) a church with both Services teams and enabled Small Groups whose sync account keeps Services access but loses Groups access and receives `{ "data": [] }`, wiping every Group-only member, closing their live sockets, and flipping `group_types.present = 0` (which also disarms the existing 403 guard at `roster-sync.ts:161` on later ticks). Touches auth/sessions on a real operator path; rated MEDIUM (high consequence × low-to-moderate attainability).

**Evidence** — `apps/server/src/church-directory.ts:1809-1823` and `apps/server/src/roster-sync.ts:142-175`:

```ts
  hasTeamMembers(churchId: string): boolean {
    if (!this.tablesExist()) return false
    return (
      this.ctx.storage.sql
        .exec(
          `SELECT 1 FROM memberships m
           JOIN channels c ON c.church_id = m.church_id AND c.channel_id = m.channel_id
           JOIN people p ON p.church_id = m.church_id AND p.person_id = m.person_id
           WHERE m.church_id = ? AND c.kind = 'team' AND p.left_at IS NULL LIMIT 1`,
          churchId,
        )
        .toArray().length > 0
    )
  }
```

```ts
  const roster = await readRoster(accessToken)
  if (roster.people.length === 0 && (await directory.hasTeamMembers(churchId))) {
    console.error(
      `Roster sync for ${churchId} held back: Planning Center listed no one on any Services team, and the last sync did. Nothing changed; the next tick tries again`,
    )
    return
  }
  const enabledTypes = await directory.enabledGroupTypes(churchId)
  ...
  const synced = toSyncedRoster(roster, groupTypes, groups, profiles)
  const holders = await unlistedRoleHolders(directory, churchId, accessToken, synced)
  await directory.applyRoster(churchId, { ... })
```

**Failure mode** — When a church has synced Small Groups (`c.kind = 'small-group'`), an empty Groups API answer (`{ data: [] }` for `/groups/v2/group_types`, `/groups/v2/group_types/:id/groups`, or `/groups/v2/groups/:id/memberships`) does not throw, so the `catch` guard at `roster-sync.ts:157-164` does not run. At a Groups-only church `hasTeamMembers` is `false`; at a Services+Groups church `roster.people.length > 0`. In both cases `applyRoster` runs with no small-group memberships, marking all affected ordinary members `left_at`, returning `401` on `/me`, and closing their live sockets. Proved by `docs/reviews/phon-68/repro/f1-small-groups-empty.test.ts` (3/3 cases failed on HEAD with `{ heldLogs: 0, meStatus: 401 }` instead of `{ heldLogs: 1, meStatus: 200 }`).

**Recommended fix** — Parameterize `hasTeamMembers` into `hasSyncedMembers(churchId, kind: 'team' | 'small-group')` in `apps/server/src/church-directory.ts` and hold back the sync after `toSyncedRoster` when an enabled, previously present Group type yields zero synced small-group memberships while the church had current small-group members (and Planning Center either returned zero Group types or still listed at least one enabled Group type).

```diff
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
@@ -1806,16 +1806,17 @@ export class ChurchDirectory extends DurableObject<Env> {
       .map((row) => row.person_id)
   }
 
-  /** Whether the latest applied sync found anyone on a Services team who is still current. */
-  hasTeamMembers(churchId: string): boolean {
+  /** Whether the latest applied sync found anyone in a channel of this kind who is still current. */
+  hasSyncedMembers(churchId: string, kind: 'team' | 'small-group'): boolean {
     if (!this.tablesExist()) return false
     return (
       this.ctx.storage.sql
         .exec(
           `SELECT 1 FROM memberships m
            JOIN channels c ON c.church_id = m.church_id AND c.channel_id = m.channel_id
            JOIN people p ON p.church_id = m.church_id AND p.person_id = m.person_id
-           WHERE m.church_id = ? AND c.kind = 'team' AND p.left_at IS NULL LIMIT 1`,
+           WHERE m.church_id = ? AND c.kind = ? AND p.left_at IS NULL LIMIT 1`,
           churchId,
+          kind,
         )
         .toArray().length > 0
     )
--- a/apps/server/src/roster-sync.ts
+++ b/apps/server/src/roster-sync.ts
@@ -142,7 +142,7 @@ async function readAndApplyRoster(
   const roster = await readRoster(accessToken)
   // An account that lost its Services access can read empty lists rather than an error, and
   // applying them would sign out every member. A church whose teams really emptied is held too.
-  if (roster.people.length === 0 && (await directory.hasTeamMembers(churchId))) {
+  if (roster.people.length === 0 && (await directory.hasSyncedMembers(churchId, 'team'))) {
     console.error(
       `Roster sync for ${churchId} held back: Planning Center listed no one on any Services team, and the last sync did. Nothing changed; the next tick tries again`,
     )
@@ -162,15 +162,28 @@ async function readAndApplyRoster(
     console.error(`Reading ${churchId}'s Group types failed; applying Services alone`, error)
     groupTypes = null
   }
-  const groups =
+  const syncedTypeIds =
     groupTypes === null
       ? []
-      : await readGroups(
-          accessToken,
-          groupTypes.map((type) => type.groupTypeId).filter((id) => enabled.has(id)),
-        )
+      : groupTypes.map((type) => type.groupTypeId).filter((id) => enabled.has(id))
+  const groups = groupTypes === null ? [] : await readGroups(accessToken, syncedTypeIds)
   const profiles = await readProfiles(accessToken, groupOnlyPeople(roster, groups))
   const synced = toSyncedRoster(roster, groupTypes, groups, profiles)
+  const smallGroupIds = new Set(groups.map((group) => smallGroupChannelId(group.groupId)))
+  if (
+    groupTypes !== null &&
+    enabledTypes.some((type) => type.present) &&
+    (groupTypes.length === 0 || syncedTypeIds.length > 0) &&
+    !synced.memberships.some((membership) => smallGroupIds.has(membership.channelId)) &&
+    (await directory.hasSyncedMembers(churchId, 'small-group'))
+  ) {
+    console.error(
+      `Roster sync for ${churchId} held back: Planning Center listed no one in any synced Group, and the last sync did. Nothing changed; the next tick tries again`,
+    )
+    return
+  }
   const holders = await unlistedRoleHolders(directory, churchId, accessToken, synced)
   await directory.applyRoster(churchId, {
```

**Remediation brief**

- **Design intent:** `readAndApplyRoster` pulls ordinary members from two independent Planning Center products: Services (`c.kind = 'team'`) and enabled Small Groups (`c.kind = 'small-group'`). Either product can lose permission independently and answer empty lists instead of 403. Holding back an empty Groups sync must protect both Groups-only churches and Services+Groups churches while preserving intentional Group removals: an admin turning off all Group types (`enabledTypes` empty), a church deleting an enabled Group type while Planning Center still lists other Group types (`groupTypes.length > 0 && syncedTypeIds.length === 0`), and a `readGroupTypes` 403 when no enabled type was present (`groupTypes === null`). If `directory.hasSyncedMembers` throws, the error propagates to `syncAllChurches` and fails closed without calling `applyRoster`.
- **Full surface:**
  - `apps/server/src/church-directory.ts:1809-1823` (replace `hasTeamMembers` with `hasSyncedMembers(churchId, kind: 'team' | 'small-group')`).
  - `apps/server/src/roster-sync.ts:79-82` (`syncChurch` JSDoc), `:145` (update caller to `hasSyncedMembers(churchId, 'team')`), and `:165-175` (extract `syncedTypeIds` and add the post-`toSyncedRoster` Groups hold-back check).
  - `README.md:196` (step 6 of "What a sync does": note that an empty synced Groups read when the church had synced Group members is held back too).
  - `apps/server/test/small-group-sync.test.ts` (add regression tests covering empty `/groups/v2/group_types` and empty groups at both a Groups-only church and a Services+Groups church, plus recovery once Groups returns people again; fold the cases from `docs/reviews/phon-68/repro/f1-small-groups-empty.test.ts`).
- **Must preserve:**
  - Turning off an enabled Group type still removes its small-group memberships (`apps/server/test/small-group-sync.test.ts:443`).
  - Deleting an enabled Group type in Planning Center while another Group type still exists still applies and marks that type `present = 0` (`apps/server/test/small-group-sync.test.ts:557`).
  - Failed `readGroupTypes` (403) with no present enabled type still applies Services alone (`apps/server/test/small-group-sync.test.ts:525`, `:557`), and with a present enabled type still throws and preserves Group channels (`apps/server/test/small-group-sync.test.ts:544`).
  - Ordinary departures from a Group still apply (`apps/server/test/small-group-sync.test.ts:406`).
  - A fresh church whose enabled Group type has never synced any members still applies cleanly.
  - All 46 Vitest files (929 tests) and 16 `node --test` tests in `pnpm --filter @phon/server test`, plus `pnpm typecheck`, `pnpm lint`, and `pnpm check:private`.
- **Do not touch:** Do not remove the early `roster.people.length === 0` check before `readGroupTypes` (it avoids unnecessary Groups/People HTTP requests when Services is empty) and do not remove the fresh-church test at `apps/server/test/roster-sync.test.ts:1264-1276` (Dismissed below).
- **Proof:**
  - Red now (3/3 failed), must pass green after the fix:
    `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f1-small-groups-empty.test.ts`
  - Full verification:
    `pnpm --filter @phon/server test && pnpm typecheck && pnpm lint && pnpm check:private --range origin/main..HEAD`

### 2. Services roster containing only under-13 or child-marked people bypasses `roster.people.length === 0` and shrinks the applied Services roster to nothing — MEDIUM

- **Location:** `apps/server/src/roster-sync.ts:145` and `apps/server/src/roster-sync.ts:172-175`
- **Attribution:** introduced (incomplete guard in `85496db` `phon#68 hold back a sync that finds no one on any Services team`). `git show de61bd6:apps/server/src/roster-sync.ts` shows `$BASE` had no empty-roster check; `85496db` checked raw `roster.people.length === 0` before `toSyncedRoster` filters out under-13 and `child: true` people, so `applyRoster` still receives zero serving people.
- **Real-world trigger:** Planning Center Services permissions can be scoped per Service Type (e.g., Kids Ministry vs Weekend Service). If the sync account loses access to adult Service Types while retaining access to a team whose only listed person is under 13 (or if a church's Services teams list only under-13 people after a permission/roster change), `readRoster` returns `roster.people.length > 0`, bypassing line 145, and `toSyncedRoster` drops them so `applyRoster` signs out every adult member. Low attainability, but touches auth/sessions on a real operator/data path (never LOW per review policy); rated MEDIUM.

**Evidence** — `apps/server/src/roster-sync.ts:142-149` and `:384-391`:

```ts
  const roster = await readRoster(accessToken)
  if (roster.people.length === 0 && (await directory.hasTeamMembers(churchId))) {
    console.error(
      `Roster sync for ${churchId} held back: Planning Center listed no one on any Services team, and the last sync did. Nothing changed; the next tick tries again`,
    )
    return
  }
```

```ts
const people = [...everyone.values()].filter(
  (person) =>
    !children.has(person.personId) &&
    profiles.get(person.personId)?.child !== true &&
    ageGroup(person.birthdate, today) !== 'under-13',
)
```

**Failure mode** — `readRoster` keeps every non-archived person regardless of birthdate, while `toSyncedRoster` drops anyone under 13 or marked `child: true` by Groups. When all returned Services people are dropped by `toSyncedRoster`, `synced.people` has zero serving people (`synced.people.every((person) => !person.serves)`), yet line 145 did not fire because raw `roster.people.length > 0`. `applyRoster` then marks every previously synced adult Services member `left_at` and closes their live sockets. Proved by `docs/reviews/phon-68/repro/f2-under-13-only-services.test.ts` (failed on HEAD with `{ heldLogs: 0, meStatus: 401 }` instead of `{ heldLogs: 1, meStatus: 200 }`).

**Recommended fix** — Keep the early `roster.people.length === 0` fast-path before Groups reads, and add a post-`toSyncedRoster` Services check on `!synced.people.some((person) => person.serves)` alongside Finding 1's Groups check (using the same `hasSyncedMembers(churchId, 'team')`).

```diff
--- a/apps/server/src/roster-sync.ts
+++ b/apps/server/src/roster-sync.ts
@@ -171,6 +171,15 @@ async function readAndApplyRoster(
   const profiles = await readProfiles(accessToken, groupOnlyPeople(roster, groups))
   const synced = toSyncedRoster(roster, groupTypes, groups, profiles)
+  if (
+    !synced.people.some((person) => person.serves) &&
+    (await directory.hasSyncedMembers(churchId, 'team'))
+  ) {
+    console.error(
+      `Roster sync for ${churchId} held back: Planning Center listed no one on any Services team, and the last sync did. Nothing changed; the next tick tries again`,
+    )
+    return
+  }
   const holders = await unlistedRoleHolders(directory, churchId, accessToken, synced)
```

**Remediation brief**

- **Design intent:** `toSyncedRoster` sets `serves: true` exclusively for kept Services team members and `serves: false` for Group-only members (`apps/server/src/roster-sync.ts:366-383`), then filters out anyone under 13 or marked `child: true` (`:384-391`). Checking `!synced.people.some((person) => person.serves)` after `toSyncedRoster` guarantees the Services hold-back inspects the actual post-filter Services roster that `applyRoster` would apply, while keeping the raw `roster.people.length === 0` fast-path avoids extra Groups/People HTTP requests for plain empty Services responses. If `hasSyncedMembers` throws, `syncAllChurches` catches and fails closed.
- **Full surface:**
  - `apps/server/src/roster-sync.ts:171-175` (post-`toSyncedRoster` Services check, using `hasSyncedMembers(churchId, 'team')` from Finding 1 or `hasTeamMembers(churchId)` if applied independently).
  - `apps/server/test/roster-sync.test.ts:1215-1293` (add a test case for Services returning only an under-13 person at a church with adult team members; fold `docs/reviews/phon-68/repro/f2-under-13-only-services.test.ts`).
- **Must preserve:**
  - A church that has never had eligible team members (including a fresh church whose only listed team person is under 13) still applies cleanly because `hasSyncedMembers(churchId, 'team')` is `false`.
  - A Groups-only church still applies cleanly because `hasSyncedMembers(churchId, 'team')` is `false`.
  - Ordinary departures where at least one eligible person remains on a Services team still apply (`apps/server/test/age-rules.test.ts`, `apps/server/test/roster-sync.test.ts`, `apps/server/test/email-sign-in.test.ts`).
  - All 46 Vitest files and 16 `node --test` tests in `pnpm --filter @phon/server test`.
- **Do not touch:** Do not remove `ageGroup` or `children` filtering in `toSyncedRoster` (`apps/server/src/roster-sync.ts:384-391`).
- **Proof:**
  - Red now (1/1 failed), must pass green after the fix:
    `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts --root . f2-under-13-only-services.test.ts`
  - Full verification:
    `pnpm --filter @phon/server test && pnpm typecheck && pnpm lint && pnpm check:private --range origin/main..HEAD`

### 3. Recovery test in `roster-sync.test.ts` passes unchanged against `$BASE` without verifying that the empty sync was held back or kept pre-outage sessions alive — MEDIUM

- **Location:** `apps/server/test/roster-sync.test.ts:1278-1293`
- **Attribution:** introduced (`git log --oneline --reverse -S'is followed by an ordinary sync once Services lists the people again' de61bd6..HEAD` -> `85496db` `phon#68 hold back a sync that finds no one on any Services team`).
- **Real-world trigger:** Test-quality finding (`tests-can-go-red` / `tautology-audit`): a test that passes unchanged against `$BASE` proves nothing the branch introduced, and leaves untested the real recovery invariant that a held sync followed by recovery does not trigger `clearReturning` and revoke every surviving member's existing sessions. Rated MEDIUM per `tautology-audit.md`.

**Evidence** — `apps/server/test/roster-sync.test.ts:1278-1293`:

```ts
it('is followed by an ordinary sync once Services lists the people again', async () => {
  const { services, churchId } = await connectedChurch([
    { id: '11', name: 'Worship', members: [ana, bo, cy], leaders: [] },
  ])
  await runScheduled()
  for (const { id } of [ana, bo, cy]) services.removeMember('11', id)
  await loggedSync()

  services.addMember('11', ana)
  services.addMember('11', bo)
  const lines = await loggedSync()

  expect(lines).toEqual([])
  expect((await asMember(churchId, 'ana', '/me')).status).toBe(200)
  expect((await asMember(churchId, 'cy', '/me')).status).toBe(404)
})
```

**Failure mode** — The test discards the return value of the first `loggedSync()` (line 1284) and checks `ana` after recovery using `asMember` (`Authorization: Bearer test:${churchId}:ana`), which bypasses sessions completely. Against `$BASE` (`de61bd6`), the empty sync wipes `ana`, `bo`, and `cy` (`left_at = now`) and logs nothing, and the next sync re-adds `ana` and `bo` (`left_at = NULL`, calling `clearReturning` and wiping `ana`'s real sessions and devices) while leaving `cy` marked left — so `lines` is `[]`, `asMember(..., 'ana', '/me')` is `200`, and `asMember(..., 'cy', '/me')` is `404`. All three assertions pass unchanged on `$BASE`.

**Recommended fix** — Sign `ana` in before the empty sync, assert that the empty sync logged a held-back line, and assert after recovery that `ana`'s pre-outage session token still returns `200` on `/me` (which fails with `401` on `$BASE` because leaving and returning deletes sessions via `clearReturning`).

```diff
--- a/apps/server/test/roster-sync.test.ts
+++ b/apps/server/test/roster-sync.test.ts
@@ -1276,17 +1276,22 @@ describe('a sync that finds no one on any Services team', () => {
   })
 
   it('is followed by an ordinary sync once Services lists the people again', async () => {
-    const { services, churchId } = await connectedChurch([
+    const { planningCenter, organizationId, services, churchId } = await connectedChurch([
       { id: '11', name: 'Worship', members: [ana, bo, cy], leaders: [] },
     ])
     await runScheduled()
+    const run = await signIn(planningCenter, { organizationId, personId: 'ana' })
+    expect(run.session.status).toBe(200)
+    const { token } = JSON.parse(run.sessionBody) as SignInSession
     for (const { id } of [ana, bo, cy]) services.removeMember('11', id)
-    await loggedSync()
+    const held = await loggedSync()
+    expect(held.filter((line) => line.includes(churchId) && line.includes('held'))).toHaveLength(1)
 
     services.addMember('11', ana)
     services.addMember('11', bo)
     const lines = await loggedSync()
 
     expect(lines).toEqual([])
-    expect((await asMember(churchId, 'ana', '/me')).status).toBe(200)
+    expect((await asSession(token, '/me')).status).toBe(200)
     expect((await asMember(churchId, 'cy', '/me')).status).toBe(404)
   })
 })
```

**Remediation brief**

- **Design intent:** When an empty Services sync is held back and the next sync succeeds, surviving members never left the church, so `clearReturning` (`apps/server/src/church-directory.ts:1933`) must not run for them and their pre-outage session tokens must remain valid (`200` on `/me`), while genuinely departed members (`cy`) are removed (`404`). Asserting both the held-sync log line and `asSession(token, '/me') === 200` makes the test genuinely red against `$BASE` (`de61bd6`) and proves non-destructive recovery.
- **Full surface:**
  - `apps/server/test/roster-sync.test.ts:1278-1293`.
- **Must preserve:**
  - Still proves that recovery logs nothing (`expect(lines).toEqual([])`) and applies an ordinary departure (`cy` returns `404` on `/me`).
  - Keep this test (strengthen, do not delete).
- **Do not touch:** Do not delete `apps/server/test/roster-sync.test.ts:1264-1276` (the fresh-church test, Dismissed below).
- **Proof:**
  - Inspect against `$BASE` (`de61bd6`): on `$BASE`, the empty sync calls `applyRoster` with `people: []` (logging 0 lines and setting `ana`'s `left_at`), and the recovery sync runs `clearReturning` and deletes `ana`'s session (`asSession(token, '/me')` returns `401`).
  - Pass on HEAD after the edit:
    `pnpm --filter @phon/server exec vitest run test/roster-sync.test.ts`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/test/roster-sync.test.ts:1264-1276` (`is applied, and logs nothing, at a church that never had people on a team`) passing against `$BASE` — dismissed: by design it guards the negative branch of the new hold-back check (ensuring the guard does not over-block a fresh church, including the subtle `connectChurch` default `people.serves = 1` trap); removing `hasTeamMembers` or querying `people.serves` turns it red immediately. Do not delete or weaken it.
- `apps/server/src/church-directory.ts:1810-1823` using `memberships JOIN channels ... c.kind = 'team' AND p.left_at IS NULL` instead of `people.serves = 1` — dismissed: `people.serves` has `DEFAULT 1`, so `connectChurch` inserts a new church's first admin with `serves = 1` before any sync runs; querying `memberships` with `c.kind = 'team'` avoids false hold-backs on a newly connected church, and `p.left_at IS NULL` excludes anyone already removed by an under-13 `PUT /me/birthdate` write (`church-directory.ts:300`).
- `apps/server/src/church-directory.ts:1810-1823` counting teams with fewer than 3 members or leaders in `team-leads` — dismissed: `applyRoster` writes `memberships` rows for all synced team members regardless of the 3-person channel-opening threshold, and `readRoster` adds every team leader to `memberIds` (`roster-sync.ts:319`), so `c.kind = 'team'` covers both.
- `apps/server/src/roster-sync.ts:145` holding back when a church's Services teams genuinely empty out (including a single admin leaving a 1-person team) — dismissed: deliberate documented trade-off ("A church whose teams really emptied is held too"), unavoidable without distinguishing an empty church from lost Services permissions.
- `apps/server/src/roster-sync.ts:89-97` `finally` cleanup (`closeLostSockets`, `pruneEmailSignIn`, `pruneSessions`) and `syncAllChurches` loop isolation when one church's sync is held back — dismissed: `readAndApplyRoster` returns cleanly without throwing, so other churches sync normally, pending evictions from prior syncs still retry, expired sessions/codes still sweep, and a refreshed sync token pair stored by `syncAccessToken` is preserved.
- `apps/server/test/email-sign-in.test.ts:32-33,205,688` adding `ben` alongside `ada` — dismissed: `syncedChurch()` defaulted to a 1-person team `[ada]`, so removing `ada` emptied the team and rightly triggered the new guard; adding `ben` keeps both tests testing an ordinary departure.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `apps/server/src/roster-sync.ts:147` logs `"and the last sync did"`; when several ticks in a row are held back, `"and the last applied sync did"` is slightly more precise (non-behavioural).

## Test quality

Tests added: 4 test cases in `apps/server/test/roster-sync.test.ts:1215-1293` (1 two-case `it.each` plus 2 `it` blocks) and 2 existing tests updated in `apps/server/test/email-sign-in.test.ts:205,688` · green against `$BASE` (assert nothing new): not executed (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers; reading `git show de61bd6:apps/server/src/roster-sync.ts` confirms the 2 `it.each` cases fail at `$BASE`, the fresh-church test at `:1264` is a legitimate negative-branch guard, and the recovery test at `:1278` passes unchanged at `$BASE` and should be strengthened per Finding 3) · removal tests: 0 · tautology shapes found: 0 · missing regression coverage: empty Small Groups responses at Groups-only and Services+Groups churches (Finding 1) and Services returning only under-13 people (Finding 2).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/server test` all pass cleanly on HEAD.
- **Commit hygiene:** working tree had 0 uncommitted changes at review start (`15a484c` / `85496db`); author and committer use a GitHub noreply address. Remediate Findings 1, 2, and 3 (folding the repro cases into `apps/server/test/small-group-sync.test.ts` and `apps/server/test/roster-sync.test.ts`), then commit the review doc (`phon#68 pre-PR review 1`) if keeping it on the branch.
- **Likely reviewer asks:** confirm that empty Planning Center Groups responses (both Groups-only churches and Services+Groups churches) and post-age-filter empty Services rosters are held back without regressing intentional Group-type disable or deletion (`small-group-sync.test.ts:443,557`).

## Verdict

**Not ready to open a PR.** Gate: fix Findings 1, 2, and 3 (all MEDIUM) so empty Small Groups reads and post-age-filter empty Services reads are held back and logged alongside raw empty Services reads, and strengthen the recovery test in `apps/server/test/roster-sync.test.ts:1278-1293` so it proves the empty sync was held back and preserved pre-outage sessions; then re-run `pnpm --filter @phon/server test`, `pnpm typecheck`, `pnpm lint`, and `pnpm check:private --range origin/main..HEAD`.

## Remediation (2026-12-27)

| Finding    | Commit                                                        | Proof                                                                 | Comments added            | Verify verdict      |
| ---------- | ------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------- | ------------------- |
| 2 (MEDIUM) | `60c0189` hold the teams when no one on them may be in Phon   | red to green: two cases in `roster-sync.test.ts` and repro f2         | 2 new, 3 existing updated | proved by execution |
| 1 (MEDIUM) | `803e35c` hold the synced Groups when none of them has anyone | red to green: six cases in `small-group-sync.test.ts` and repro f1    | 7 new, 4 existing updated | proved by execution |
| 3 (MEDIUM) | `7db8da7` prove a held sync keeps a member signed in          | the test fails on the source of `main` (`de61bd6`) and passes on HEAD | 1 new                     | proved by execution |

The fix differs from the recommended one in where it holds. The recommended checks return before `applyRoster`, so they hold back the whole sync. Three things would then go wrong:

- Someone the sync finds is under 13 stays in Phon for as long as the rest of the teams read empty.
- A church whose only Group ends has its Services changes held back too, with nothing in the app to say so.
- An admin who turns a Group type off while another type that is on has no one yet never sees it take effect, since the check cannot tell the two types' people apart.

The check now sits in `applyRoster`, in its transaction, and holds only the teams or only the Groups. `group_types.sync_enabled` holds 2 for a type turned off since the last sync applied it. That is a new value in an existing column, with no change of schema, and a version from before reads it as off.
