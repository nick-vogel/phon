# Pre-PR review: phon#68 hold back empty roster sync (adversarial)

**Branch:** `phon-68-empty-roster` vs `origin/main` (merge-base `de61bd6`, `Merge pull request #142 from nick-vogel/phon-67-role-holders-birthdate`)
**Reviewed at:** HEAD `30dc3d0` (`phon#68 pre-PR review 2`) + 0 uncommitted files, 11 files total (6 code/doc/test files + 5 prior review files), +1081 / −29
**Reviewed against:** `nick-vogel/phon#68`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                                            | Method                                                                                | Result                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Branch baseline (`@phon/server` typecheck + full test suite)                                                                     | `pnpm --filter @phon/server typecheck && pnpm --filter @phon/server test`             | Passed (46 vitest files / 940 tests, 6 node suites / 16 tests)                                                                            |
| Attack 1: turn off one Group type (Classes) while Groups is held on `/groups` and another type (Small Groups) stays on           | Executed repro `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts` (case 1) | **Broke** — Small Groups member `cy` signed out (`401`), hold dropped with no log (Finding 1)                                             |
| Attack 2: toggle a never-synced Group type on then off before an empty `/memberships` read on an enabled type                    | Executed repro `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts` (case 2) | **Broke** — Small Groups member `cy` signed out (`401`), hold dropped with no log (Finding 1)                                             |
| Attack 3: turn off one Group type (Classes) while `/group_types` returns empty and another type (Small Groups) stays on          | Executed repro `docs/reviews/phon-68/repro/a2-turned-off-group-type-held.test.ts`     | **Broke** — turned-off Classes member `hal` stays signed in (`200`) and dual member `bo` keeps `group-311` (Finding 2)                    |
| Attack 4: delete one enabled Group type in Planning Center on a tick where another enabled type returns empty `/groups`          | Executed repro `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts` (case 3) | **Broke** — surviving Small Groups member `cy` signed out (`401`), hold dropped with no log (Finding 1)                                   |
| Attack 5: disable one of two enabled Group types mid-sync during an empty `/groups` read, then run the next tick                 | Executed repro `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts` (case 4) | **Broke** — next tick drops the hold on Small Groups and signs out `cy` (`401`) (Finding 1)                                               |
| Attack 6: held Services team leader also in a synced Group with a different Groups name                                          | Executed vitest probe against branch head                                             | **Held** — keeps Services name, `serves = 1`, `team-11`, `team-leads`, `teamAnnouncement`, and `group-301`                                |
| Attack 7: inactive admin leader on a 3-person held Services team leaves while `/services/v2/teams` is empty                      | Executed vitest probe against branch head                                             | **Held** — inactive admin leaves (`404`, socket `4403`), remaining 2 members lose `team-11` (`4403`) while keeping `general`              |
| Attack 8: both `/services/v2/teams` and `/groups/v2/group_types` return empty on the same tick                                   | Executed vitest probe against branch head                                             | **Held** — both teams and Groups held, both log lines emitted, `group_types` kept visible (`present = 1`), sessions and sockets stay open |
| Attack 9: dual team+Group member removed from Group while Services returns empty                                                 | Executed vitest probe against branch head                                             | **Held** — loses `group-301` (`4403`) while keeping `team-11` and `general`                                                               |
| Attack 10: 2-person team and 2-person Group (below channel minimum of 3) when Services and Groups return empty                   | Executed vitest probe against branch head                                             | **Held** — both members stay signed in (`200`) and both holds log                                                                         |
| Attack 11: `403` on `/groups/v2/group_types` on the tick immediately after an empty `/group_types` held sync                     | Executed vitest probe against branch head                                             | **Held** — `present = 1` preserved on the held tick caused the `403` tick to abort and keep Groups held                                   |
| Attack 12: idempotent `PUT /group-types/:id/sync { enabled: false }` on an already-off Group type before an empty `/groups` read | Executed vitest probe against branch head                                             | **Held** — `sync_enabled = 0` stayed `0` (not `TURNED_OFF`), so the enabled type stayed held                                              |

**Overall:** The Services team hold holds up across every edge, dual-membership, leadership, age-rule, and combined-outage case tested. The Groups hold breaks whenever a church has more than one Group type because `ChurchDirectory` does not record which `group_type_id` each `small-group` channel belongs to, and instead uses a church-wide `TURNED_OFF` sentinel and church-wide `lastSynced` query. Both breaks touch session/access state (signing out members of a still-enabled Group type, or leaving members of a turned-off Group type signed in) and should be fixed together before merge.

