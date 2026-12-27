# Pre-PR review: phon#67 read the birthdate and photo of an admin or chat admin on no team (adversarial)

**Branch:** `phon-67-role-holders-birthdate` vs `origin/main` (merge-base `9037345ef5f21f7d822f6937be0d516ca5a32e07`)
**Reviewed at:** HEAD `9631c5a826ae753289b961e30b200a8805110fb5` (`phon#67 format the pre-PR review 1 closure table`), clean working tree, 14 files total, +747 / −87
**Reviewed against:** `nick-vogel/phon#67`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                   | Method                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server test suite & typecheck                                                                           | `pnpm --filter @phon/server test && pnpm --filter @phon/server typecheck`                                                                                                                            | Passed: 46 Vitest files (923 tests), 16 Node config/unit tests, `tsc --noEmit` clean                                                                                                                                                                                                                     |
| Private terms & lint                                                                                    | `pnpm check:private --range origin/main..HEAD && pnpm lint`                                                                                                                                          | Passed: 0 private-term violations, 389 files checked by Biome with 0 issues                                                                                                                                                                                                                              |
| Attack 1: Stale adult birthdate and photo on off-roster admin return via `POST /auth/connect`           | Executed Vitest repro (`docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts`) for both `child: true` drop -> 15yo minor return and `inactive` departure -> `null`-birthdate return | **Broke** (Finding 1, MEDIUM): returning minor admin inherits stale adult `birthdates` row (both paths) and stale `avatars` row (departed path), getting `canCreate: ['open', 'private']`, `200` on private channel history, and exposed avatar                                                          |
| Attack 2: Off-roster adult admin turning 17 in 3-adult private channel + oversight channel              | Executed Vitest attack against `runScheduled()` with 4 live WebSockets (3 members on private channel, 1 oversight socket on another)                                                                 | **Held**: all 4 sockets closed with `4403`, private channel closed to remaining 2 adults (`404`), oversight channel returned `404`                                                                                                                                                                       |
| Attack 3: Edge birthdates and avatar URLs on unlisted role holder People profile                        | Executed Vitest attack with `1900-01-01`, `1899-12-31`, `1990-02-30`, `2099-01-01`, initials URL, and `http://` URL                                                                                  | **Held**: `1900-01-01` kept adult+photo; initials and `http://` stripped photo; `1899-12-31` and `1990-02-30` cleared birthdate+photo (minor); `2099-01-01` dropped admin (`401`)                                                                                                                        |
| Attack 4: Exact UTC day boundaries (age 13 / 18) and non-boolean `child: 'true'`                        | Executed Vitest attack with `birthdateFor(18, 1)`, `birthdateFor(18, 0)`, `birthdateFor(13, 0)`, `birthdateFor(13, 1)`, and `child: 'true'`                                                          | **Held**: 18 tomorrow is minor (`avatar: null`), 18 today is adult+photo, 13 today is minor (`avatar: null`), `child: 'true'` treated as false, 13 tomorrow dropped (`401`)                                                                                                                              |
| Attack 5: Group-only `chat-admin` with Groups `child: false` and People `child: true` + adult birthdate | Executed Vitest attack with 3-adult synced Group, promoted member to `chat-admin`, stubbed People `child: true`, counted profile reads                                                               | **Held**: People read once (not re-read in `unlistedRoleHolders`), sockets closed with `4403`, `chat-admin` dropped (`404`), 3-adult Group closed for remaining 2 adults                                                                                                                                 |
| Attack 6: Mixed batch of 404 (non-admin sync account), unknown status, and active role holder           | Executed Vitest attack with 3 unlisted role holders (`missing` with `setAdministrator('sync', false)`, `status: 'pending'`, and `active`)                                                            | **Held**: `missing` and unknown-status holders kept prior birthdate and photo untouched while active holder updated cleanly                                                                                                                                                                              |
| Attack 7: Concurrent demotion and concurrent under-13 self-entry during `unlistedRoleHolders`           | Executed Vitest attack intercepting `GET /people/v2/people/:id` to run `PUT /people/bo/role` (`member`) and `recordBirthdate('ivy', under-13)` mid-sync                                              | **Held**: demoted `bo` marked left (`404`), under-13 `ivy` not resurrected (`401`)                                                                                                                                                                                                                       |
| Attack 8: Concurrent birthdate approval racing `unlistedRoleHolders`                                    | Executed Vitest attack intercepting `GET /people/v2/people/ivy` (`birthdate: null`) to record an approved adult birthdate mid-sync, then inspected `applyRoster` and `README.md` contract            | **Cleared**: snapshot overwrite reverts local `birthdates` to `null` (fail-closed minor) until the next sync tick restores the birthdate already written to Planning Center; matches documented full-snapshot sync semantics (`README.md:210`, `apps/server/src/roster-sync.ts:144`)                     |
| Attack 9: Direct `applyRoster` with pre-1900 birthdate in `roleHolders`                                 | Executed direct DO call (`roleHolders: [{ personId: 'oli', birthdate: '1899-12-31', avatar }]`) and checked all production callers via `git grep`                                                    | **Cleared**: direct RPC bypassed `:2124-2135` cleanup because `:2160` runs after it, but `planningCenterBirthdate` (`apps/server/src/age.ts:53`, called via `profileOf` at `apps/server/src/roster-sync.ts:520`) strips every `< 1900-01-01` date to `null` upstream, so no production path can pass one |
| Attack 10: Pending `birthdate_requests` lifecycle for off-roster admin                                  | Executed Vitest attack across `birthdate: null`, `server-error`, `birthdateFor(16)`, and `child: true`                                                                                               | **Held**: pending request preserved on `null` and `server-error`, cleared on `birthdateFor(16)` and on `child: true` drop                                                                                                                                                                                |
| Attack 11: Ticket `phon#67` acceptance criteria and repo rules                                          | Verified `git diff 9037345 -- README.md apps/server/test/connect.test.ts apps/server/test/roster-sync.test.ts`, `pnpm check:private`, and `pnpm lint`                                                | **Held**: both test workarounds removed, `README.md` matches steps 4-6 and age rules, private-term and lint checks pass                                                                                                                                                                                  |

