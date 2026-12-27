# Pre-PR review: phon#154 Keep a birthdate stored during a roster sync (adversarial)

**Branch:** `phon-154-under-13-race` vs `origin/main` (merge-base `d5ddf7a` Merge pull request #148 from nick-vogel/phon-89-push-token-log)
**Reviewed at:** HEAD `99c51cd` (phon#154 pre-PR review 1) + 0 files with uncommitted changes, 7 files total (6 code/doc files + 1 prior review doc), +375 / −11
**Reviewed against:** issue nick-vogel/phon#154, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                                                | Method                                                                                           | Result                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Private terms and addresses                                                                                                          | `pnpm check:private --range origin/main..HEAD`                                                   | Pass (0 findings)                                                                                        |
| Lint and formatting                                                                                                                  | `pnpm lint`                                                                                      | Pass (0 errors; 1 pre-existing warning in `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts`) |
| Server typecheck                                                                                                                     | `pnpm --filter @phon/server typecheck`                                                           | Pass                                                                                                     |
| Server unit and config tests                                                                                                         | `pnpm --filter @phon/server exec node --test 'test/config/*.test.ts' 'test/unit/*.test.ts'`      | Pass (16/16 tests)                                                                                       |
| Full server integration suite                                                                                                        | `pnpm --filter @phon/server exec vitest run`                                                     | Pass (46/46 files, 957/957 tests)                                                                        |
| A1: Chat-admin on no team entering under-13 during sync                                                                              | Vitest attack holding `/people/v2/people/oli` after `unlistedRoleHolders` read                   | Held                                                                                                     |
| A2: Under-13 and future birthdate discovered via Planning Center 409 on 18+ self-entry and admin approval during sync                | Vitest attack holding `/groups/v2/group_types`                                                   | Held                                                                                                     |
| A3: Small-group-only member entering under-13 during sync + team of 3 dropping below `TEAM_CHANNEL_MINIMUM`                          | Vitest attack holding `/people/v2/people/dee`                                                    | Held                                                                                                     |
| A4: Under-13 entry during sync with Services teams held back (`teamsHeld = true`)                                                    | Vitest attack returning empty teams and holding `/groups/v2/group_types`                         | Held                                                                                                     |
| A5: Unlisted `roleHolder` keeping newer minor birthdate without adult photo sync read                                                | Vitest attack returning adult birthdate + avatar to `unlistedRoleHolders`, then 409 minor write  | Held                                                                                                     |
| A6: Overlapping syncs with `recordBirthdate` running before Sync 2 (both reinstate and removal directions)                           | Vitest attack running nested `syncChurch` while Sync 1 held                                      | Held                                                                                                     |
| A7: Second `recordBirthdate` for the same person after another person writes (`ON CONFLICT DO UPDATE` counter)                       | Vitest attack driving writes 1, 2, and 3 across two people and syncing with `birthdatesAsOf = 2` | Held                                                                                                     |
| A8: Exact age boundaries (12y364d, 13y0d, 17y364d, 18y0d) during sync with adult Services photo                                      | Vitest attack storing all four boundary dates via 409 while Sync 1 held                          | Held                                                                                                     |
| A9: `latestBirthdateWrite` on fresh DO creates no tables; pre-migration DO without `birthdate_writes` and `avatars` handles under-13 | Vitest attack inspecting `sqlite_master` on fresh DO and dropping both tables on synced church   | Held                                                                                                     |
| A10: Sync failing midway (500 on Group types with enabled type) while under-13 entered                                               | Vitest attack returning 500 after under-13 write, then syncing corrected 14yo birthdate          | Held                                                                                                     |
| A11: Overlapping syncs when Sync 2 marks person left between Planning Center PATCH and `recordBirthdate`                             | Vitest repro `docs/reviews/phon-154/repro/a11-overlapping-sync-record-birthdate.test.ts`         | **Broke** (Sync 1 put under-13 child back into Phon: `/me` returned 200)                                 |
| A12: Sync reads typo under-13 (`roster.dropped`), staff corrects to 15 and person gets 409 during sync                               | Vitest attack verifying fail-closed `dropped` handling and recovery on next sync                 | Held                                                                                                     |
| Legacy `applyRoster` callers omitting `birthdatesAsOf`, `connectChurch` after under-13, pre-1900 writes                              | Code inspection (`church-directory.ts`, `age.ts`, `planning-center.ts`)                          | Cleared (3 attacks)                                                                                      |

**Overall:** Single-sync races across team members, small-group-only members, unlisted role holders, held teams, 409 conflicts, admin approvals, boundary dates, pre-migration Durable Objects, and mid-sync failures all held under execution. One overlapping-sync break was proven: when a second sync removes a person between Planning Center's `PATCH` and `ChurchDirectory.recordBirthdate`, `recordBirthdate` returns early without recording a `birthdate_writes` counter row, allowing an older in-flight sync to reinstate an under-13 child. Fix this MEDIUM break before merging.

## Confirmed Issues

### 1. `recordBirthdate` skips `birthdate_writes` when the person already left, letting an older overlapping sync put an under-13 child back in Phon — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:278-299`
- **Attribution:** Introduced (commit `a5d3c7e` `phon#154 Keep a birthdate stored during a roster sync` placed the `birthdate_writes` insert below the pre-existing `if (person === null) return` guard that was already at `d5ddf7a` lines 277-278).
- **Real-world trigger:** Two roster syncs overlap for the same church (for example, a slow rate-limited Cron Trigger run is still reading when the next 15-minute tick starts, a case `BIRTHDATE_WRITES_TABLE` explicitly anticipates with _"since another sync may still be reading"_). While Sync 1 is mid-flight after reading Ned with no birthdate, Ned submits an under-13 birthdate via `PUT /me/birthdate` (or an admin approves a request / Planning Center answers 409). Planning Center accepts the `PATCH`, Sync 2 reads the new under-13 birthdate from Planning Center and marks Ned as left (`left_at` set, no `birthdate_writes` row), and then `enterBirthdate` calls `directory.recordBirthdate`. Because `currentPerson` returns `null`, `recordBirthdate` exits early without inserting into `birthdate_writes`, so when Sync 1 applies with `birthdatesAsOf: 0`, `withNewerBirthdates` sees no newer write and reinstates Ned (`left_at = NULL`, `birthdate = NULL`), letting the under-13 child sign in and access channels until a third sync runs. **MEDIUM, capped:** consequence is child-safety / auth access (HIGH domain class), capped at MEDIUM by the narrow combined window (overlapping syncs on the same church and Sync 2 applying between Planning Center's `PATCH` and the Durable Object RPC); upgrade to HIGH if production sync logs show single-church sync runs approaching or exceeding the 15-minute cron interval.

**Evidence** — `apps/server/src/church-directory.ts:278-299`:

```ts
  recordBirthdate(churchId: string, personId: string, birthdate: string): void {
    const person = this.currentPerson({ churchId, personId })
    if (person === null) return
    const group = ageGroup(birthdate)
    const sql = this.ctx.storage.sql
    this.ctx.storage.transactionSync(() => {
      sql.exec(
        `INSERT INTO birthdates (church_id, person_id, birthdate) VALUES (?, ?, ?)
         ON CONFLICT (church_id, person_id) DO UPDATE SET birthdate = excluded.birthdate`,
        churchId,
        personId,
        birthdate,
      )
      sql.exec(BIRTHDATE_WRITES_TABLE)
      sql.exec(
        `INSERT INTO birthdate_writes (church_id, person_id, number)
         SELECT ?, ?, COALESCE(MAX(number), 0) + 1 FROM birthdate_writes WHERE church_id = ?
         ON CONFLICT (church_id, person_id) DO UPDATE SET number = excluded.number`,
        churchId,
        personId,
        churchId,
      )
```

**Failure mode** — Sync 1 reads Ned with `birthdate: null` (`birthdatesAsOf = 0`) → `PUT /me/birthdate` writes under-13 to Planning Center → Sync 2 reads under-13 and sets `people.left_at` → `recordBirthdate` sees `currentPerson === null` and returns without writing `birthdates` or `birthdate_writes` → Sync 1 applies its stale read, sets `left_at = NULL` and clears `birthdates` → `GET /me` returns `200` instead of `404` and `POST /auth/session` returns `200` instead of `403`. Proved by `docs/reviews/phon-154/repro/a11-overlapping-sync-record-birthdate.test.ts` (`AssertionError: expected 200 to be 404`).

**Recommended fix** — Look up the person in `people` regardless of `left_at` (still returning without creating tables or writing when tables do not exist or the person is unknown to the church), record `birthdates`, `birthdate_writes`, request deletion, and non-adult avatar deletion for any known person, and skip only the departure/eviction block when `row.left_at !== null`:

```diff
-  recordBirthdate(churchId: string, personId: string, birthdate: string): void {
-    const person = this.currentPerson({ churchId, personId })
-    if (person === null) return
+  recordBirthdate(churchId: string, personId: string, birthdate: string): void {
+    if (!this.tablesExist()) return
+    const row = this.ctx.storage.sql
+      .exec<{ left_at: string | null }>(
+        'SELECT left_at FROM people WHERE church_id = ? AND person_id = ?',
+        churchId,
+        personId,
+      )
+      .toArray()[0]
+    if (row === undefined) return
     const group = ageGroup(birthdate)
     const sql = this.ctx.storage.sql
     this.ctx.storage.transactionSync(() => {
@@ -305,7 +314,7 @@ export class ChurchDirectory extends DurableObject<Env> {
       if (group !== 'adult' && this.tableExists('avatars')) {
         sql.exec('DELETE FROM avatars WHERE church_id = ? AND person_id = ?', churchId, personId)
       }
-      if (group !== 'under-13') return
+      if (group !== 'under-13' || row.left_at !== null) return
       const before = this.openable(churchId)
       sql.exec(
         "UPDATE people SET left_at = ?, role = 'member' WHERE church_id = ? AND person_id = ?",
```

**Remediation brief**

- **Design intent:** `birthdate_writes` records a church-scoped monotonic counter for every birthdate stored outside a roster sync, and `withNewerBirthdates` (`apps/server/src/church-directory.ts:2346-2382`) joins `birthdate_writes` with `people` and `birthdates` for all rows where `w.number > roster.birthdatesAsOf`. When `p.left_at !== null`, `withNewerBirthdates` drops the person from the older sync's `people`, `roleHolders`, `memberships`, and `leaders` and appends them to `dropped`. Recording `birthdates` and `birthdate_writes` even when `people.left_at` was already set by a concurrent sync ensures `withNewerBirthdates` still sees the write and keeps the departed person out (without resurrecting them or overwriting `left_at`). Note the residual failure mode of this fix itself: if the Worker dies after Planning Center's `PATCH` succeeds and before `recordBirthdate` is called, or if staff set an under-13 birthdate directly in Planning Center without `PUT /me/birthdate` while two syncs overlap, stale Sync 1 can still overwrite Sync 2 until the next 15-minute cron tick because `applyRoster` has no sync-level ordering of its own.
- **Full surface:**
  - `apps/server/src/church-directory.ts:270-324` (`recordBirthdate` implementation and its JSDoc comment, which currently says "for a current person").
  - `apps/server/test/birthdate-entry.test.ts` (add a regression test covering an overlapping sync where Sync 2 marks the person left between Planning Center's `PATCH` and `recordBirthdate`, then Sync 1 applies).
  - Checked all callers of `recordBirthdate`: `apps/server/src/birthdates.ts:107` (`heldBirthdate`) and `apps/server/src/birthdates.ts:129` (`writeBirthdate`) require no changes because both already run only after Planning Center holds or accepted `birthdate`.
- **Must preserve:**
  - Calling `recordBirthdate` on a fresh Durable Object with no tables or for an unknown `personId` must remain a no-op that creates no tables and inserts no rows.
  - Calling `recordBirthdate` for a current person (`left_at IS NULL`) with an under-13 birthdate must still mark `left_at`, reset `role` to `'member'`, delete non-adult avatars and `birthdate_requests`, and record pending evictions for both the person and any channel pushed below its minimum (`apps/server/test/birthdate-entry.test.ts`, `apps/server/test/age-rules.test.ts`, `apps/server/test/roster-sync.test.ts`).
  - Calling `recordBirthdate` for an already-departed person (`left_at IS NOT NULL`) with a 13+ birthdate must keep `left_at` non-null (never resurrecting them) and preserve their original `left_at` timestamp; `withNewerBirthdates` must continue dropping them from any older sync because `row.left_at !== null`.
- **Do not touch:** `withNewerBirthdates` keeping a person in `roster.dropped` dropped even when a newer 13+ birthdate was stored during the sync (see Dismissed A12), and `lastOnTeams` / `heldGroupMemberships` holding remaining members when an under-13 drop leaves zero eligible team/group members (see Dismissed A4).
- **Proof:** Preserved repro at `docs/reviews/phon-154/repro/a11-overlapping-sync-record-birthdate.test.ts`. Run from the repo root:
  `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-154/repro/vitest.config.ts --root .`
  Currently fails (`AssertionError: expected 200 to be 404` on `/me` after Sync 1 applies) and must pass after the fix.

## Reviewed and Dismissed

- held: A1 — chat-admin on no team (`oli`) entering an under-13 birthdate while a sync held on `/people/v2/people/oli` stayed out after the sync applied (`/me` 404, sign-in 403, `announcements` socket closed 4403, `role` reset to `'member'`, `left_at` non-null, birthdate preserved).
- held: A2 — both an 18+ self-entry hitting a 409 conflict with an under-13 birthdate in Planning Center and an admin approval hitting a 409 conflict with a future (`2099-01-01`) birthdate in Planning Center during a sync kept the person out, closed their live socket, preserved the Planning Center birthdate, and cleared `birthdate_requests`.
- held: A3 — a small-group-only member (`dee`) entering under-13 while a sync held on `/people/v2/people/dee` stayed out with group membership deleted, and a 3-person team dropping to 2 on an under-13 entry during a sync kept both remaining members evicted and blocked from the team channel after the sync applied.
- held: A4 — a team member and team leader entering under-13 during a sync whose Services response was empty (`teamsHeld = true`) stayed out with both `memberships` and `team_leaders` deleted, while the other team members stayed held on the team.
- held: A5 — an unlisted `chat-admin` whose People profile returned an adult birthdate and uploaded photo to `unlistedRoleHolders` kept their newer 14yo birthdate (stored via 409 during the sync) with their photo stripped (`photos: []`).
- held: A6 — overlapping syncs where `recordBirthdate` landed before Sync 2 held in both directions: Sync 1 (`birthdatesAsOf = 0`) kept Ned current at 14 after Sync 2 reinstated him, and kept Ned out after Sync 2 removed him from his team.
- held: A7 — a second `recordBirthdate` for the same person after another person's write (`ON CONFLICT (church_id, person_id) DO UPDATE`) assigned a strictly greater monotonic counter (`3 > 2`), keeping the second write protected from a sync with `birthdatesAsOf = 2` while allowing the earlier write (`2`) to be updated by the sync.
- held: A8 — exact UTC age boundaries (`12y364d`, `13y0d`, `17y364d`, `18y0d`) stored via 409 during a sync that read an adult birthdate and uploaded photo dropped `12y364d` without a photo, kept `13y0d` and `17y364d` current with photos stripped, and kept `18y0d` current with the adult photo.
- held: A9 — `latestBirthdateWrite` on an uninitialized Durable Object returned `0` and left `sqlite_master` empty; dropping both `birthdate_writes` and `avatars` on a synced church before an under-13 write during a sync completed without error and kept the child out.
- held: A10 — a sync failing midway with 500 on `/groups/v2/group_types` (with an enabled Group type) left the under-13 person out with sockets closed, and a subsequent successful sync with a corrected 14yo birthdate reinstated them.
- held: A12 — when a sync read a typo under-13 birthdate (`roster.dropped`) and staff fixed it to 15 in Planning Center before a 409 write during the sync, `withNewerBirthdates` intentionally kept the dropped person dropped (fail-closed because `dropped` also covers `child: true`) and the next sync brought them back with the 15yo birthdate.
- cleared: `apps/server/src/church-directory.ts:2347`, direct `applyRoster` callers omitting `birthdatesAsOf` hit `if (roster.birthdatesAsOf === undefined) return roster`, preserving existing contract across all test callers.
- cleared: `apps/server/src/church-directory.ts:1792-1795`, `connectChurch` checks `ageGroup(birthdate) === 'under-13'` against stored `birthdates` (and `sign-in.ts:194` checks `keptOutByAge` against Planning Center People), blocking an under-13 org administrator from returning via church connect.
- cleared: `apps/server/src/age.ts:44,54` and `apps/server/src/church-directory.ts:218`, `isBirthdate` and `planningCenterBirthdate` enforce `>= '1900-01-01'` on every entry and Planning Center read, so `recordBirthdate` cannot receive a pre-1900 date that `applyRoster` would later delete.

## Verdict

Not ready to merge: 1 confirmed MEDIUM break (merge blocker; 0 CRITICAL, 0 HIGH, 1 MEDIUM, 0 LOW). Fix finding 1 via `/pr-review-remediate` and re-verify against the preserved repro before merging.

## Remediation — 2026-12-27

| Finding    | Commit                                                                                                | Proof                                                                                                                                                                                                     | Comments added                                                                   | Verify verdict             |
| ---------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------- |
| 1 (MEDIUM) | `1a4fed3` phon#154 pre-PR review 2 finding 1: number a birthdate stored for someone who has just left | red→green: `pnpm --filter @phon/server exec vitest run test/birthdate-entry.test.ts -t "second sync takes them out"` (without the fix: `expected 200 to be 404` on `/me`), and the preserved repro passes | 3 lines (the doc comment of `recordBirthdate`, and why the test skips the route) | fixed, proved by execution |

The repro is now a test in `apps/server/test/birthdate-entry.test.ts`, so its files are not committed.

## Approach decisions

- Birthdates stored outside a sync: every one for a person the church knows takes a number, current or not. `withNewerBirthdates` decides from `left_at` whether they stay out.
