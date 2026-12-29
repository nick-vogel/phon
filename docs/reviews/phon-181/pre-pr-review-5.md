# Pre-PR review: phon#181 Fix six small server faults from the code audit (adversarial)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `ea5c5ae` (phon#181 Review 4: write the finding's heading in the review format) + 0 files with uncommitted changes, 0 untracked, 28 files total, +1354 / −119
**Reviewed against:** phon#181, `AGENTS.md`, `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

The earlier review docs in this folder were not used as a source of attacks. While looking up the house format, the reviewer did see their headings and the first 40 lines of review 4. Finding 2 below is the same defect as review 4's finding 1, and review 1's finding 4 has a heading close to finding 3 here. Neither body was read, so compare before filing.

## What was verified and how

"Base" and "patched" runs used copies of the trees in a temporary folder, on Node 26.3.0, with the worktree's `node_modules`. The base copy ran with this branch's `church.ts` and `bindings.ts` test helpers.

| Check                                                                           | Method                                                                                                               | Result                                                                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1. Approval whose write reaches Planning Center late, against an under-18 entry | `repro/slow-approval-over-under-18.test.ts` at HEAD and on the base                                                  | Broke on both: the entry answers 200, then the adult date replaces it (finding 1)                    |
| 2. Refused under-18 entry, as the app shows it                                  | `repro/refused-entry-stale-pending.test.tsx` at HEAD                                                                 | Broke: the dropped date is still shown as waiting (finding 2)                                        |
| 3. Channel lost, list loaded, given back, lost again                            | `repro/badge-lost-twice.test.ts` at HEAD and on the base                                                             | Broke on both: badge 1, expected 2 (finding 3)                                                       |
| 4. Failed eviction, two list loads at once, channel given back, list load, sync | Scratch Vitest test                                                                                                  | Held                                                                                                 |
| 5. Channel names: Greek, Cyrillic, `Großgruppe`/`GROSSGRUPPE`, `İzmir`/`izmir`  | Scratch Vitest test at HEAD and on the base                                                                          | Held for case. The last two pairs are still accepted, see the dismissals                             |
| 6. Seven broken escapes on 19 routes                                            | Scratch Vitest test                                                                                                  | Held: 404 signed in, 401 signed out                                                                  |
| 7. Two approvals at once, no body, malformed bodies                             | Scratch Vitest test                                                                                                  | Held                                                                                                 |
| 8. Push cut, 20,000 random texts of mixed emoji, flags, accents and Hangul      | Scratch Node script over `pushMessages`                                                                              | Held: 0 bad cuts                                                                                     |
| Branch tests at HEAD                                                            | `birthdate-entry`, `badge`, `broken-escape`, `connect`, `channel-creation`, and the Node unit tests                  | 157 Vitest and 23 Node tests pass                                                                    |
| Recommended fixes, all three applied together in a copy                         | The repros; `birthdate-entry` and `badge`                                                                            | All 3 repros pass, 73 of 73 pass                                                                     |
| Same copy, before finding 1's `endApproval` call got its own `catch`            | Also `roles`, `oversight`, `channel-creation`, `live-messages`; the app's `birthdate-conflict`; server and app types | 165 Vitest and 9 Jest tests pass, types pass. Server types were run again on the final diff and pass |
| Full suites, lint of the fixes, a phone, the real Planning Center               | Not run                                                                                                              | The suites above cover the changed units. No device or credentials were used                         |

**Overall:** The six faults in the ticket are fixed for the cases the ticket names. One race remains in approvals: a minor can be told their birthdate is saved and then be recorded as an adult. The base has it too, and this branch narrows it, but the README now says it cannot happen. Fix it before the merge.

## Confirmed Issues

### 1. A slow approval still writes the adult date over an under-18 birthdate Phon said it saved — MEDIUM