**Overall:** The branch's core roster sync logic for off-roster role holders and Group-only `child: true` filtering held up across boundary dates, avatar validation, mixed failure batches, private-channel eviction, and concurrent demotion or under-13 entry. One MEDIUM child-safety and access-control break was proved by execution: `connectChurch` clears `left_at` without clearing the birthdate and photo from before the person left, so a former adult off-roster admin who leaves and reconnects via `POST /auth/connect` as a minor (13-17) or with no birthdate on file immediately inherits adult channel creation, private-channel oversight, and (after departure) their old photo until the next sync succeeds. Fix Finding 1 before merging.

## Confirmed Issues

### 1. Returning admin inherits stale adult birthdate and photo after departure or age-rule drop — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:1777-1782` (`connectChurch`)
- **Attribution:** Pre-existing, exposed (widened). Verified with `git show 9037345ef5f21f7d822f6937be0d516ca5a32e07:apps/server/src/church-directory.ts`: on `$BASE` (`9037345`, `Merge pull request #141 from nick-vogel/phon-139-alerts-at-night`), `connectChurch` already cleared `left_at` without clearing stale `birthdates` or `avatars`. However, on `$BASE`, an off-roster admin or chat admin never had `birthdates` or `avatars` written by the sync. This branch (`6f8e441`, `phon#67 read the birthdate and photo of an admin or chat admin on no team`; `b4a1f62`, `phon#67 pre-PR review 1 finding 1: take out a role holder People marks as a child`) now writes `birthdates` and `avatars` for off-roster role holders via `storeSyncedProfile` and drops them on `child: true` or `under-13`, exposing the bypass to every off-roster admin who leaves and reconnects via `POST /auth/connect`.
- **Real-world trigger:** An off-roster church office admin (on no Services team and in no synced Group) is synced as an adult with a photo. Later their Planning Center People profile is set inactive (left staff) or flagged `child: true` / under-13, so a sync marks them left (`left_at = now`). When their profile is later reactivated or corrected in Planning Center with a 13-17 minor birthdate or with the birthdate cleared (`null`), they reconnect the church via `POST /auth/connect` (the documented return path in `README.md:201`). Until the next scheduled sync succeeds (up to 15 minutes, or indefinitely if the sync connection fails or their profile read returns `unknown`), Phon treats the minor as an adult with full oversight of private channels, channel creation, and (after an `inactive` departure) their old photo.

**Evidence**: `apps/server/src/church-directory.ts:1775-1782`:

```ts
this.endSessionsOfReturning(identity.churchId, [identity.personId])
sql.exec(
  `INSERT INTO people (church_id, person_id, name, role) VALUES (?, ?, ?, 'admin')
         ON CONFLICT (church_id, person_id) DO UPDATE SET role = 'admin', left_at = NULL`,
  identity.churchId,
  identity.personId,
  name,
)
```

