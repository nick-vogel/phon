# Pre-PR review: phon#76 admin recovery (adversarial)

**Branch:** `phon-76-admin-recovery` vs `origin/main` (merge-base `16946e8` `Merge pull request #79 from nick-vogel/phon-73-push-registration-loop`)
**Reviewed at:** HEAD `2cdd3e4` (`phon#76 pre-PR review 2`), clean working tree at start, 22 files total, +1341 / −121
**Reviewed against:** `nick-vogel/phon#76`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and `README.md`
**Date:** 2026-12-23
**Reviewer:** Gemini Neon (high reasoning effort), adversarial pass

## What was verified and how

| Check                                                                                                            | Method                                                                                                                                                                                                                                             | Result                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, private terms                                                                                   | `pnpm --filter @phon/server typecheck && pnpm --filter @phon/app typecheck && pnpm lint && pnpm check:private --range origin/main..HEAD`                                                                                                           | Passed                                                                                                                                                   |
| Server test suite on HEAD                                                                                        | `pnpm --filter @phon/server test`                                                                                                                                                                                                                  | Passed (42 vitest files, 827 tests; config and unit node tests passed)                                                                                   |
| App test suite on HEAD                                                                                           | `pnpm --filter @phon/app test`                                                                                                                                                                                                                     | Passed (node unit tests and 13 Jest suites, 67 tests)                                                                                                    |
| Attack 1: legacy departed admin/chat-admin returning via `applyRoster`                                           | Vitest against real `ChurchDirectory` Durable Object (`docs/reviews/phon-76/repro/adv1-legacy-departed-role-resurrection.test.ts`)                                                                                                                 | **Broke** (2/2 failed: `admin` and `chat-admin` rows with `left_at IS NOT NULL` from `origin/main` returned with old role and private-channel oversight) |
| Attack 2: departed admin (`inactive` and `missing`) live sockets, sessions, and alerts                           | Vitest against deployed Worker + `Channel` + `ChurchDirectory` DOs (member `general` socket, oversight private-channel socket, replacement connect push)                                                                                           | Held                                                                                                                                                     |
| Attack 3: malformed `GET /people/v2/people/:id` and `GET /people/v2/me` bodies and age boundaries                | Vitest calling `readProfile`, `readOrganizationAdministrator`, and `POST /auth/connect` (9 malformed profile shapes, 5 malformed `/me` shapes, exact 13th birthday today/tomorrow, future date, pre-1900 date, `child: true` with adult birthdate) | Held                                                                                                                                                     |
| Attack 4: partial failure in `departedRoleHolders` (`inactive` + `missing` + `500` with failing `/people/v2/me`) | Vitest running `runScheduled()` with mixed profile failures and 500 on `/people/v2/me`, checking remaining role holders and sanitized error logs                                                                                                   | Held                                                                                                                                                     |
| Attack 5: concurrent `POST /auth/connect` double-submit and racing distinct org admins                           | Vitest firing `Promise.all` for same-person double-connect and two-admin concurrent connects                                                                                                                                                       | Held                                                                                                                                                     |
| Attack 6: push isolation (moved device, `chat-admin` exclusion) and non-Error throw log sanitization             | Vitest moving an admin device to another church in `ChurchRegistry`, registering a `chat-admin` device, and throwing a sensitive string from Expo push fetch                                                                                       | Held                                                                                                                                                     |
| Attack 7: existing admin violating age rule (Phon under-13 birthdate or PCO `child: true`) reconnecting          | Vitest calling `POST /auth/connect` for seeded admins with under-13 Phon birthdate or PCO `child: true`                                                                                                                                            | Held                                                                                                                                                     |
| Attack 8: departed admin reconnecting via `POST /auth/connect` while another admin exists                        | Vitest departing an admin via `inactive` profile, connecting a replacement admin with a device, then reconnecting the first admin                                                                                                                  | Held                                                                                                                                                     |
| Attack 9: `PlanningCenterStatusError` contract with `planningCenterGet` callers                                  | Vitest checking `instanceof Error`, `.status`, `.name`, and `connectSyncAccount` tolerance when `/people/v2` answers 500                                                                                                                           | Held                                                                                                                                                     |
| Attack 10: app `connectChurch` and `SignIn` malformed 403/409 bodies and `not-eligible` copy without truncation  | Jest router run against `SignIn` with `null`/primitive/unknown 403 and 409 bodies plus `not-eligible` rendering and `numberOfLines` check                                                                                                          | Held                                                                                                                                                     |
| Attack 11: sole admin self-entering under-13 birthdate, replacement recovery, and old admin returning on a team  | Vitest running `PUT /me/birthdate` (age 11), `POST /auth/connect` for replacement, and `runScheduled()` with corrected adult birthdate                                                                                                             | Held                                                                                                                                                     |
| Attack 12: brand-new unsynced church second admin connect with blank/unicode ID token names                      | Vitest connecting two org admins on an unseeded, unsynced church with whitespace-only and unicode `claims.name`                                                                                                                                    | Held                                                                                                                                                     |
| Check 13: `ChurchConnectRefusal` wire type callers (`packages/api-types/src/index.ts`)                           | Code inspection + `git grep` + `pnpm -r typecheck`                                                                                                                                                                                                 | Cleared                                                                                                                                                  |
| Check 14: `ChurchDirectory.roleHolders` on an uninitialized Durable Object                                       | Code inspection of `apps/server/src/church-directory.ts:1624-1634`                                                                                                                                                                                 | Cleared                                                                                                                                                  |