## Confirmed Issues

### 1. Turning off, toggling, or deleting one Group type drops the Groups hold on another still-enabled Group type — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:1041-1049`, `apps/server/src/church-directory.ts:2315-2343`
- **Attribution:** introduced by this branch — `git show de61bd6:apps/server/src/church-directory.ts` contains none of `lostItsGroups`, `TURNED_OFF`, or `groupTypesTurnedOff`; all three were introduced in `803e35c` (`phon#68 pre-PR review 1 finding 1: hold the synced Groups when none of them has anyone`).
- **Real-world trigger:** A church enables two Group types ("Small Groups" and "Classes"). When Planning Center Groups stops returning groups or memberships (while still listing `group_types`), Phon holds Groups and logs the warning. An admin opens Group sync settings and turns off "Classes" while leaving "Small Groups" on (the exact operator action the README directs when releasing a Group type); on the next 15-minute tick, every member of "Small Groups" is silently signed out (`401`) and evicted from their channels with no log entry. The same wipeout happens if an admin accidentally toggles a never-synced Group type on and immediately back off before a tick whose `/groups` or `/memberships` read returns empty, or if one enabled Group type is deleted in Planning Center on the same tick another enabled type returns empty groups.

**Evidence** — `apps/server/src/church-directory.ts:2321-2331` and `apps/server/src/church-directory.ts:1041-1049`:

```ts
    const read = new Set(roster.enabledGroupTypes)
    const wereListed = this.enabledGroupTypes(churchId).filter(
      (type) => type.present && read.has(type.groupTypeId),
    )
    if (wereListed.length === 0) return false
    if (roster.groupTypes.length === 0) return true
    const listed = new Set(roster.groupTypes.map((type) => type.groupTypeId))
    return (
      wereListed.every((type) => listed.has(type.groupTypeId)) &&
      this.groupTypesTurnedOff(churchId).every((groupTypeId) => read.has(groupTypeId))
    )
```
```ts
sql.exec(
  `UPDATE group_types SET sync_enabled = ?
       WHERE church_id = ? AND group_type_id = ? AND (? OR sync_enabled = 1)`,
  enabled ? 1 : TURNED_OFF,
  identity.churchId,
  groupTypeId,
  enabled ? 1 : 0,
)
```

**Failure mode** — When `roster.groupTypes` is non-empty and no synced Group returns members, `lostItsGroups` requires that _no_ Group type in the church is marked `TURNED_OFF` (`sync_enabled = 2`) without having been read, and that _every_ enabled type is still in `roster.groupTypes`. Turning off type `22` (even one that was toggled `0 → 1 → 2` without ever syncing) puts `'22'` in `groupTypesTurnedOff` while omitting `'22'` from `roster.enabledGroupTypes`, making `lostItsGroups` return `false`. `applyRoster` then clears `heldGroups`, deletes every `small-group` membership including type `21`'s, marks Group-only members of type `21` as `left_at` (invalidating their sessions with `401` and closing sockets with `4403`), and logs no hold warning. Proved in all four cases of `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts` (all four failed with `expected 401 to be 200`).

**Recommended fix** — Record each `small-group` channel's `group_type_id` in a `group_channels` table populated during `applyRoster`, scope the Groups hold to memberships of channels belonging to still-enabled, still-expected Group types, and remove the `TURNED_OFF` sentinel (this also closes Finding 2):