**Failure mode** — Proved by executing `docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts`:

1. Off-roster adult admin `ivy` (`birthdateFor(30)`, `IVY_PHOTO`) is synced, then dropped by sync when Planning Center marks `child: true`. Planning Center is corrected to `child: false, birthdate: birthdateFor(15)` (15-year-old minor), and `ivy` calls `POST /auth/connect`. Immediately after connect: `GET /me` returns `canCreate: ['open', 'private']` (expected `[]`), `GET /channels/<private>/messages` returns `200` (expected `404`), and `GET /me/birthdate` returns `ageGroup: 'adult'` (expected `'minor'`).
2. Same setup, except `ivy` departs via `status: 'inactive'`. Planning Center reactivates `ivy` with `birthdate: null`, and `ivy` calls `POST /auth/connect`. Immediately after connect: `GET /me` returns `canCreate: ['open', 'private']` and `avatar: IVY_PHOTO` (expected `[]` and `null`), `GET /channels/<private>/messages` returns `200` (expected `404`), and `GET /me/birthdate` returns `ageGroup: 'adult'` (expected `'minor'`).

**Recommended fix**: in `connectChurch`, clear the birthdate and photo from before the person left when they return (`left_at IS NOT NULL`):

```diff
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
@@ -1772,6 +1772,17 @@
         this.insertSession(identity, tokenHash)
         return { outcome: 'already-admin' }
       }
+      const returning =
+        sql
+          .exec(
+            'SELECT 1 FROM people WHERE church_id = ? AND person_id = ? AND left_at IS NOT NULL',
+            identity.churchId,
+            identity.personId,
+          )
+          .toArray().length > 0
+      if (returning) {
+        this.storeSyncedProfile(identity.churchId, { personId: identity.personId, birthdate: null, avatar: null })
+      }
       this.endSessionsOfReturning(identity.churchId, [identity.personId])
       sql.exec(
         `INSERT INTO people (church_id, person_id, name, role) VALUES (?, ?, ?, 'admin')
```

**Remediation brief**

- **Design intent:** `people.left_at IS NOT NULL` marks a person who left the church. Leaving clears their role (`role = 'member'`) and, on return via `connectChurch`, their prior sessions and devices (`endSessionsOfReturning`). `README.md:219` states that an admin connecting a church has no birthdate on file until the next sync reads their current Planning Center profile, so they are treated as a minor with no photo until then. Taking back a birthdate or photo from before they left lets a returning minor bypass the youth rule (`phon#17`) and avatar rule.
- **Full surface:**
  - `apps/server/src/church-directory.ts:1775-1782` (`connectChurch`: clear the birthdate and photo via `storeSyncedProfile` when the person returns, after the `already-admin` early return)
  - No other callers clear `left_at` (`git grep -n 'left_at' apps/server/src/` confirms only `applyRoster` for `roster.people`, which already calls `storeSyncedProfile` at `:2116`, and `connectChurch`).
- **Must preserve:**
  - `apps/server/test/connect.test.ts` (`refuses a person the age rule took out of Phon, even once Planning Center says otherwise`) stays green.
  - `apps/server/test/connect.test.ts` (`makes a person the sync already knows the first admin`, `adds a 15-year-old administrator as an admin who still cannot read a private channel`): a currently active (`left_at IS NULL`) person who connects as an admin must keep their current synced birthdate and photo untouched.
  - `apps/server/test/roster-sync.test.ts` and `apps/server/test/avatars.test.ts`: returning roster members (`roster.people`) continue to take their freshly synced birthdate and photo via `storeSyncedProfile` at `:2116`, and existing `roster.dropped` avatar deletion at `:2118-2120` stays intact.
- **Do not touch:** `apps/server/src/sign-in.ts:193-204` (`connectChurch` route keeps `keptOutByAge` and does not write `administrator.birthdate` at connect time, preserving the documented rule in `README.md:219`). Also see Reviewed and Dismissed items below.
- **Proof:** Preserved repro at `docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts`. Run from repo root:

  ```sh
  pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-67/repro/vitest.config.ts --root . ../../docs/reviews/phon-67/repro/adv1-stale-profile-on-admin-return.test.ts
  ```

  Currently fails (2/2 tests red on `9631c5a`) and must pass green after the fix alongside `pnpm --filter @phon/server test`.