**Overall:** Almost every new recovery, departure, age-gate, push-alert, and app sign-in path held under adversarial execution. One break was proved: `ChurchDirectory.applyRoster` clears `left_at` without resetting `role` when a returning row already had `left_at IS NOT NULL`, so any admin or chat-admin dropped before this branch deployed (when `origin/main` set `left_at` without resetting `role`) returns as an admin or chat-admin instead of a member. A one-line `CASE` expression in `applyRoster`'s `ON CONFLICT DO UPDATE` closes this cleanly.

## Confirmed Issues

### 1. Pre-existing departed admin or chat-admin rows written before this deploy still resurrect their old role on return — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:1892-1899`
- **Attribution:** Pre-existing, untouched — on `$BASE` (`16946e8`), `git show 16946e8:apps/server/src/church-directory.ts` shows `applyRoster` line 1865 already ran `DO UPDATE SET name = excluded.name, serves = excluded.serves, left_at = NULL`, and both `recordBirthdate` (line 284) and `applyRoster` (line 1942) ran `UPDATE people SET left_at = ?` without clearing `role`. Commit `decad94` (`phon#76 pre-PR review 1 finding 1: a departed admin or chat admin returns with their old role`) fixed the two departure `UPDATE`s for future departures, leaving pre-existing rows written under older deploys unhandled on return.
- **Real-world trigger:** An admin or chat-admin who was dropped by the under-13 age rule under `origin/main` (via a Services/People birthdate typo or a self-entered birthdate, which left `left_at` set and `role` as `admin` or `chat-admin`) later has their birthdate corrected in Planning Center and reappears on a Services team or synced Group after this branch deploys. MEDIUM, capped by unproven presence of such a row in production: upgrade to HIGH if any deployed `ChurchDirectory` Durable Object currently holds a row matching `SELECT church_id, person_id, role, left_at FROM people WHERE left_at IS NOT NULL AND role != 'member'`.

**Evidence** — `apps/server/src/church-directory.ts:1892-1899`:

```ts
      for (const person of roster.people) {
        sql.exec(
          `INSERT INTO people (church_id, person_id, name, serves, left_at) VALUES (?, ?, ?, ?, NULL)
           ON CONFLICT (church_id, person_id)
           DO UPDATE SET name = excluded.name, serves = excluded.serves, left_at = NULL`,
          churchId,
          person.personId,
          person.name,
          person.serves ? 1 : 0,
        )
```

**Failure mode** — A `people` row persisted by `origin/main` with `role = 'admin'` (or `'chat-admin'`) and `left_at = '2026-12-20T00:00:00.000Z'` is re-synced by `applyRoster` when the person joins a Services team or synced Group -> `ON CONFLICT DO UPDATE` sets `left_at = NULL` while leaving `role = 'admin'` (or `'chat-admin'`) intact -> the returning person immediately signs in as an admin with private-channel oversight (or as a chat-admin), breaking the invariant documented in `README.md:184` and `apps/server/src/church-directory.ts:1872`. Proved red by `docs/reviews/phon-76/repro/adv1-legacy-departed-role-resurrection.test.ts`: both `admin` and `chat-admin` cases fail with `expected 'admin' to be 'member'` and `expected 'chat-admin' to be 'member'`.

**Recommended fix** —

