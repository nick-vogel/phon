# Pre-PR review: phon#74 Read Planning Center before writing a birthdate

**Branch:** `phon-74-birthdate-overwrite` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `a0c18d3` (phon#74 Read Planning Center before writing a birthdate) + 0 files with uncommitted changes, 0 untracked files, 12 files total, +561 / −52
**Reviewed against:** `nick-vogel/phon#74` (Problem, possible fix, Done when), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`, the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`, and the backlog ledger row for phon#74 (verdict `reproduced`, confidence high). No plan, spec or prior review docs exist for phon#74.
**Date:** 2026-12-23
**Reviewer:** 2 code-review agents + base-checkout test audit + verify pass (`--fresh`)

## What was verified and how

| Check                                                         | Method                                                                                             | Result                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint                                                          | `pnpm lint`                                                                                        | exit 0, 333 files                                                                                                                                                                                                                                                                                     |
| Typecheck                                                     | `pnpm typecheck`                                                                                   | exit 0, all workspace packages                                                                                                                                                                                                                                                                        |
| Full suite                                                    | `pnpm test`                                                                                        | exit 0. App: 325 `node --test` + 69 Jest (14 suites). Server: 815 Vitest (42 files) + 16 `node --test`                                                                                                                                                                                                |
| Script suite                                                  | not run                                                                                            | the branch touches nothing under `scripts/`                                                                                                                                                                                                                                                           |
| Private terms                                                 | `pnpm check:private` and `pnpm check:private --range origin/main..HEAD`                            | exit 0 both. Author and committer are the GitHub noreply address. Fixture names (Oli Reyes, Ada Brandt) are invented                                                                                                                                                                                  |
| Base-checkout oracle (Phase 4.5)                              | scratch worktree at `16946e8`, branch test files and `test/support/people.ts` copied in, run there | 14 of 15 new or modified tests red on a real assertion. Green at base: the approval 503 test (`apps/server/test/birthdate-entry.test.ts:769`), see Test quality. `pure.test.ts` fails to import at base, so it was run against a wrong stub of `planningCenterBirthdate` and went red on an assertion |
| Tautology shapes                                              | read every new test                                                                                | no self-computed expectation, mocked unit, call-shaped, snapshot, prose or absence-only test                                                                                                                                                                                                          |
| Mutation: drop the 1900 floor in `planningCenterBirthdate`    | scratch worktree, branch `src`                                                                     | the before-1900 Miniflare test goes red. It guards the floor                                                                                                                                                                                                                                          |
| Mutation: drop `forgetMe()` / `channelsChanged()` after a 409 | `bash docs/reviews/phon-74/repro/mutations.sh`                                                     | every app router test stays green (finding 2)                                                                                                                                                                                                                                                         |
| Mutation: drop the record id check in `readBirthdate`         | same script                                                                                        | `birthdate-entry.test.ts` stays green, 31 of 31 (finding 3)                                                                                                                                                                                                                                           |
| Mutation: drop the photo delete in `recordBirthdate`          | same script                                                                                        | the whole server suite stays green, 815 of 815 (finding 4)                                                                                                                                                                                                                                            |
| 18+ self-entry reads Planning Center                          | `bash docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh`                           | red: `expected [] to deeply equal [ 'oli' ]`. No read happens (finding 1)                                                                                                                                                                                                                             |
| 409 mapping for both routes                                   | read `apps/server/src/worker.ts:143-146`, `:176-177`, `refused` at `:695-707`                      | `'conflict'` is already a `Refusal` and answers 409 on entry and approval                                                                                                                                                                                                                             |
| Live Planning Center                                          | not run                                                                                            | no live access from a review. The fake People API in `test/support/people.ts` answers the JSON:API shape (`data.type`, string `data.id`, `attributes.birthdate`)                                                                                                                                      |

**Overall:** The core fix holds. An under-18 self-entry and an admin's approval now read Planning Center with the sync token first, store the date it holds, drop the request, apply the age rule (under 13 taken out, sockets closed) and answer 409, and the tests for those paths go red at base. Two things stop it from being done as the issue states it: an 18+ self-entry still never reads Planning Center (Done when (2) holds only once an admin approves), and two new safety behaviours (the client cache refresh after a 409 and the record id check) have tests that cannot go red. Zero CRITICAL or HIGH. Fix the three MEDIUMs before opening the PR.

## Approach decisions

- **Read before write:** one helper does the read for every path that may write or store a birthdate, so entry, approval and (after finding 1) the 18+ entry share one token refresh, one read and one conflict branch. Precedent: the branch's own `writeBirthdate` in `apps/server/src/birthdates.ts:78-118`.
- **A failed read on the 18+ path falls back to today's behaviour** (the request stays pending and the alert goes out), because nothing is written there and the approval reads again before any write. On the under-18 and approval paths a failed read stays a 502 that changes nothing, as this branch already does.
- **Planning Center dates:** `planningCenterBirthdate` in `apps/server/src/age.ts:53` is the one parser for a date read from Planning Center, shared by the sync and the read. Keep it.

## Confirmed Issues

### 1. An 18+ self-entry never reads Planning Center, so the person does not get the age rule for the date Planning Center holds — MEDIUM

- **Location:** `apps/server/src/birthdates.ts:38-49`
- **Attribution:** pre-existing, left open by this branch inside the issue's own scope. `git show 16946e8:apps/server/src/birthdates.ts` has the same pending branch with no read. phon#74's Problem names this case ("A date that makes them 18 or older waits for an admin, but the request doesn't show that Planning Center holds a different date"), its possible fix reads "on entry and on approval", and Done when (2) is "The person gets the age rule for the date Planning Center holds". The branch's README narrows the read to "a self-entry under 18 or … an admin's approval", so the narrower scope is documented, not hidden.
- **Real-world trigger:** an admin or chat admin on no team and in no synced Group (the sync never reads their birthdate) whose Planning Center profile holds a date enters an 18+ date in Phon. User path: Settings, birthdate screen, Save. MEDIUM, not higher: nothing is overwritten, and no access is widened, because the approval reads first and answers 409.

**Evidence**

```ts
if (entry.outcome === 'pending') {
  try {
    await sendPushes(env, identity.churchId, birthdateRequestPushes(entry.name, identity.personId, entry.devices))
  } catch (error) { ... }
  return directory.birthdateStatus(identity)
}
```

**Failure mode** — Planning Center holds `1980-05-02` for Oli, Phon holds none. Oli enters a date 30 years back: Phon answers 200 with a pending request, pushes "Birthdate to approve" to every admin, and keeps Oli a minor. Only an admin's approval reads Planning Center, and it answers 409 ("Planning Center already has a birthdate for Oli Reyes"). If the admin declines instead, Planning Center is never read and Oli stays a minor in Phon for good. If Planning Center holds an under-13 date, the person stays in Phon until an admin approves. Proved by `docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh`: `people.reads()` is `[]`.

**Recommended fix** — split the read out of `writeBirthdate` and call it on the pending path too:

```ts
  if (entry.outcome === 'pending') {
    if ((await heldBirthdate(env, directory, identity, identity.personId)) === 'conflict') {
      return 'conflict'
    }
    try {
```

```ts
async function heldBirthdate(
  env: Env,
  directory: Directory,
  identity: Identity,
  personId: string,
): Promise<{ accessToken: string } | 'conflict' | WriteRefusal> {
  let accessToken: string | null
  try {
    accessToken = await directory.syncAccessToken(identity.churchId)
  } catch (error) {
    console.error(`Refreshing ${identity.churchId}'s sync token for a birthdate failed`, error)
    return 'write-failed'
  }
  if (accessToken === null) return 'unavailable'
  const existing = await readBirthdate(personId, accessToken)
  if (existing === 'failed') {
    console.error(
      `Reading ${personId}'s birthdate from Planning Center in ${identity.churchId} failed`,
    )
    return 'write-failed'
  }
  if (existing !== null) {
    await directory.recordBirthdate(identity.churchId, personId, existing)
    if (ageGroup(existing) === 'under-13') {
      await closeLostSockets(env, directory, identity.churchId)
    }
    return 'conflict'
  }
  return { accessToken }
}