## Reviewed and Dismissed

- held: Attack 2 (`apps/server/src/church-directory.ts:2097,2160,2250`) — turning an off-roster adult admin to 17 on the next sync closed a 3-adult private channel for all 3 members (`4403`, `404` on history) and closed their oversight socket on another private channel (`4403`, `404`).
- held: Attack 3 (`apps/server/src/roster-sync.ts:211-213,518-524`) — exact `1900-01-01` floor kept adult birthdate and photo; initials and `http://` URLs stripped photo while keeping adult birthdate; `1899-12-31` and invalid `1990-02-30` cleared birthdate and photo (minor); future `2099-01-01` dropped the admin (`401`).
- held: Attack 4 (`apps/server/src/roster-sync.ts:200,212-213`) — UTC day boundaries for ages 13 and 18 (`birthdateFor(18, 1)` minor/`avatar: null`, `birthdateFor(18, 0)` adult+photo, `birthdateFor(13, 0)` minor/`avatar: null`, `birthdateFor(13, 1)` dropped) and string `child: 'true'` all behaved as specified.
- held: Attack 5 (`apps/server/src/roster-sync.ts:201,390-394,475-481`) — Group-only `chat-admin` with Groups `child: false` and People `child: true` + adult birthdate was dropped in `toSyncedRoster`, read only once (skipped in `unlistedRoleHolders`), evicted (`4403`), and closed the 3-adult small group for the remaining 2 adults.
- held: Attack 6 (`apps/server/src/roster-sync.ts:208-221`) — in a mixed batch of `missing` (with non-admin sync account), `status: 'pending'` (`unknown`), and `active` role holders, only the active holder updated while the other two kept their prior birthdate and photo.
- held: Attack 7 (`apps/server/src/church-directory.ts:2140-2167`) — concurrent demotion (`setRole` to `member`) and concurrent under-13 `recordBirthdate` during `unlistedRoleHolders` did not keep or resurrect either person (`404` and `401`).
- cleared: Attack 8 (`apps/server/src/roster-sync.ts:144,165-171`, `README.md:210`) — a concurrent `approveBirthdate` landing between `readProfile` (`birthdate: null`) and `applyRoster` is overwritten to `null` (fail-closed minor) until the next sync tick reads the birthdate already written to Planning Center; this matches the documented full-snapshot eventual-consistency contract shared with `roster.people` on `$BASE`.
- cleared: Attack 9 (`apps/server/src/age.ts:53`, `apps/server/src/roster-sync.ts:520`) — although `applyRoster` runs `storeSyncedProfile` for `roleHolders` at `apps/server/src/church-directory.ts:2160` after the `< EARLIEST_BIRTHDATE` cleanup at `:2124-2135`, `planningCenterBirthdate` converts every birthdate before `1900-01-01` to `null` inside `readProfile`/`profileOf` before `applyRoster` is called, so no production path can pass a pre-1900 date in `roleHolders`.
- held: Attack 10 (`apps/server/src/church-directory.ts:2243-2249`) — pending `birthdate_requests` for an off-roster admin stayed intact across `birthdate: null` and `server-error`, and were deleted on `birthdateFor(16)` and on `child: true` drop.
- held: Attack 11 (`README.md`, `apps/server/test/connect.test.ts`, `apps/server/test/roster-sync.test.ts`) — both ticket `phon#67` workarounds are removed, `README.md` matches steps 4-6 and the age rules, and `pnpm check:private --range origin/main..HEAD` and `pnpm lint` pass.

## Verdict

**Not ready to merge**: 1 proven break (1 MEDIUM, 0 HIGH, 0 CRITICAL, 0 LOW). Finding 1 (MEDIUM) is a merge blocker; fix it via `/pr-review-remediate docs/reviews/phon-67/pre-pr-review-3.md` before merging.

## Remediation (2026-12-27)

| Finding    | Commit                                                          | Proof                                                      | Comments added                        | Verify verdict      |
| ---------- | --------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------- | ------------------- |
| 1 (MEDIUM) | `29ec561` no old birthdate or photo for an admin who comes back | red to green: two cases in `connect.test.ts` and the repro | 0 new, 1 existing doc comment updated | proved by execution |

The fix sits in `clearReturning` (was `endSessionsOfReturning`), which both ways back already call: a roster sync stores the fresh birthdate and photo right after it, and `connectChurch` leaves both empty until the next sync that reads the profile.