- **Location:** `apps/server/src/birthdates.ts:91-95`
- **Attribution:** pre-existing, narrowed by this branch. On the base, `approveBirthdate` reads the request once, then reads and writes Planning Center, so the window was the read and the write. At HEAD it is the write alone. The claim that the race is closed is new: `32dbe81` (phon#181 pre-PR review 3 finding 1) added "an approval under way cannot write the adult date over the new one" to `README.md:222`, and the same claim at `apps/server/src/church-directory.ts:227-228`.
- **Real-world trigger:** a person enters an adult birthdate by mistake, an admin taps Approve, and the person saves the corrected under-18 date while the approval's `PATCH` is on its way. The person's own read and write must both finish before that `PATCH` takes effect. That is a rare overlap of a slow call with a correction. It is MEDIUM and not LOW because the path uses only ordinary actions, and the result is a wrong age group with no error to anyone. It is not HIGH because of that timing.

**Evidence**

```ts
  const waiting = await directory.approvalOf(identity, personId, seen)
  if (typeof waiting === 'string') return waiting
  const { birthdate } = waiting
  const stored = await storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
```

**Failure mode** — Ned's adult date is waiting. The approval passes its second check and sends its `PATCH`. Ned enters a date that makes him 15: Phon drops the request, reads no birthdate, writes his date and answers 200 with `ageGroup: 'minor'`. The approval's `PATCH` then takes effect. In the run, Planning Center took both writes, the under-18 one first, and after the next sync Phon held the adult date. An adult may open the open channels, small groups and private channels a minor may not.

**Recommended fix** — Keep the approval's claim on the person in the directory's memory while the write runs. An entry made in that time is refused as `write-failed`, which the app already shows as "could not be saved. Try again." Put `startApproval` and `endApproval` after `approvalOf`, so its doc comment stays on it.

```diff
--- a/apps/server/src/birthdates.ts
+++ b/apps/server/src/birthdates.ts
-  const waiting = await directory.approvalOf(identity, personId, seen)
+  const waiting = await directory.startApproval(identity, personId, seen)
   if (typeof waiting === 'string') return waiting
   const { birthdate } = waiting
-  const stored = await storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
-  return stored === 'written' ? 'approved' : stored
+  try {
+    const stored = await storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
+    return stored === 'written' ? 'approved' : stored
+  } finally {
+    try {
+      await directory.endApproval(identity.churchId, personId)
+    } catch (error) {
+      console.error(`Ending ${personId}'s approval in ${identity.churchId} failed`, error)
+    }
+  }
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
   private readonly evictionMarks = new Map<string, string>()
 