```diff
--- a/apps/server/src/small-groups.ts
+++ b/apps/server/src/small-groups.ts
@@ -21,6 +21,7 @@ export interface SyncedGroupType {
  */
 export interface SyncedGroup {
   groupId: string
+  groupTypeId: string
   name: string
   members: Array<{ personId: string; name: string; child: boolean }>
 }
@@ -68,6 +69,7 @@ export async function readGroups(
       }
       groups.push({
         groupId: group.id,
+        groupTypeId,
         name: String(group.attributes?.name ?? group.id),
         members: [...members].map(([personId, member]) => ({ personId, ...member })),
       })
--- a/apps/server/src/roster-sync.ts
+++ b/apps/server/src/roster-sync.ts
@@ -413,6 +413,7 @@ function toSyncedRoster(
       ...groups.map((group) => ({
         channelId: smallGroupChannelId(group.groupId),
         name: group.name,
         kind: 'small-group' as const,
         keepName: false,
+        groupTypeId: group.groupTypeId,
       })),
       ...CHURCH_WIDE.map((channel) => ({ ...channel, keepName: true })),
     ],
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
@@ -1039,12 +1039,10 @@ export class ChurchDirectory extends DurableObject<Env> {
     if (!known) return 'not-found'
     sql.exec(
-      `UPDATE group_types SET sync_enabled = ?
-       WHERE church_id = ? AND group_type_id = ? AND (? OR sync_enabled = 1)`,
-      enabled ? 1 : TURNED_OFF,
+      'UPDATE group_types SET sync_enabled = ? WHERE church_id = ? AND group_type_id = ?',
+      enabled ? 1 : 0,
       identity.churchId,
       groupTypeId,
-      enabled ? 1 : 0,
     )
     return 'set'
   }
@@ -2108,9 +2106,10 @@ export class ChurchDirectory extends DurableObject<Env> {
       const heldTeams = roster.people.some((person) => person.serves)
         ? new Set<string>()
         : this.lastSynced(churchId, 'team', roster)
-      const heldGroups = this.lostItsGroups(churchId, roster)
-        ? this.lastSynced(churchId, 'small-group', roster)
-        : new Set<string>()
+      const heldGroupMemberships = this.heldGroupMemberships(churchId, roster)
+      const heldGroups = new Set(
+        [...heldGroupMemberships].map((pair) => pair.split('\n')[1] as string),
+      )
@@ -2203,19 +2202,6 @@ export class ChurchDirectory extends DurableObject<Env> {
         }
       }
 
-      // A type turned off before this sync read the Groups has now lost its members.
-      if (heldGroups.size === 0) {
-        const read = new Set(roster.enabledGroupTypes)
-        for (const groupTypeId of this.groupTypesTurnedOff(churchId)) {
-          if (read.has(groupTypeId)) continue
-          sql.exec(
-            'UPDATE group_types SET sync_enabled = 0 WHERE church_id = ? AND group_type_id = ?',
-            churchId,
-            groupTypeId,
-          )
-        }
-      }
-
       for (const channel of roster.channels) {
         sql.exec(
           `INSERT INTO channels (church_id, channel_id, name, kind) VALUES (?, ?, ?, ?)
@@ -2227,6 +2213,15 @@ export class ChurchDirectory extends DurableObject<Env> {
           channel.name,
           channel.kind,
         )
+        if (channel.groupTypeId !== undefined) {
+          sql.exec(
+            `INSERT INTO group_channels (church_id, channel_id, group_type_id) VALUES (?, ?, ?)
+             ON CONFLICT (church_id, channel_id) DO UPDATE SET group_type_id = excluded.group_type_id`,
+            churchId,
+            channel.channelId,
+            channel.groupTypeId,
+          )
+        }
       }