async function writeBirthdate(
  env: Env,
  directory: Directory,
  identity: Identity,
  personId: string,
  birthdate: string,
): Promise<'written' | 'conflict' | WriteRefusal> {
  const held = await heldBirthdate(env, directory, identity, personId)
  if (typeof held === 'string') return held
  if (!(await updateBirthdate(personId, birthdate, held.accessToken))) {
    console.error(`Planning Center refused ${personId}'s birthdate in ${identity.churchId}`)
    return 'write-failed'
  }
  await directory.recordBirthdate(identity.churchId, personId, birthdate)
  return 'written'
}
```

`birthdateEntry` has already stored the request when the read runs, and `recordBirthdate` deletes it in the conflict branch, so a conflict leaves no request and sends no push. Update the `enterBirthdate` doc comment and the README `PUT /me/birthdate` bullet to say an 18+ entry is read first too, and that a failed read or a missing sync connection there still leaves it pending.

**Remediation brief**

- **Design intent:** Planning Center is the one source of a birthdate. Before Phon writes one, or asks an admin to approve one, it reads the person with the sync account's token, and a date Planning Center holds wins: it is stored, any request is dropped, the age rule applies, and the answer is 409. The 18+ path writes nothing, so a read it cannot make (no sync connection, Planning Center down) must not block the entry: the approval reads again before any write.
- **Full surface:** `apps/server/src/birthdates.ts:38-49` (pending branch), `:78-118` (`writeBirthdate`, split into `heldBirthdate` plus the write), `:23-28` (`enterBirthdate` doc), `README.md:200` (`PUT /me/birthdate` bullet) and `README.md:204` (last sentence, "one with none on file is a minor until an 18+ birthdate they enter is approved by another admin", which then no longer holds). Tests in `apps/server/test/birthdate-entry.test.ts`, describe "when Planning Center already holds a birthdate before a write".
- **Must preserve:**
  - An 18+ entry in a church with no sync connection still answers 200 and stays pending: `birthdate-entry.test.ts:769` enters one at `:778`.
  - A failed read on the 18+ path still stores the request and still pushes the alert. Add a test where `people.refuseNextRead(500)` precedes an 18+ entry and the request and push both still happen (repo rule test-every-fallback-path).
  - "alerts no one again for the same birthdate" in the 18+ describe (`:326` onward) keeps alerting no one.
  - Two tests in the 18+ describe assert `expect(peopleCalls()).toEqual([])` after an 18+ entry ("stays pending, alerts the admins…" and "is cleared by a decline, with nothing written"). With the fix one GET happens, so change each to assert that no `PATCH` was sent (filter `peopleCalls()` by method, or `people.writes()` is `[]`), keeping what each one states: nothing is written while pending or after a decline.
  - Other suites that enter an 18+ birthdate without a fake People `GET` stub (`avatars.test.ts`, `age-rules.test.ts`, `small-group-sync.test.ts`) hit the fail-closed network guard, the read answers `'failed'`, and the entry stays pending as today. Run the whole server suite.
  - The under-18 and approval paths keep their 502 on a failed read and 503 with no sync connection, as the existing new tests pin.
- **Do not touch:** the 409 mapping in `worker.ts` (dismissed below). The `birthdateEntry` conflict check at `church-directory.ts:217`.
- **Proof:** `bash docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh` is red now and must be green after the fix. Copy its test into the "when Planning Center already holds a birthdate before a write" describe as the permanent regression test, and also assert that no push went out on the conflict.
- **Decision for Nick:** this widens the read to the 18+ entry, as the issue's possible fix says. If Nick accepts the README's narrower scope instead, move this finding to Reviewed and Dismissed with that reason, and leave the code.

### 2. The client cache refresh after a 409 has no test, and it is skipped when the reload fails — MEDIUM

- **Location:** `apps/app/app/birthdate.tsx:74-82`
- **Attribution:** introduced. `git log --oneline -S'channelsChanged()' 16946e8..HEAD -- apps/app/app/birthdate.tsx` prints `a0c18d3`.
- **Real-world trigger:** the same off-roster chat admin as finding 1 enters an under-18 date, Planning Center holds an adult one, the server answers 409 and unlocks adult channels. The channel list and the cached member (photo) must refresh without a restart. MEDIUM, capped: a stale display, not wrong data.

**Evidence**

```ts
if (error instanceof ServerError && error.problem === 'conflict') {
  try {
    setLoad({ state: 'loaded', status: await getBirthdate() })
    forgetMe()
    channelsChanged()
  } catch {
    // Leave the conflict notice on screen if reloading fails, or let a 401 clear the session.
  }
}
```

**Failure mode** — deleting the `forgetMe()` and `channelsChanged()` lines keeps all three tests in `apps/app/test/router/birthdate-conflict.test.tsx` green (`bash docs/reviews/phon-74/repro/mutations.sh`, "finding 2: green (missed)"), so the refresh can break unnoticed. Separately, the server has already stored the Planning Center date by the time the 409 arrives, but if the reload `getBirthdate()` fails for a reason other than 401 (a dropped connection), the two calls never run and the channel list and member stay stale.

**Recommended fix**

```ts
if (error instanceof ServerError && error.problem === 'conflict') {
  forgetMe()
  channelsChanged()
  try {
    setLoad({ state: 'loaded', status: await getBirthdate() })
  } catch {
    // Leave the conflict notice on screen if reloading fails, or let a 401 clear the session.
  }
}
```
Then add a router test that observes the refresh: start the app where the channel list is mounted (`initialUrl: '/'`, which reads `GET /channels` through `getChannels` in `apps/app/app/index.tsx:140` and listens for `channelsChanged`), open the birthdate screen, answer the `PUT` with 409, and assert that `serverRequests` from `apps/app/test/router/fakes.ts:80` holds a second `GET /channels`. Add a case where the reload answers 500 and the second `GET /channels` still happens.

**Remediation brief**

- **Design intent:** a 409 on the birthdate screen means the server has already stored the date Planning Center holds, which can change the person's age group and so their channels and photo. The client drops what it cached about the member and the channels on every 409, whatever the reload does. A 401 on the reload still clears the session through `checked()` in `apps/app/src/api/client.ts:117-119`.
- **Full surface:** `apps/app/app/birthdate.tsx:74-82`, `apps/app/test/router/birthdate-conflict.test.tsx`.
- **Must preserve:** the three tests in `birthdate-conflict.test.tsx` (date reloaded with the notice, sign-out on a 401 reload, approval conflict). The success path at `birthdate.tsx:71` calls neither function, and keeps not calling them. The notice from `describeSave` at `:206-208`.
- **Do not touch:** the list refresh on the approval screen (`birthdate-requests.tsx`, `decide` calls `refresh()` after every outcome, dismissed below).
- **Proof:** `bash docs/reviews/phon-74/repro/mutations.sh` prints "finding 2 … red (caught)" after the fix, and `pnpm --dir apps/app exec jest test/router/birthdate-conflict.test.tsx` passes.

### 3. The wrong-record case in the 502 test cannot catch a broken id check, and the other read fallbacks are untested — MEDIUM

- **Location:** `apps/server/test/birthdate-entry.test.ts:751`, guarding `apps/server/src/planning-center.ts:258-273`
- **Attribution:** introduced. Both lines arrive in `a0c18d3`.
- **Real-world trigger:** none known from Planning Center itself, which answers the record asked for. The rating is MEDIUM because the test claims coverage it does not have (tautology audit severity), and the guard it fails to pin protects against storing another person's birthdate, a data-corruption class.

**Evidence**

```ts
people.refuseNextRead(() => Response.json({ data: { type: 'Person', id: 'other' } }))
expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)
```
The body has no `attributes`, so with the id check deleted, the `typeof attributes !== 'object'` check at `planning-center.ts:268` still answers `'failed'`.

**Failure mode** — replacing `(person as Resource).id !== personId` with `false` keeps `birthdate-entry.test.ts` 31 of 31 green (`bash docs/reviews/phon-74/repro/mutations.sh`, "finding 3: green (missed)"). The `type !== 'Person'` check, the `catch` around the fetch, the `catch` around `response.json()` and the attributes check have no case at all.

**Recommended fix** — in the 502 test, give each malformed answer a valid birthdate so that only the guard under test can refuse it, and add the missing shapes:

```ts
people.refuseNextRead(() =>
  Response.json({ data: { type: 'Person', id: 'other', attributes: { birthdate: '1980-05-02' } } }),
)
expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