+  private readonly approvalWrites = new Map<string, number>()
+
-  birthdateEntry(identity: Identity, birthdate: unknown): BirthdateEntry | Refusal {
+  birthdateEntry(
+    identity: Identity,
+    birthdate: unknown,
+  ): BirthdateEntry | Refusal | 'write-failed' {
     const person = this.currentPerson(identity)
     if (person === null) return 'not-known'
     if (!isBirthdate(birthdate)) return 'invalid'
     if (this.birthdateOf(identity) !== null) return 'conflict'
+    const writingUntil = this.approvalWrites.get(`${identity.churchId}\n${identity.personId}`) ?? 0
+    if (writingUntil > Date.now()) return 'write-failed'
     const group = ageGroup(birthdate)
     const sql = this.ctx.storage.sql
+  startApproval(
+    identity: Identity,
+    personId: string,
+    seen?: string,
+  ): { birthdate: string } | Refusal | 'changed' {
+    const waiting = this.approvalOf(identity, personId, seen)
+    if (typeof waiting !== 'string') {
+      const pair = `${identity.churchId}\n${personId}`
+      this.approvalWrites.set(pair, Date.now() + APPROVAL_WRITE_MS)
+    }
+    return waiting
+  }
+
+  endApproval(churchId: string, personId: string): void {
+    this.approvalWrites.delete(`${churchId}\n${personId}`)
+  }
+
+const APPROVAL_WRITE_MS = 60_000
```

**Remediation brief**

- **Design intent:** Planning Center is the one source of a birthdate, and Phon never writes over one it holds. It reads first, but Planning Center offers no conditional write here, so two writers that both read "none" can both write. The church directory is the one place both writers pass, so the order is settled there. Correct behaviour: a person told 200 for an under-18 date is never left with the adult one.
- **Full surface:** `apps/server/src/birthdates.ts:41` (the entry) and `:87-95` (the approval); `apps/server/src/church-directory.ts:233` (`birthdateEntry`) and `:410` (`approvalOf`, still used by the first check and by `declineBirthdate` at `:427`); the comments at `birthdates.ts:70-79` and `church-directory.ts:225-231`; `README.md:222`. The app needs no change: `apps/app/app/birthdate.tsx` shows a 502 as "Try again".
- **Must preserve:** an entry made while the approval is still reading replaces or drops the request, and the approval then stops (the three tests in "a birthdate entered while an approval waits on Planning Center", `apps/server/test/birthdate-entry.test.ts`). A failed approval keeps the request. No stored table changes. The refusal comes before the entry drops or replaces a request, so an entry refused this way leaves the request as it was.
- **Changed on purpose:** an entry of another adult date during the write now answers 502. At HEAD it answers 200 and is then deleted by `recordBirthdate`.
- **What the fix leaves open:** the claim is in memory and lasts 60 seconds. A directory restart during the write, a write longer than 60 seconds, or two admins approving in the same moment (the first to end clears the claim) reopens the window. State that in the comment and the README in place of "cannot".
- **Conflict to settle first:** review 4's Approach decisions says "No claim, lock or table is added". This fix overturns that decision for an in-memory claim, because the run shows the race it left open.
- **Do not touch:** the second check itself. It closes the wider window during the read.
- **Proof:** from the repo root, `pnpm --dir apps/server exec vitest run --root . --config ../../docs/reviews/phon-181/repro/vitest.config.ts slow-approval`. It fails now and passes with the diff.

### 2. After a refused under-18 entry, the app still says the dropped date waits for an admin — LOW

- **Location:** `apps/app/app/birthdate.tsx:64-70`
- **Attribution:** introduced. `32dbe81` made an under-18 entry drop the waiting request before Planning Center is asked. On the base a failed entry kept it, so the screen was right.
- **Real-world trigger:** a person with an adult date waiting enters an under-18 one, and Planning Center refuses the write or the church has no sync connection. The screen also says the save failed, so most people try again. It is a wrong line of text, corrected when the screen is opened again.

**Evidence**

```tsx
      setNotice(describeSave(error))
      if (error instanceof ServerError && error.problem === 'conflict') {
```

**Failure mode** — `PUT /me/birthdate` answers 502 and the request is gone, but the screen still reads "You entered April 3, 1990. An admin at your church approves it before it is added to your Planning Center profile." Someone who stops there waits for an approval no admin can give.

**Recommended fix**

```diff
       setNotice(describeSave(error))
-      if (error instanceof ServerError && error.problem === 'conflict') {
+      const problem = error instanceof ServerError ? error.problem : null
+      if (problem === 'conflict') {
         forgetMe()
         channelsChanged()
+      }
+      if (problem === 'conflict' || problem === 'unavailable') {
         try {
           setLoad({ state: 'loaded', status: await getBirthdate() })
         } catch (reloadError) {
-          if (reloadError instanceof ServerError && reloadError.problem === 'not-found') {
+          if (
+            problem === 'conflict' &&
+            reloadError instanceof ServerError &&
+            reloadError.problem === 'not-found'
+          ) {
```

**Remediation brief**

- **Design intent:** the server decides what an entry does, and the screen shows what the server holds. A 502 and a 503 both reach the screen as `unavailable`.
- **Full surface:** `apps/app/app/birthdate.tsx:64-80`, the one screen that shows a person their own pending date.
- **Must preserve:** on a 409, the member and channel caches are refreshed even when the reload fails, and a reload that answers 404 shows the signed-out page (`apps/app/test/router/birthdate-conflict.test.tsx`). The typed month, day and year stay in the fields. When the reload fails, the old text and the notice stay.
- **Do not touch:** the server's early drop of the request. It is what stops an approval that is still reading.
- **Side effect:** Save stays busy until the reload ends, which is longer on a dead network.
- **Proof:** from the repo root, `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-181/repro/jest.config.cjs refused-entry-stale-pending`. It fails now and passes with the diff.

### 3. A channel lost, given back and lost again takes its unread mentions from the badge twice — LOW

- **Location:** `apps/server/src/worker.ts:736-740`, with `evicted` in `apps/server/src/church-directory.ts:2740`
- **Attribution:** pre-existing, untouched. The repro gives the same wrong badge on the base.
- **Real-world trigger:** an admin takes someone out of a private channel, puts them back, and takes them out again, and the person does not load their channel list between the last two changes. The badge is then too low until their next list load.

**Evidence**

```ts
  const set = await directory.setChannelMembers(identity, channelId, body?.personIds)
  if (set !== 'set') return refused(set)
  await closeLostSockets(env, directory, identity.churchId)
```

**Failure mode** — the first loss takes the channel's unread mentions out of the total. Giving the channel back does not add them again, though they are still unread. The second loss takes them once more, now out of other channels' mentions. In the run, two unread mentions in general gave a badge of 1.

**Recommended fix** — Set the total again for each person a member change adds, through the same list read their app makes.

```diff
+  const before = await directory.channelMembers(identity, channelId)
   const set = await directory.setChannelMembers(identity, channelId, body?.personIds)
   if (set !== 'set') return refused(set)
   await closeLostSockets(env, directory, identity.churchId)
+  const after = await directory.channelMembers(identity, channelId)
+  if (typeof before !== 'string' && typeof after !== 'string') {
+    for (const personId of after.personIds) {
+      if (before.personIds.includes(personId)) continue
+      await channelList(env, { churchId: identity.churchId, personId })
+    }
+  }
```

**Remediation brief**

- **Design intent:** the total is a running count that each list load replaces with the true sum. Between loads, every change must add and take the same mentions.
- **Full surface:** `apps/server/src/worker.ts:721-741` is the only place an admin gives a private channel back. A roster sync, a role change and an approved birthdate can also give channels back, and this diff does not cover them.
- **Must preserve:** `closeLostSockets` runs first, so a pair still pending from an earlier loss is cleared before the new sum is stored. The answer stays 204 when a summary cannot be read, since `channelList` logs that and goes on. A failed call to the directory in the added lines would turn the 204 into a 500 after the change is stored, so catch and log it.
- **Do not touch:** `setMentionTotal`. It is right for the case the ticket names.
- **Cost:** one list read per person added, one after another. Weigh that against a badge that is wrong until the next list load.
- **Proof:** from the repo root, `pnpm --dir apps/server exec vitest run --root . --config ../../docs/reviews/phon-181/repro/vitest.config.ts badge-lost-twice`. It fails now and passes with the diff.

## Reviewed and Dismissed

- held: a failed eviction, two list loads at once, the channel given back, one more list load and a sync leave the badge at the true sum.
- held: a list load before, during and after the eviction takes nothing twice, and the sockets still close (`badge.test.ts` at HEAD).
- held: Greek with a final sigma and Cyrillic names are refused as duplicates in another case. `Großgruppe` then `GROSSGRUPPE`, and `İzmir` then `izmir`, are both still accepted, as on the base. `comparableName` promises lower case, and by that rule these are different spellings. Folding `ß` to `ss` would also refuse "Maße" beside "Masse", which are different words.
- held: `%`, `%zz`, `%C3%28`, `%ED%A0%80`, `%F0%9F%99`, `a%2` and `%25%` answer 404 on every route that decodes a part of its path, and on `/auth/` and `/connect/`. Signed out, the answer is 401, as for any other path.
- held: two approvals at once, one with the date and one without, write only the approved date and leave no request. Bodies that are not an object with a string `birthdate` answer 400, and an empty date answers 409.
- held: no answer, 500, 429, 401, a body that is not JSON and a body with no `site_administrator` all answer "failed" on both connect routes and connect no one, and a 403 answers "not an administrator" (`connect.test.ts` at HEAD).
- held: 20,000 random texts around the 180-unit limit were each cut between whole characters. One character longer than the limit, such as a letter with 200 accents, leaves only the ellipsis, which is still not half a character.
- cleared: the cost of the push cut. `cutText` in `expo-push.ts` looks up one position, and 200 cuts of a 4,000-unit text took about 0.01 ms each.
- cleared: a broken escape on a route answered before the guard. `worker.ts` holds every `decodeURIComponent` in the server, and all of them come after the check at `worker.ts:132`.
- cleared: the roster sync reading a failed administrator check as something new. `planning-center.ts:224` still answers false for anything but a clear yes, as the base did.
- cleared: an older app build. It sends no body, and `worker.ts:792` treats an empty body as an approval of the date that is waiting, as before.
- not run: a Planning Center call that never answers, on the two connect routes. `planningCenterFetch` sets no time limit, on the base too, so the outcome depends on the platform's own limit, which the test runtime does not show.

## Verdict

Three proven breaks: 0 CRITICAL, 0 HIGH, 1 MEDIUM, 2 LOW. Finding 1 is a merge blocker. Findings 2 and 3 are follow-ups.

## Remediation

| Finding | State | Commit    | Proof                                                                                                                                                                                                                          |
| ------- | ----- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | Fixed | `fb9725f` | Two tests in `birthdate-entry.test.ts` failed first and pass: an entry during the write is refused and changes nothing, and is taken again once the last approval still writing has failed. A third holds the one-minute limit |
| 2       | Open  |           | The same as finding 1 of review 4                                                                                                                                                                                              |
| 3       | Open  |           | The same as finding 4 of review 1, older than the branch                                                                                                                                                                       |

Each approval has its own hold, so two at once do not clear each other's. The hold is in the directory's memory, so review 4's "no claim, lock or table" now means no stored one. At `fb9725f`, on Node 24: lint and type check pass, 985 and 30 server tests pass, and 333 and 183 app tests pass. `repro/` is not committed.