@@ -2239,8 +2234,13 @@ export class ChurchDirectory extends DurableObject<Env> {
         )
         .toArray()) {
-        const held = row.kind === 'small-group' ? heldGroups : heldTeams
-        if (held.has(row.person_id)) continue
+        if (
+          row.kind === 'small-group'
+            ? heldGroupMemberships.has(`${row.channel_id}\n${row.person_id}`)
+            : heldTeams.has(row.person_id)
+        ) {
+          continue
+        }
@@ -2315,35 +2315,43 @@ export class ChurchDirectory extends DurableObject<Env> {
-  private lostItsGroups(churchId: string, roster: SyncedRoster): boolean {
-    if (roster.groupTypes === null) return false
+  private heldGroupMemberships(churchId: string, roster: SyncedRoster): Set<string> {
+    if (roster.groupTypes === null) return new Set()
     const groups = new Set(
       roster.channels.filter((c) => c.kind === 'small-group').map((c) => c.channelId),
     )
-    if (roster.memberships.some((membership) => groups.has(membership.channelId))) return false
+    if (roster.memberships.some((membership) => groups.has(membership.channelId))) {
+      return new Set()
+    }
     const read = new Set(roster.enabledGroupTypes)
-    const wereListed = this.enabledGroupTypes(churchId).filter(
-      (type) => type.present && read.has(type.groupTypeId),
-    )
-    if (wereListed.length === 0) return false
-    if (roster.groupTypes.length === 0) return true
     const listed = new Set(roster.groupTypes.map((type) => type.groupTypeId))
-    return (
-      wereListed.every((type) => listed.has(type.groupTypeId)) &&
-      this.groupTypesTurnedOff(churchId).every((groupTypeId) => read.has(groupTypeId))
+    const heldTypes = new Set(
+      this.enabledGroupTypes(churchId)
+        .filter(
+          (type) =>
+            type.present &&
+            read.has(type.groupTypeId) &&
+            (roster.groupTypes!.length === 0 || listed.has(type.groupTypeId)),
+        )
+        .map((type) => type.groupTypeId),
     )
-  }
-
-  private groupTypesTurnedOff(churchId: string): string[] {
-    return this.ctx.storage.sql
-      .exec<{ group_type_id: string }>(
-        'SELECT group_type_id FROM group_types WHERE church_id = ? AND sync_enabled = ?',
-        churchId,
-        TURNED_OFF,
-      )
-      .toArray()
-      .map((row) => row.group_type_id)
+    if (heldTypes.size === 0) return new Set()
+    const without = new Set([...roster.dropped, ...(roster.departed ?? [])])
+    return new Set(
+      this.ctx.storage.sql
+        .exec<{ channel_id: string; person_id: string; group_type_id: string | null }>(
+          `SELECT m.channel_id, m.person_id, gc.group_type_id FROM memberships m
+           JOIN channels c ON c.church_id = m.church_id AND c.channel_id = m.channel_id
+           JOIN people p ON p.church_id = m.church_id AND p.person_id = m.person_id
+           LEFT JOIN group_channels gc
+             ON gc.church_id = m.church_id AND gc.channel_id = m.channel_id
+           WHERE m.church_id = ? AND c.kind = 'small-group' AND p.left_at IS NULL`,
+          churchId,
+        )
+        .toArray()
+        .filter(
+          (row) =>
+            !without.has(row.person_id) &&
+            (row.group_type_id === null || heldTypes.has(row.group_type_id)),
+        )
+        .map((row) => `${row.channel_id}\n${row.person_id}`),
+    )
   }
@@ -3197,6 +3205,12 @@ export class ChurchDirectory extends DurableObject<Env> {
         PRIMARY KEY (church_id, group_type_id)
       );
+      CREATE TABLE IF NOT EXISTS group_channels (
+        church_id TEXT NOT NULL,
+        channel_id TEXT NOT NULL,
+        group_type_id TEXT NOT NULL,
+        PRIMARY KEY (church_id, channel_id)
+      );
@@ -3597,11 +3611,5 @@ function summary(
   return channel
 }
 
-const TURNED_OFF = 2
-
 const SYNCED_KINDS: ChannelKind[] = ['team', 'team-leads', 'small-group']
@@ -3700,7 +3708,7 @@ export interface SyncedRoster {
   enabledGroupTypes?: string[]
-  channels: Array<{ channelId: string; name: string; kind: ChannelKind; keepName: boolean }>
+  channels: Array<{ channelId: string; name: string; kind: ChannelKind; keepName: boolean; groupTypeId?: string }>
```

**Remediation brief**

- **Design intent:** Each synced `small-group` channel belongs to one Planning Center Group type, and `readGroups` already reads Groups grouped by `groupTypeId`. Recording `(church_id, channel_id, group_type_id)` in a new `group_channels` table (following `ChurchDirectory`'s `CREATE TABLE IF NOT EXISTS` migration convention, never `ALTER TABLE`) lets `applyRoster` decide per Group type which `small-group` memberships to hold when a sync finds zero people across all synced Groups: hold only memberships whose channel belongs to a Group type that is still enabled (`sync_enabled = 1`), was present last sync, was read by this sync (`enabledGroupTypes`), and is still listed in `roster.groupTypes` (or `roster.groupTypes` is empty). `TURNED_OFF = 2` and `groupTypesTurnedOff` are intentionally dropped because channel-to-type ownership makes the sentinel unnecessary. For an existing Durable Object upgrading before its first post-deploy healthy sync populates `group_channels`, `LEFT JOIN group_channels` yields `group_type_id IS NULL`, which falls back to holding while `heldTypes.size > 0` for that single transition tick.
- **Full surface:** `apps/server/src/small-groups.ts:22-26` (`SyncedGroup`), `apps/server/src/small-groups.ts:69-74` (`readGroups`), `apps/server/src/roster-sync.ts:413-419` (`toSyncedRoster`), `apps/server/src/church-directory.ts:1027-1051` (`setGroupTypeSync`), `apps/server/src/church-directory.ts:2103-2343` (`applyRoster`, `lostItsGroups`, `groupTypesTurnedOff`), `apps/server/src/church-directory.ts:3189-3200` (`createTables`), `apps/server/src/church-directory.ts:3597-3602` (`TURNED_OFF`), `apps/server/src/church-directory.ts:3700-3705` (`SyncedRoster`). Also update `apps/server/src/church-directory.ts` JSDoc on `setGroupTypeSync` and `applyRoster` to match.
- **Must preserve:**
  - `apps/server/test/small-group-sync.test.ts` (all 33 tests, including "holds no one of a Group type turned off by an admin / deleted in Planning Center, though the type still on has no one" and "lets go of them once an admin turns the Group type off").
  - `apps/server/test/roster-sync.test.ts` (all 57 tests) and `apps/server/test/email-sign-in.test.ts`.
  - Direct `applyRoster` test callers (`channel-preview.test.ts`, `moderation.test.ts`, `name-order.test.ts`, `oversight.test.ts`, `push.test.ts`, `youth-access.test.ts`) omit `groupTypeId` and `enabledGroupTypes`; both stay optional on `SyncedRoster`.
  - Church-wide gate stays intact: when at least one synced Group returns a member, no Group type is held (matching `README.md`: "when step 3 finds no one in any of them").
  - Dropped (`under-13` / `child`) and departed role holders are still excluded from `heldGroupMemberships` and `heldGroups`.
  - When `roster.groupTypes` is `[]` and `heldGroups.size > 0`, `group_types.present` stays `1` so admins can still see and turn off the remaining held type(s).
- **Do not touch:** Services team hold (`heldTeams`, `lastSynced`, `team_leaders` preservation) and `readAndApplyRoster` error handling on `readGroupTypes` (Attacks 6–11 held; see Reviewed and Dismissed).
- **Proof:**
  `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts a1-group-type-hold-wiped.test.ts`
  (Currently fails 4/4 with `expected 401 to be 200`; must pass 4/4 after the fix.)

### 2. Turning off one Group type while `/group_types` returns empty keeps that type's members signed in when another Group type stays on — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:2111-2113`, `apps/server/src/church-directory.ts:2242-2243`, `apps/server/src/church-directory.ts:2349-2369`
- **Attribution:** introduced by this branch — `lastSynced` and `heldGroups` were introduced in `803e35c` (`phon#68 pre-PR review 1 finding 1: hold the synced Groups when none of them has anyone`), absent at `de61bd6`.
- **Real-world trigger:** A church enables two Group types ("Small Groups" and "Classes"). The sync account loses access to Planning Center Groups so `GET /groups/v2/group_types` returns `[]`, and Phon holds Groups. An admin turns off "Classes" (leaving "Small Groups" on) expecting "Classes" members to lose access. On every subsequent tick while `/group_types` returns empty, every "Classes"-only member remains signed in (`200`), keeps their live WebSocket open on `group-311`, and every dual-Group member retains access to `group-311` until the admin also turns off "Small Groups" or Groups access is restored.

**Evidence** — `apps/server/src/church-directory.ts:2111-2113` and `apps/server/src/church-directory.ts:2242-2243`:

```ts
const heldGroups = this.lostItsGroups(churchId, roster)
  ? this.lastSynced(churchId, 'small-group', roster)
  : new Set<string>()
```
```ts
        const held = row.kind === 'small-group' ? heldGroups : heldTeams
        if (held.has(row.person_id)) continue
```

**Failure mode** — When type `21` is still enabled (`wereListed = ['21']`) and `roster.groupTypes` is `[]`, `lostItsGroups` returns `true`, and `lastSynced(churchId, 'small-group', roster)` loads every current person in _any_ `small-group` channel across the whole church — including type `22`, which the admin turned off. In the memberships loop, `heldGroups.has(row.person_id)` also skips deleting `group-311` for any member who belongs to both `group-301` and `group-311`. Proved in `docs/reviews/phon-68/repro/a2-turned-off-group-type-held.test.ts` (failed with `expected 200 to be 401` on `hal`'s session; also showed `bo` keeping `['group-301', 'group-311']`).

**Recommended fix** — Closed by the exact `group_channels` + `heldGroupMemberships` mechanism in Finding 1: `heldGroupMemberships` returns only `${channelId}\n${personId}` pairs whose channel's `group_type_id` is in `heldTypes` (still enabled), `heldGroups` is derived from those pairs, and the memberships deletion loop checks `heldGroupMemberships.has(`${row.channel_id}\n${row.person_id}`)` for `small-group` rows so dual-Group members lose only the turned-off type's channel.

**Remediation brief**

- **Design intent:** Same mechanism as Finding 1 (`group_channels` + `heldGroupMemberships`): turning off one Group type removes that type's channel memberships and signs out people who belonged only to that type, even while another enabled Group type remains held against an empty `/group_types` read.
- **Full surface:** Same files and lines as Finding 1 (`apps/server/src/small-groups.ts:22-26, 69-74`, `apps/server/src/roster-sync.ts:413-419`, `apps/server/src/church-directory.ts:1027-1051, 2103-2343, 3189-3200, 3597-3602, 3700-3705`). Notice that checking `heldGroupMemberships` by `(channel_id, person_id)` pair rather than by `person_id` alone in `applyRoster` (`apps/server/src/church-directory.ts:2242-2243`) is essential for dual-Group members (`bo` in both `group-301` and `group-311`).
- **Must preserve:** Same suites and invariants as Finding 1, plus `group_types.present` staying `1` while `heldGroups.size > 0` so an admin can still see and disable the remaining held type (`21`).
- **Do not touch:** Same as Finding 1 (Attacks 6–12 held).
- **Proof:**
  `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-68/repro/vitest.config.ts a2-turned-off-group-type-held.test.ts`
  (Currently fails with `expected 200 to be 401`; must pass after the fix.)

## Reviewed and Dismissed

- held: Attack 6 — ran vitest probe with a Services team leader also in a synced Group under a different Groups name when `/services/v2/teams` returned empty; kept Services name, `serves = 1`, `team-11`, `team-leads`, `teamAnnouncement` permission, and `group-301`.
- held: Attack 7 — ran vitest probe with an inactive admin leader on a 3-person held Services team when `/services/v2/teams` returned empty; admin left (`404`, socket `4403`), remaining 2 members lost `team-11` (`4403`) due to `TEAM_CHANNEL_MINIMUM`, and kept `general`.
- held: Attack 8 — ran vitest probe with both `/services/v2/teams` and `/groups/v2/group_types` returning empty on the same tick; both teams and Groups stayed held, both log lines fired, `group_types` stayed visible (`present = 1`), and sessions and live sockets stayed open.
- held: Attack 9 — ran vitest probe removing a dual team+Group member from their Group on the same tick `/services/v2/teams` returned empty; lost `group-301` (`4403`) while keeping `team-11` and `general`.
- held: Attack 10 — ran vitest probe with a 2-person Services team and a 2-person synced Group (both below the 3-member channel minimum) when Services and Groups returned empty; both members stayed signed in (`200`) and both holds logged.
- held: Attack 11 — ran vitest probe returning `403` on `/groups/v2/group_types` on the tick after an empty `/group_types` held sync; because `present = 1` was preserved during the hold, the `403` tick aborted cleanly and kept Groups held.
- held: Attack 12 — ran vitest probe calling `PUT /group-types/22/sync { enabled: false }` on an already-off Group type before an empty `/groups` read on enabled type `21`; `sync_enabled = 0` stayed `0`, so type `21` stayed held.

## Verdict

Not ready to merge: **2 MEDIUM** breaks proved by execution (0 CRITICAL, 0 HIGH, 2 MEDIUM, 0 LOW). Both MEDIUM breaks are merge blockers and share one root cause (missing `small-group` channel-to-`group_type_id` ownership). Remediate Findings 1 and 2 together via `/pr-review-remediate docs/reviews/phon-68/pre-pr-review-3.md` so both preserved repros (`a1-group-type-hold-wiped.test.ts` and `a2-turned-off-group-type-held.test.ts`) go green alongside the full `@phon/server` suite.

## Remediation (2026-12-27)

| Finding    | Commit                                    | Proof                                                               | Comments added            | Verify verdict      |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------- | ------------------------- | ------------------- |
| 1 (MEDIUM) | `24964da` hold each Group type on its own | red to green: four cases in `small-group-sync.test.ts` and repro a1 | 5 new, 5 existing updated | proved by execution |
| 2 (MEDIUM) | `24964da` hold each Group type on its own | red to green: one case in `small-group-sync.test.ts` and repro a2   | with finding 1            | proved by execution |

Both findings have one cause and one fix, so they share a commit. `TURNED_OFF` is gone, and `group_types.sync_enabled` holds only 0 and 1 again. The new table `group_channels` is created by `createTables` like the others.