people.refuseNextRead(() =>
  Response.json({
    data: { type: 'Household', id: 'ned', attributes: { birthdate: '1980-05-02' } },
  }),
)
expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

people.refuseNextRead(() => new Response('not json', { status: 200 }))
expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)
```
Keep the existing `readBirthdate(churchId, 'ned')` and `people.writes()` checks after them, which show nothing changed.

**Remediation brief**

- **Design intent:** `readBirthdate` answers `'failed'` for anything that is not this person's Planning Center record, so Phon never stores a date read from the wrong record or from a garbled answer, and the caller answers 502 with nothing changed.
- **Full surface:** `apps/server/test/birthdate-entry.test.ts:739-767` (the 502 test). No production change.
- **Must preserve:** the 500, 404 and 429 cases already in that test, and its closing assertions that the stored birthdate, the pending request and `people.writes()` are unchanged.
- **Do not touch:** `readBirthdate`'s guards themselves (`planning-center.ts:258-273`), which are correct.
- **Proof:** `bash docs/reviews/phon-74/repro/mutations.sh` prints "finding 3 … red (caught)" after the fix.

### 4. `recordBirthdate` now deletes a stored photo for a non-adult date, a change the commit does not declare and no test covers — LOW

- **Location:** `apps/server/src/church-directory.ts:283-285`, doc at `:259-264`
- **Attribution:** introduced. `git show 16946e8:apps/server/src/church-directory.ts | grep -n "DELETE FROM avatars"` shows only the sync's deletes. The commit message of `a0c18d3` does not mention photos.
- **Real-world trigger:** none outside a race. A photo is stored only by the sync, together with an adult birthdate (`church-directory.ts:1892-1906`), and `birthdateEntry` refuses anyone with a stored birthdate (`:217`), so both callers reach `recordBirthdate` only for someone with no stored birthdate and so no photo. The delete fires only if a sync stores an adult date and photo between the entry check and the write, and then the next sync would clear the photo anyway (`syncedAvatar` keeps one only for an adult). LOW, capped: no user path.

**Evidence**

```ts
if (group !== 'adult' && this.tableExists('avatars')) {
  sql.exec('DELETE FROM avatars WHERE church_id = ? AND person_id = ?', churchId, personId)
}
```

**Failure mode** — not a wrong result: a guard the branch adds outside the issue's scope, with no test (deleting it keeps 815 of 815 server tests green, `mutations.sh` "finding 4") and no word in the commit message, against the repo rules whole-surface-of-a-change (a behaviour change is declared) and leave-the-code-better (out-of-path changes go in an issue).

**Recommended fix** — remove the three lines and the sentence "Any stored photo is deleted when the birthdate does not make them an adult." from the doc comment at `:260-261`, and restore `if (ageGroup(birthdate) !== 'under-13') return` with the `const group` line dropped.

**Remediation brief**

- **Design intent:** the sync is the one writer of photos, and it keeps a photo only for a person whose synced birthdate makes them an adult (phon#80 added the clear for a date before 1900). `recordBirthdate` stores a birthdate and, under 13, takes the person out; it does not manage photos.
- **Full surface:** `apps/server/src/church-directory.ts:259-264` (doc), `:268` (`const group`), `:283-286`.
- **Must preserve:** the under-13 branch (left_at, pending evictions) and the request delete, pinned by the "takes the person out…" tests in `birthdate-entry.test.ts` and by `apps/server/test/avatars.test.ts`.
- **Do not touch:** the sync's photo deletes at `church-directory.ts:1892-1924`.
- **Proof:** `git grep -n "DELETE FROM avatars" apps/server/src/church-directory.ts` lists only lines inside `applyRoster` (around `:1895`, `:1910`, `:1916`), and `pnpm --dir apps/server test` passes.
- **If Nick wants the guard kept** (a non-adult date never sits beside a photo, at every birthdate write), keep it, test it at the Durable Object seam by seeding a photo row and recording a minor date, and name it in the PR body. Rewrite this brief if so.

### 5. Comment hygiene — LOW (aggregated)

- `apps/server/src/worker.ts:711-712` — "502 when Planning Center refused the write." → "502 when Planning Center refused the read or the write."
- `apps/server/src/birthdates.ts:23-28` — the `enterBirthdate` doc says "after checking that Planning Center holds none" and stops → add the conflict outcome as `approveBirthdate`'s doc at `:60-65` has it: "When Planning Center already holds a birthdate, that one is stored, the age rule is applied, and this answers `conflict`." (If finding 1 is fixed, this doc is rewritten there instead.)
- `README.md:204` — "one with none on file is a minor until an 18+ birthdate they enter is approved by another admin" → "… until an 18+ birthdate they enter is approved by another admin, or Phon reads one from Planning Center when they enter or an admin approves a birthdate". (If finding 1 is fixed, this sentence is rewritten there instead.)

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `'conflict'` reaching the HTTP layer — already a member of `Refusal`, mapped to 409 by `refused` in `worker.ts:705` for both routes; the types check.
- Double socket close on an under-13 self-entry that hits a conflict — `writeBirthdate` closes only when Planning Center's date is under 13, and `enterBirthdate` returns before its own `closeLostSockets`. An under-13 entry against an adult Planning Center date keeps the person, which is right.
- The strict `id === personId` check giving false 502s — Planning Center's JSON:API ids are strings (`Resource.id: string`), and `personId` is the caller's own ID or one matched to a stored row.
- Approval for a person who left before the read — `approvalOf` requires a current person with a request; only a race reaches `recordBirthdate`, which then does nothing.
- The read being unpaced and unretried — mirrors `updateBirthdate` and the rule for reads a person waits on (`findEmailOwners`, `retries: 0, pace: false`); a 429 answers 502 and changes nothing, tested.
- `roster-sync.ts` `birthdateOf` refactor — the shared helper holds the same expression; behaviour unchanged.
- `forgetMe()` / `channelsChanged()` themselves — needed: a 409 can turn a minor into an adult, which unlocks channels and the photo. Only their test and their placement are finding 2.
- "let a 401 clear the session" (`birthdate.tsx:80`) — accurate: `checked()` in `client.ts:117-119` clears the session on 401, and an under-13 conflict makes the session's person unknown.
- The approval screen's list refresh after a 409 — not new, `decide` already calls `refresh()` after every outcome; the commit's claim is true.
- The new conflict notice in the loaded state (`birthdate.tsx:137`) — no stale or duplicate notice: the first load starts with none and a save clears it before the request.

## Minor / nits

- A 409 answers even when Planning Center holds exactly the date entered or approved (`birthdates.ts:106`). The stored result is what was asked for, but the person or admin sees the conflict notice. Optional: treat an equal date as written.
- The approval conflict shows in the error tone (`birthdate-requests.tsx`, `decide` sets `failed: true`) although nothing failed.
- Read then write is check-then-act: a staff edit in Planning Center between the GET and the PATCH is still overwritten. The window is one round trip.
- In "refuses a team volunteer entry when staff added a birthdate since the last sync…", `services.setBirthdate('ned', held)` has no effect because no sync runs after it.
- `refuseNextRead` in `test/support/people.ts` uses one queue for every person ID; harmless today.

## Test quality

Tests added or modified: 15 (9 new and 2 modified Miniflare tests in `birthdate-entry.test.ts`, 1 unit test in `pure.test.ts`, 3 router tests in `birthdate-conflict.test.tsx`). Red against `$BASE` on a real assertion: 14. Green against `$BASE`: 1, "answers 503 and keeps the request when approving in a church with no sync connection" (`birthdate-entry.test.ts:769`). `git log -S` shows it came in with `a0c18d3`, not as an earlier finding's proof. It covers an approval path base never tested and is not vacuous, so keep it, but it is not evidence for the read-first change; finding 1's fix makes it pin the 18+ no-connection entry as well. Tautology shapes found: 0. Removal tests: 0. Tests that cannot go red for the rule they state: the wrong-record case (finding 3) and the missing refresh assertion (finding 2).

## Before opening the PR

- **CI readiness:** lint, typecheck and the full suite are green at `a0c18d3`. Rerun all three after remediation.
- **Commit hygiene:** commit this doc and `docs/reviews/phon-74/repro/` as `phon#74 pre-PR review 1`. Remediation commits follow `/pr-review-remediate`, one per finding.
- **Likely reviewer asks:** why an 18+ entry is not read (finding 1, or the Decision for Nick line), and what the photo delete is for (finding 4).