```diff
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
@@ -1892,7 +1892,9 @@ export class ChurchDirectory extends DurableObject<Env> {
       for (const person of roster.people) {
         sql.exec(
           `INSERT INTO people (church_id, person_id, name, serves, left_at) VALUES (?, ?, ?, ?, NULL)
            ON CONFLICT (church_id, person_id)
-           DO UPDATE SET name = excluded.name, serves = excluded.serves, left_at = NULL`,
+           DO UPDATE SET name = excluded.name, serves = excluded.serves,
+             role = CASE WHEN people.left_at IS NOT NULL THEN 'member' ELSE people.role END,
+             left_at = NULL`,
           churchId,
           person.personId,
           person.name,
```

**Remediation brief**

- **Design intent:** `ChurchDirectory.applyRoster` is the single transactional writer of synced roster membership. A person row is kept after departure (`left_at IS NOT NULL`) only to preserve message author names; any role they held (`admin` or `chat-admin`) must never survive a departure. Resetting `role` on departure (`recordBirthdate` and `applyRoster`) covers new departures, and resetting `role` on return whenever `people.left_at IS NOT NULL` makes the invariant hold even for rows written by older versions before this deploy. In SQLite `ON CONFLICT DO UPDATE`, all right-hand expressions in `SET` evaluate against the pre-update row, so `people.left_at IS NOT NULL` reads the stored `left_at` before `left_at = NULL` is applied. If `applyRoster` throws mid-transaction, `transactionSync` rolls back the entire sync and the next tick retries.
- **Full surface:**
  - `apps/server/src/church-directory.ts:1892-1899` (`applyRoster` returning-person upsert — add the `CASE WHEN people.left_at IS NOT NULL` reset).
  - Departure writers already clear `role = 'member'` and stay in place: `apps/server/src/church-directory.ts:284` (`recordBirthdate`) and `apps/server/src/church-directory.ts:1977` (`applyRoster`).
  - `apps/server/src/church-directory.ts:1604-1606` (`connectChurch`) explicitly sets `role = 'admin', left_at = NULL` for an organization administrator connecting the church and does not change.
- **Must preserve:**
  - A current (`left_at IS NULL`) admin or chat-admin who stays on a team or synced Group keeps their role across syncs (`apps/server/test/roster-sync.test.ts`).
  - A departed admin or chat-admin from new departures still returns as `member` with no private-channel oversight (`apps/server/test/roster-sync.test.ts`, `apps/server/test/birthdate-entry.test.ts`).
  - A returning admin who reconnects via `POST /auth/connect` still becomes `admin` and alerts existing admins (`apps/server/test/connect.test.ts`).
- **Do not touch:** Do not alter `connectChurch`'s `ON CONFLICT` clause (Attack 8, held), `departedRoleHolders` profile classification (Attacks 3 and 4, held), or `recordBirthdate`'s departure update (Attack 11, held).
- **Proof:** Run from the repo root (fails red now on both `admin` and `chat-admin`, must pass green after the fix):

  ```sh
  pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-76/repro/vitest.config.ts --root . adv1-legacy-departed-role-resurrection.test.ts
  ```

  Then fold the regression coverage into `apps/server/test/roster-sync.test.ts` and re-run `pnpm --filter @phon/server test`.

## Reviewed and Dismissed

- held: Attack 2 — vitest run against deployed Worker, `ChurchDirectory`, and `Channel` DOs confirmed that an off-roster admin whose People profile is `inactive` or `missing` has both live member (`general`) and oversight (private channel) WebSockets closed with `4403`, loses session auth (`401`), and receives zero push alerts when a replacement admin connects.
- held: Attack 3 — vitest run confirmed `readProfile` returns `{ found: 'unknown' }` for all 9 malformed profile payloads (wrong `type`, wrong `id`, multi-record array, uppercase/unknown/missing `status`, `data: null`, JSON `null`, `204` empty), `readOrganizationAdministrator` returns `null` for all 5 malformed `/me` payloads, and `POST /auth/connect` enforces exact 13th-birthday boundaries, future birthdates, pre-1900 birthdates, and `child: true` with an adult birthdate.
- held: Attack 4 — vitest run confirmed that when `departedRoleHolders` encounters an `inactive` admin, a `404` admin, and a `500` chat-admin while `/people/v2/me` returns `500`, only the `inactive` admin leaves, both the `404` and `500` role holders remain, and the error log records the unread count (`2`) without leaking person IDs or names.
- held: Attack 5 — vitest run confirmed that concurrent double-connect by the same PCO administrator sends exactly one "New admin" push while returning valid sessions for both requests, and racing connects by two distinct administrators add both admins without losing any existing admin or alert.
- held: Attack 6 — vitest run confirmed `connectChurch` pushes only to current `admin` devices still owned by that church in `ChurchRegistry` (excluding `chat-admin` devices and admin devices reclaimed by another church), and a non-Error throw carrying sensitive text from Expo push fetch still returns `200` and logs only `unknown error` without names or tokens.
- held: Attack 7 — vitest run confirmed an existing admin with an under-13 birthdate on file in Phon or `child: true` in Planning Center is refused with `403 { problem: 'not-eligible' }` on `POST /auth/connect` without minting a session.
- held: Attack 8 — vitest run confirmed a previously departed admin who reactivates and connects via `POST /auth/connect` while another admin exists becomes an admin again and alerts the existing admin by name.
- held: Attack 9 — vitest run confirmed `PlanningCenterStatusError` subclasses `Error` with `.status` and `.name`, and existing callers such as `connectSyncAccount` still catch and tolerate `/people/v2` `500` failures.
- held: Attack 10 — Jest router run confirmed `apps/app/src/api/sign-in.ts` and `apps/app/app/sign-in.tsx` fall back cleanly to `'failed'` on `null`/primitive/unknown `403` and `409` bodies without throwing, and render the `not-eligible` line with `numberOfLines` and `ellipsizeMode` unset.
- held: Attack 11 — vitest run confirmed a sole admin who enters an under-13 birthdate via `PUT /me/birthdate` leaves as a `member`, allows a replacement PCO administrator to connect without alerting the departed admin, and returns as a `member` once their birthdate is corrected in Planning Center.
- held: Attack 12 — vitest run confirmed connecting first and second admins on a brand-new church with no seed or sync handles whitespace-only ID token names (falling back to `personId`), unicode names, and alerting when `mention_totals` does not exist yet (badge `0`).
- cleared: Check 13 — `packages/api-types/src/index.ts:625` only adds `'not-eligible'` to `ChurchConnectRefusal['problem']`; `git grep` and `pnpm -r typecheck` verified every producer (`apps/server/src/sign-in.ts`) and consumer (`apps/app/src/api/sign-in.ts`, `apps/app/app/sign-in.tsx`) handles it exhaustively.
- cleared: Check 14 — `apps/server/src/church-directory.ts:1625` guards `roleHolders(churchId)` with `if (!this.tablesExist()) return []`, so calling it on an uninitialized Durable Object never throws or creates tables.

## Verdict

**Not ready to merge** — 1 confirmed break (1 MEDIUM, 0 HIGH, 0 CRITICAL, 0 LOW). The MEDIUM break (Finding 1, merge blocker) is a one-line SQL fix in `apps/server/src/church-directory.ts:1892-1899` so pre-existing departed admin/chat-admin rows from before this deploy cannot resurrect their old role on return. All other 11 executed attacks held and 2 static checks cleared.

## Remediation — 2026-12-23

| Finding    | Commit                                                                                                                            | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Comments added | Verify verdict                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| 1 (MEDIUM) | `b5c4473` phon#76 pre-PR review 3 finding 1: an admin or chat admin who left under an earlier version returns with their old role | red→green: `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-76/repro/vitest.config.ts --root . adv1-legacy-departed-role-resurrection.test.ts` (2 failed, then 2 passed); folded into `apps/server/test/roster-sync.test.ts` as `brings back a departed %s whose row an earlier version left holding the role as a member, ...`, seen red on the unfixed code (`admin` with `canReadOversight: true`, `chat-admin`), green after; `pnpm test` 829 server + 13 app suites green, `pnpm typecheck` and `pnpm lint` green | 0              | proved by execution (MEDIUM, one-line upsert change, departure writers and `connectChurch` untouched) |

### Known regressions, deferred

- None.

### Rework briefs

- None.

## Approach decisions

- Returning-person role reset: the `applyRoster` roster upsert resets `role` to `member` in the same `ON CONFLICT DO UPDATE` whenever the stored row has `left_at IS NOT NULL`, rather than a one-off data migration. It mirrors the departure writes in `recordBirthdate` and `applyRoster`, which already clear the role in the statement that sets `left_at`, so leaving and returning each enforce the invariant in their own write.
