# Pre-PR review: phon#76 Let a Planning Center administrator recover a church's admin

**Branch:** `phon-76-admin-recovery` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `b446de8` (phon#76 Let a Planning Center administrator recover a church's admin) + 0 files with uncommitted changes, 17 files total, +850 / −117
**Reviewed against:** `nick-vogel/phon#76` (issue body and Nick's 2026-12-23 recovery decision comment), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/adr/0001-one-church-registry.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                    | Method                                                                                                                                                                                                                                                                                                                  | Result                                                                                                                                                                                 |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                            | `pnpm check:private --range origin/main..HEAD` (and full-tree `pnpm check:private` with `repro/`)                                                                                                                                                                                                                       | exit 0                                                                                                                                                                                 |
| Lint                                                                     | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                           | exit 0, 332 files checked (334 with `repro/`)                                                                                                                                          |
| Typecheck                                                                | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                  | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                  |
| Server test suite                                                        | `pnpm --filter @phon/server test`                                                                                                                                                                                                                                                                                       | 42 Vitest files (824 tests) and `node --test` unit/config suites pass, including all new tests in `connect.test.ts` and `roster-sync.test.ts`                                          |
| App test suite                                                           | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                                          | 13 Jest suites (67 tests) and app node tests pass, including the new `not-eligible` test in `apps/app/test/router/sign-in-flows.test.tsx`                                              |
| Script test suite                                                        | not run                                                                                                                                                                                                                                                                                                                 | branch touches nothing under `scripts/`                                                                                                                                                |
| Commit metadata and public-repo rules                                    | `git log -1 --format=fuller HEAD`, em-dash grep across all added diff lines                                                                                                                                                                                                                                             | GitHub noreply author/committer, invented test names, no em-dashes, no secrets or home paths                                                                                           |
| Planning Center People API grounding                                     | `developer.planning.center` web search for `Person` attributes (`status`, `inactivated_at`, `site_administrator`, `child`, `birthdate`) and inactive-profile login revocation                                                                                                                                           | confirms `status` (`"active"` / `"inactive"`), `inactivated_at`, `site_administrator`, `child`, `birthdate`, and that setting a profile inactive revokes admin access and blocks login |
| Whole-surface audit (`role`, `left_at`, `connectChurch`, pushes)         | `git grep` across `apps/` and `packages/` for every `people.role` and `people.left_at` write/read, every `sendPushes` caller, and app notification handling                                                                                                                                                             | surfaced Finding 1 (`applyRoster` and `recordBirthdate` set `left_at` without resetting `role = 'member'`)                                                                             |
| Finding 1 executed repro                                                 | `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-76/repro/vitest.config.ts`                                                                                                                                                                                                                 | 2/2 repro tests failed on `b446de8`: departed admin returned with `{ role: 'admin', canReadOversight: true, staffStatus: 200 }` and departed chat-admin returned with `'chat-admin'`   |
| Base checkout oracle (`$BASE` = `16946e8`) & tautology audit (Phase 4.5) | not executed directly at `$BASE` (running Miniflare Vitest at `$BASE` requires a full base checkout and `git worktree add` is disallowed for non-Claude reviewers); verified every added test by reading `git show 16946e8` of `sign-in.ts`, `church-directory.ts`, `roster-sync.ts`, and `apps/app/src/api/sign-in.ts` | 19 of 20 added test cases fail at `$BASE`; 0 removal tests; 0 tautology shapes; 1 test (`apps/server/test/connect.test.ts:681-695`) passes unchanged at `$BASE` (Finding 2)            |

**Overall:** The core recovery and profile-check design matches `phon#76` well: off-roster role holders are read from Planning Center People with fail-safe error handling and an organization-administrator check before acting on 404s, "Connect your church" lets any Planning Center organization administrator add themselves while alerting every existing admin by name without demoting anyone, age eligibility is enforced before any state changes, and all 824 server tests and 67 app router tests pass. However, one HIGH security defect was proved by execution: when the roster sync marks a departed admin or chat admin as left, their `people.role` column stays `'admin'` or `'chat-admin'`, so if their inactive Planning Center profile is later reactivated for a regular volunteer team or small Group, the next sync silently restores their admin role and full private-channel oversight with zero alert to current admins. Fix Finding 1 before opening the PR; Findings 2 and 3 are LOW and optional.

## Confirmed Issues

### 1. A departed admin or chat admin who later rejoins a team or Group silently regains their old role and private-channel oversight — HIGH

- **Location:** `apps/server/src/church-directory.ts:1977` (and symmetric leave write at `apps/server/src/church-directory.ts:284`)
- **Attribution:** pre-existing, exposed. `git show 16946e8:apps/server/src/church-directory.ts | grep -n -A2 'UPDATE people SET left_at'` shows lines 284 and 1942 already set `left_at` without changing `role`. On `$BASE`, `staysWithoutRoster` kept every adult admin and chat admin current forever unless explicitly demoted to `'member'` first, so the bug was reachable only if an under-13 admin was dropped or entered an under-13 birthdate. `b446de8` (`git log --oneline --reverse -S'roster.departed' 16946e8..HEAD`) now sends every off-roster admin and chat admin whose Planning Center profile is `inactive` or `404` through line 1977 without demoting them first, directly exposing privilege resurrection whenever a former staff member returns to church as a volunteer or small-group member.
- **Real-world trigger:** A church office admin (on no team and in no Group) leaves staff; the church marks their Planning Center People profile `inactive`, Phon's roster sync marks them left (`phon#76`), and another Planning Center organization administrator connects the church as the new admin. Later, the former staff member returns as a regular attendee and joins a volunteer Services team or a synced small Group, so church staff reactivates their existing Planning Center People profile without making them a Planning Center organization administrator or promoting them in Phon. On the next 15-minute sync, `applyRoster` sets `left_at = NULL` while leaving `role = 'admin'` intact, silently giving them full admin privileges (including oversight over every private channel, role assignment, session revocation, moderation, and birthdate approval) with no "New admin" push to current admins. The same path silently restores `'chat-admin'` for a departed chat admin.

**Evidence** — `apps/server/src/church-directory.ts:1976-1981` (leaving) and `apps/server/src/church-directory.ts:1892-1899` (returning):

```ts
sql.exec(
  'UPDATE people SET left_at = ? WHERE church_id = ? AND person_id = ?',
  now,
  churchId,
  person_id,
)
```

```ts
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

**Failure mode** — Proved by execution (`docs/reviews/phon-76/repro/f1-departed-role-resurrection.test.ts`):

1. `ivy` (off-roster `admin`) has her Planning Center profile set `inactive` → sync sets `left_at` → `ivy` gets 401 and `ana` connects as the new admin.
2. `ivy`'s profile is reactivated and she is added to the `Welcome` Services team (not a Planning Center organization administrator, not promoted in Phon) → sync clears `left_at` while keeping `role = 'admin'`.
3. `ivy` signs in and calls `/me` and `GET /channels/<staff>/messages` (a private channel she is not in) → receives `{ role: 'admin', canReadOversight: true, staffStatus: 200 }` instead of `{ role: 'member', canReadOversight: false, staffStatus: 404 }`, with zero alert sent to `ana`.
4. The second test proves the identical failure for a departed `chat-admin` (`bo`), who returns with `role: 'chat-admin'` instead of `'member'`.

**Recommended fix** — Clear `role` to `'member'` whenever `left_at` is set in `applyRoster` and `recordBirthdate`, and align the schema comment and `README.md`:

```diff
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
@@ -281,7 +281,7 @@ export class ChurchDirectory extends DurableObject<Env> {
       if (ageGroup(birthdate) !== 'under-13') return
       const before = this.openable(churchId)
       sql.exec(
-        'UPDATE people SET left_at = ? WHERE church_id = ? AND person_id = ?',
+        "UPDATE people SET left_at = ?, role = 'member' WHERE church_id = ? AND person_id = ?",
         new Date().toISOString(),
         churchId,
         personId,
@@ -1974,7 +1974,7 @@ export class ChurchDirectory extends DurableObject<Env> {
           continue
         }
         sql.exec(
-          'UPDATE people SET left_at = ? WHERE church_id = ? AND person_id = ?',
+          "UPDATE people SET left_at = ?, role = 'member' WHERE church_id = ? AND person_id = ?",
           now,
           churchId,
           person_id,
```

Also update the `people.role` schema comment at `apps/server/src/church-directory.ts:2743` (to reflect that leaving clears `role` to `'member'` and connecting a church sets `'admin'`) and state in `README.md:184` that a departed admin or chat admin leaves as a member and returns as a member unless promoted again or reconnecting as a Planning Center organization administrator.

**Remediation brief**

- **Design intent:** `people.left_at IS NOT NULL` means the person has left the church in Phon; their row is retained only so historical messages keep their author name, never to bank elevated privileges across an absence. Anyone who returns through the roster sync (Services team or synced Group) must return as a `'member'`; regaining `'admin'` requires either an explicit promotion by a current admin (`PUT /people/:personId/role`) or a Planning Center organization administrator using "Connect your church" (which alerts every current admin).
- **Full surface:**
  - `apps/server/src/church-directory.ts:1977` (`applyRoster` setting `left_at`)
  - `apps/server/src/church-directory.ts:284` (`recordBirthdate` setting `left_at` for an under-13 entry; the only other writer of `left_at` in `apps/server/src/`)
  - `apps/server/src/church-directory.ts:2743` (`people.role` schema comment)
  - `README.md:184` (`What a sync does` prose on departed admins/chat admins)
  - Regression tests in `apps/server/test/roster-sync.test.ts` (cover both a departed `admin` returning on a team with no oversight access and a departed `chat-admin` returning on a team as `'member'`).
- **Must preserve:**
  - Current admins and chat admins who stay on a team, in a Group, or off-roster with an `active` People profile keep their role across every sync (`apps/server/test/roster-sync.test.ts`, `describe('the roster sync and the people who hold a role')` and `describe("the roster sync and a role holder's Planning Center profile")`).
  - Pending member and oversight socket evictions for a departed admin still record identically: `before = this.openable(churchId)` runs before the update, and `after = this.openable(churchId)` excludes `left_at IS NOT NULL` regardless of `role` (`apps/server/test/roster-sync.test.ts`, `apps/server/test/age-rules.test.ts`, `apps/server/test/oversight.test.ts`).
  - A departed admin who is still a Planning Center organization administrator and intentionally reconnects through "Connect your church" still becomes `'admin'` and alerts every current admin (`connectChurch` at `apps/server/src/church-directory.ts:1604` explicitly sets `role = 'admin', left_at = NULL`; `apps/server/test/connect.test.ts`).
  - Existing member sign-out after leaving (`endSession` at `apps/server/src/church-directory.ts:1675`) and transient-removal socket recovery (`apps/server/test/roster-sync.test.ts:309`) stay untouched because `sessions` rows are not deleted here.
  - Full `pnpm --filter @phon/server test` suite stays green.
- **Do not touch:** `apps/server/src/church-directory.ts:1892-1899` (`applyRoster`'s `ON CONFLICT DO UPDATE` for current roster members must keep not overwriting `role`, so active admins on a team keep their role on every sync), `apps/server/src/church-directory.ts:1603-1609` (`connectChurch`), and `apps/server/src/roster-sync.ts:177-204` (`departedRoleHolders`).
- **Proof:** `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-76/repro/vitest.config.ts` fails 2/2 on `b446de8` (`role: 'admin'`, `canReadOversight: true`, `staffStatus: 200`; and `role: 'chat-admin'`) and must pass 2/2 after the fix, alongside `pnpm --filter @phon/server test`.

### 2. One new server test passes unchanged on `$BASE` and leaves administrator-before-age refusal ordering unpinned — LOW

- **Location:** `apps/server/test/connect.test.ts:681-695`
- **Attribution:** introduced. `git show 16946e8:apps/server/test/connect.test.ts | grep -n 'no role, no session, no alert'` prints nothing; added in `b446de8`.
- **Real-world trigger:** none on HEAD (`apps/server/src/sign-in.ts:175-177` already checks `administrator === null` before `keptOutByAge` and before `directory.connectChurch`, sending no pushes on refusal). LOW, capped for no user path on HEAD (not a removal test and not vacuous, because it catches any future regression that alerts existing admins on a refused non-admin takeover).

**Evidence** — `apps/server/test/connect.test.ts:681-695`:

```ts
it('refuses a person who is not a Planning Center administrator: no role, no session, no alert', async () => {
  const expo = fakeExpoPush()
  const { planningCenter, organizationId } = await churchWithAdmin()

  const ben = await connectChurch(planningCenter, {
    organizationId,
    personId: 'ben',
    administrator: false,
  })

  expect(ben.session.status).toBe(403)
  expect(JSON.parse(ben.sessionBody)).toEqual({ problem: 'not-administrator' })
  expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('member')
  expect(expo.pushes()).toEqual([])
})
```

**Failure mode** — `b446de8`'s commit message states "Red first: the 18 new server tests and the new app test failed on main" and "The administrator check still runs first". On `$BASE` (`16946e8`), `apps/server/src/sign-in.ts:168` already ran `isOrganizationAdministrator` before `directory.connectChurch` and never sent pushes, so this test passes green unchanged against `$BASE`. Additionally, because `ben` has default `child: false` and no under-13 `birthdate`, no test in `connect.test.ts` pins the claimed ordering that a non-administrator who is also marked as a child or under 13 receives `not-administrator` rather than `not-eligible`.

**Recommended fix** — Mark `ben` with `child: true` (or `birthdate: birthdateFor(12)`) in `apps/server/test/connect.test.ts:685-689` so the test pins both the no-alert invariant on an already-connected church and the administrator-before-age refusal order:

```diff
-  it('refuses a person who is not a Planning Center administrator: no role, no session, no alert', async () => {
+  it('refuses a person who is not a Planning Center administrator before the age check: no role, no session, no alert', async () => {
     const expo = fakeExpoPush()
     const { planningCenter, organizationId } = await churchWithAdmin()

     const ben = await connectChurch(planningCenter, {
       organizationId,
       personId: 'ben',
       administrator: false,
+      child: true,
     })
```

**Remediation brief**

- **Design intent:** `POST /auth/connect` checks `readOrganizationAdministrator` before `keptOutByAge` and before `ChurchDirectory.connectChurch`, so a non-administrator (even one People marks as a child or under 13) always gets `403 { problem: 'not-administrator' }` with no role change, no session, and no push alert to existing admins.
- **Full surface:** `apps/server/test/connect.test.ts:681-695`. No production code changes.
- **Must preserve:** All existing assertions in `apps/server/test/connect.test.ts:681-695` (`403`, `{ problem: 'not-administrator' }`, `ben` stays `'member'`, `expo.pushes()` is `[]`) and the full `pnpm --filter @phon/server test` suite.
- **Do not touch:** `apps/server/src/sign-in.ts:175-177` (ordering is already correct) and `apps/server/test/connect.test.ts:484-505` (non-admin refusal on a church with no admin yet).
- **Proof:** `pnpm --filter @phon/server exec vitest run test/connect.test.ts` passes after the edit, and temporarily swapping the administrator check behind the `child` check turns this test red (`not-eligible` instead of `not-administrator`).

### 3. Comment hygiene — LOW (aggregated)

- `apps/server/src/planning-center.ts:171-174` — `The one administrator check: connecting a sync account uses it, and so does connecting a church, which adds the person as an admin.` → `The one administrator check: connecting a sync account, connecting a church (which adds the person as an admin), and the roster sync (before acting on a 404 for a role holder) all use it.`
- `apps/server/src/church-directory.ts:2749-2750` — `-- Set when the roster sync finds the person on no team and in no synced Group, unless their role keeps them, or finds them under 13; a person who left is not known.` → `-- Set when the roster sync finds the person on no team and in no synced Group (unless their role keeps them while their People profile is active), or finds them under 13; a person who left is not known.`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/src/roster-sync.ts:195` (`isOrganizationAdministrator` without 429 retry or rate-limit pacing inside `departedRoleHolders`) — dismissed: `readOrganizationAdministrator` is shared with interactive connect endpoints that must not sleep on a 429, and inside `departedRoleHolders` it is the final Planning Center request for that church and fails safe (`false` adds `gone` to `unread` and leaves role holders untouched until the next 15-minute tick).
- `apps/server/src/planning-center.ts:177-197` (`readOrganizationAdministrator` not checking `me.attributes.status`) — dismissed: Planning Center People documentation confirms inactivating a profile immediately strips administrative access and blocks login, so an inactive account cannot complete OAuth with `site_administrator: true`.
- `apps/server/src/church-directory.ts:1590-1617` (`connectChurch` not storing `administrator.birthdate` in `birthdates`) — dismissed: intentional and pinned by `apps/server/test/connect.test.ts:419-421` (`canCreate: []`); syncing off-roster admin birthdates is tracked separately in `nick-vogel/phon#67`, and a 13–17-year-old org admin with no stored birthdate is already treated as a minor (`isMinor(null) === true`) with no private-channel oversight.
- `apps/server/src/roster-sync.ts:183-184` (`departedRoleHolders` skipping role holders in `roster.people` or `roster.dropped`) — dismissed: matches `phon#76`'s requirement ("role holders that the roster doesn't list"); Services already skips `archived: true` people, and filtering `listed` avoids duplicate `/people/v2/people/:id` requests for Group-only people.
- `apps/server/src/roster-sync.ts:458-483` (`readProfile` returning `profile: PeopleProfile` unused by `departedRoleHolders`) — dismissed: prepares the shared People profile reader referenced by `phon#67` with zero extra network calls and strict `Person`/ID/`status` validation.
- `apps/server/src/sign-in.ts:188-200` (`sendPushes` catch block and PII-free error logging) — dismissed: `sendToExpo` does not catch `fetch` throws, so the catch path is live and proved by `apps/server/test/connect.test.ts:720-744`; logging only `error.name` keeps device tokens, names, and person IDs out of logs while preserving the new admin.
- `apps/server/src/expo-push.ts:171-196` (`newAdminPushes` payload and app push handling) — dismissed: mirrors `birthdateRequestPushes` and `reportPushMessages` verbatim (including `ANDROID_MESSAGES_CHANNEL`, `interruptionLevel: 'active'`, `badge: device.badge`, and `sendPushes` registry ownership check), and `apps/app/src/push.ts` handles received notifications generically without switching on `data.type`.
- `packages/api-types/src/index.ts:625` and `apps/app/app/sign-in.tsx:22` (retaining `already-connected` in `ChurchConnectRefusal` and `OUTCOME_TEXT`) — dismissed: deliberate rollout compatibility for older servers, documented in `README.md:107`, `packages/api-types/src/index.ts:621-622`, and `apps/app/src/api/sign-in.ts:62`.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `docs/adr/0001-one-church-registry.md:19` lists `sendPushes` callers (`Channel.alert`, `moderation.ts`, `birthdates.ts`) and does not yet mention `sign-in.ts` (`connectChurch`); connect-time pushes are rare and negligible under the ADR's load model, so no change is required.
- `apps/server/src/planning-center.ts:188` (`if (!response.ok) return null` in `readOrganizationAdministrator`) does not call `await response.body?.cancel()` as `getPage` and `updateBirthdate` do (pre-existing from `isOrganizationAdministrator`).

## Test quality

Tests added: 20 test cases (8 in `apps/server/test/connect.test.ts`, 11 in `apps/server/test/roster-sync.test.ts`, 1 in `apps/app/test/router/sign-in-flows.test.tsx`; net +18 server tests after removing the superseded `already-connected` server test) · green against `$BASE` (assert nothing new): 1 (`apps/server/test/connect.test.ts:681-695`, verified by reading `git show 16946e8` because `git worktree add` is disallowed for non-Claude reviewers; Finding 2 recommends strengthening it with `child: true` to pin the administrator-before-age ordering) · removal tests: 0 · tautology shapes found: 0 · missing regression coverage: add tests for a departed `admin` and `chat-admin` returning on a Services team as plain `'member'`s with no oversight access (Finding 1).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/server test`, and `pnpm --filter @phon/app test` all pass on `b446de8`.
- **Commit hygiene:** working tree was clean on `b446de8` (`phon#76 Let a Planning Center administrator recover a church's admin`) with a GitHub noreply author/committer. Commit this review doc and its preserved repro (`phon#76 pre-PR review 1`) or remediate Finding 1 first.
- **Likely reviewer asks:** confirm that clearing `role = 'member'` on `left_at` (Finding 1) covers both `applyRoster` and `recordBirthdate` and matches the intended policy when a former staff member returns as a volunteer.

## Verdict

**Not ready to open a PR.** Gate: fix **Finding 1 (HIGH)** (`applyRoster` and `recordBirthdate` leaving `role` as `'admin'` or `'chat-admin'` when marking a person left, allowing silent role and private-channel oversight resurrection if they later return on a team or Group) and add its regression tests. Findings 2 and 3 (LOW) are optional before merge or can be bundled in remediation.