## Verdict

**Not ready.** Gate before the PR opens: findings 1, 2 and 3 (MEDIUM). Finding 4 and the comment hygiene batch are LOW and can land in the same remediation or as follow-ups. If Nick accepts the README's narrower scope for the 18+ entry, finding 1 moves to Dismissed and the gate is findings 2 and 3.

## Remediation — 2026-12-23

| Finding    | Commit                                                                                                  | Proof                                                                                | Comments added                                        | Verify verdict                         |
| ---------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------- |
| 1 (MEDIUM) | `64bad5b` phon#74 pre-PR review 1 finding 1: read Planning Center on 18+ self-entry too                 | red->green: `bash docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh` | 8 (updated `enterBirthdate` JSDoc requested by brief) | proved by execution                    |
| 2 (MEDIUM) | `f25ebe6` phon#74 pre-PR review 1 finding 2: refresh member and channel caches on every 409 and test it | red->green: `bash docs/reviews/phon-74/repro/mutations.sh` (finding 2: red (caught)) | 0                                                     | proved by execution                    |
| 3 (MEDIUM) | `d19f0fb` phon#74 pre-PR review 1 finding 3: strengthen readBirthdate validation and fallback tests     | red->green: `bash docs/reviews/phon-74/repro/mutations.sh` (finding 3: red (caught)) | 0                                                     | proved by execution                    |
| 4 (LOW)    | deferred                                                                                                | n/a                                                                                  | n/a                                                   | deferred (below MEDIUM, in end report) |
| 5 (LOW)    | deferred (entries 2 and 3 superseded by finding 1)                                                      | n/a                                                                                  | n/a                                                   | deferred (below MEDIUM, in end report) |

### Known regressions, deferred

None.
