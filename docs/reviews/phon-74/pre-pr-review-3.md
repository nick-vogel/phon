# Pre-PR review: phon#74 Read Planning Center before writing a birthdate (adversarial)

**Branch:** `phon-74-birthdate-overwrite` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `a6f1dff` (phon#74 pre-PR review 2) + 0 files with uncommitted changes, 0 untracked files, 17 files total, +1174 / -61
**Reviewed against:** nick-vogel/phon#74 ("A birthdate entry overwrites the one Planning Center already holds") and its three "Done when" criteria, `README.md` (the birthdate section this branch rewrote), `.claude/rules/public-repository.md`, `.claude/rules/testing.md`
**Date:** 2026-12-23
**Reviewer:** Claude Opus 5.5 (low effort), adversarial pass

## What was verified and how

| Check                                                                               | Method                                                                                                                                                                                                                                      | Result                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface                                                                             | `git diff --name-status 16946e8`                                                                                                                                                                                                            | 17 files: server `age.ts`, `birthdates.ts`, `church-directory.ts`, `planning-center.ts`, `roster-sync.ts`; app `birthdate.tsx`, `birthdate-requests.tsx`; their tests; README; review docs                                                                                                                     |
| Attack 1: a self-entry that finds an under-13 date in Planning Center, then the app | `bash docs/reviews/phon-74/repro/break-branch.sh`: server test "a self-entry that finds an under-13 birthdate leaves a session that answers 404, not 401", then app test "break-branch: on a 409 whose stored date took the person out ..." | **Broke.** The server answers 409, takes the person out, and then answers `GET /me/birthdate` with 404 (server test passes). The app, given that 404, stays on the entry form with the Save button and the notice "Your church already has a birthdate for you." (app test fails: Save button still on screen) |
| Attack 2: two concurrent under-18 self-entries with different dates                 | same script, server test "two concurrent under-18 self-entries with different dates ..."                                                                                                                                                    | **Broke.** `expected [ 200, 200 ] to deeply equal [ 200, 409 ]`: both entries read no birthdate and both write, so the second replaces the date Planning Center took from the first                                                                                                                            |
| Attack 3: Planning Center holds a date before 1900                                  | same script, "a Planning Center date before 1900 counts as none ..."                                                                                                                                                                        | held: 200, written over, as the README and ticket ("a valid birthdate") define                                                                                                                                                                                                                                 |
| Attack 4: Planning Center holds a date in the future                                | same script, "a Planning Center date in the future takes a self-entering person out with 409"                                                                                                                                               | held: 409, no write, `/me` answers 404                                                                                                                                                                                                                                                                         |
| Attack 5: Done-when 3, no birthdate anywhere                                        | same script, "an entry for a person with no birthdate anywhere still writes once and stores it"                                                                                                                                             | held: one write, stored                                                                                                                                                                                                                                                                                        |
| Attack 6: admin approval on a 409 in the app                                        | same script, the existing app test "on a 409 conflict during approval ..."                                                                                                                                                                  | held: passes, with the other 3 existing tests in `birthdate-conflict.test.tsx` (4 passed, 1 failed: the attack 1 test)                                                                                                                                                                                         |
| Private terms                                                                       | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                              | exit 0                                                                                                                                                                                                                                                                                                         |
| Em-dashes in shipped copy                                                           | `git diff 16946e8 -- apps README.md \| grep '^+' \| grep -c $'\u2014'`                                                                                                                                                                      | 0                                                                                                                                                                                                                                                                                                              |
| Full suite                                                                          | not run                                                                                                                                                                                                                                     | review 2 ran it green at `b25b51c`; `a6f1dff` adds only a review doc                                                                                                                                                                                                                                           |

**Overall:** The server keeps every promise of the ticket on the paths tried: a held date is never overwritten by a single entry or approval, the age rule follows the held date (future and pre-1900 included), and a person with no date anywhere gets today's behaviour. Two breaks: when the held date takes the person out, the app never shows them that they were signed out, because it waits for a 401 the server never sends (MEDIUM, blocks the PR); and two entries sent at once from two devices both write (LOW, follow-up).

## Confirmed Issues

### 1. A person taken out by the under-13 date Planning Center holds stays on the entry form, never told they were signed out — MEDIUM

- **Location:** `apps/app/app/birthdate.tsx:74-82`
- **Attribution:** introduced. The 409 handler and its catch were added on this branch (`git log --oneline -S"Leave the conflict notice" 16946e8..HEAD` names `a0c18d3` phon#74 Read Planning Center before writing a birthdate; `f25ebe6` later moved the cache refresh ahead of the reload). On the base, an under-13 entry could only reach the server's write path, which answers 200 with `ageGroup: 'under-13'` and shows the signed-out screen; the 409-and-remove path is new in `apps/server/src/birthdates.ts:106-111`.
- **Real-world trigger:** Planning Center holds a birthdate under 13, or a typo in the future, for someone Phon has no date for: an admin or chat admin on no team and in no Group (the sync never reads their date, README "The sync never reads the birthdate of an admin or chat admin on no team"), or anyone whose date was set in Planning Center since the last sync. They open Birthdate in Phon and enter their date.

**Evidence**

```tsx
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

The server marks the person as left (`recordBirthdate`, `apps/server/src/church-directory.ts:286-300`) but their session still authenticates, so `GET /me/birthdate` answers 404 (`birthdateStatus` gives `not-known`, `refused` maps it to 404, `apps/server/src/worker.ts:697-699`), never 401.

**Failure mode:** PUT answers 409, the reload answers 404, the catch swallows it. The screen keeps the form ("Your church has no birthdate for you ..."), the Save button, and the error "Your church already has a birthdate for you." The session is not cleared, so every other screen fails with 404. The person never reads "Phon is for people 13 and older, so you have been signed out. If your birthdate is wrong, ask an admin at your church to correct it in Planning Center", the one message that tells someone with a Planning Center typo how to get back in. The existing test "on a 409 conflict whose stored date ended the session, the birthdate screen signs out" (`apps/app/test/router/birthdate-conflict.test.tsx:60`) fakes a 401 for this case, which the real server does not send, so it passes while the real path is broken.

**Recommended fix**

```diff
         try {
           setLoad({ state: 'loaded', status: await getBirthdate() })
-        } catch {
-          // Leave the conflict notice on screen if reloading fails, or let a 401 clear the session.
+        } catch (reloadError) {
+          if (reloadError instanceof ServerError && reloadError.problem === 'not-found') {
+            setLoad({
+              state: 'loaded',
+              status: { birthdate: null, pendingBirthdate: null, ageGroup: 'under-13' },
+            })
+          }
         }
```

Add the attack 1 app test from `docs/reviews/phon-74/repro/break-branch.sh` to `apps/app/test/router/birthdate-conflict.test.tsx` as a permanent test, asserting the signed-out text (for example the OK button) is on screen and the Save button is not.

**Remediation brief**

- **Design intent:** A 409 on `PUT /me/birthdate` means a date is now on file, either one Phon held already or one read from Planning Center. A held date under 13 is the only way a 409 takes the person out, and a person taken out still has a session that answers 404, not 401. So after a 409, a reload that answers 404 means the person is no longer in Phon, and the screen shows the same signed-out page the under-13 write path shows, whose OK button clears the session. The `under-13` branch of the screen (`birthdate.tsx:115`) reads only `ageGroup`, so `birthdate: null` is safe there.
- **Full surface:** `apps/app/app/birthdate.tsx:74-82` (the catch); `apps/app/test/router/birthdate-conflict.test.tsx` (add the 404 test; keep the 401 test at `:60`, since `call()` in `apps/app/src/api/client.ts` still clears the session on any 401). The server needs no change. Dropping the old comment line is intended: what it said about a 401 is wrong, and the intent above replaces it.
- **Must preserve:** on a reload that fails another way (500, unreachable), the conflict notice stays and the caches still refresh (test "on a 409 conflict, the birthdate screen refreshes member and channel caches even when reloading the birthdate fails"); on a reload that succeeds, the date on file shows with the notice (test "on a 409 conflict, the birthdate screen reloads the date on file ..."); a 401 still goes to sign-in (test at `:60`); `forgetMe()` and `channelsChanged()` run before the reload on every 409.
- **Failure of the fix:** if a person is taken out for another reason (a sync removing them) in the instant between the PUT and the reload, they see the under-13 page with its wording. Their session is dead either way, and OK clears it, so this is accepted.
- **Do not touch:** the server's 409 contract on a held date (the ticket asks for 409); see the dismissed line on answering 200 instead.
- **Proof:** `bash docs/reviews/phon-74/repro/break-branch.sh`. The app test "break-branch: on a 409 whose stored date took the person out ..." fails now and must pass after; the server test "... leaves a session that answers 404, not 401" passes now and pins the server answer the fix relies on.

### 2. Two under-18 entries sent at once both write, so the second replaces the date Planning Center took from the first — LOW

- **Location:** `apps/server/src/birthdates.ts:116-131` (`writeBirthdate`), with the only guard at `apps/server/src/church-directory.ts:217`
- **Attribution:** pre-existing, untouched. The base `writeBirthdate` (`git show 16946e8:apps/server/src/birthdates.ts`) wrote with no read at all, and the only guard against a second entry, `birthdateOf(identity) !== null` in `birthdateEntry`, is unchanged. The branch's read runs before either write lands, so it does not close this race, though the ticket's first criterion reads "never replaced by an entry".
- **Real-world trigger:** the same person enters two different under-18 dates from two devices within the same second. The app's Save button is disabled while busy (`apps/app/src/ui/button.tsx:46`), so one device cannot do it. LOW, capped: no plausible user path beyond two devices at once.

**Evidence:** `birthdateEntry` answers `write` for both, since neither date is stored yet; each `heldBirthdate` reads null; each `updateBirthdate` writes.

**Failure mode:** both answer 200 and Planning Center gets two PATCHes. In the run, Phon and Planning Center ended up agreeing on the second date; nothing orders the two `recordBirthdate` calls, so they can disagree, and for an admin on no team the sync never corrects Phon's copy.

**Recommended fix:** a follow-up ticket, not this PR. Make the entry claim the write inside the Durable Object: `birthdateEntry` stores a per-person in-flight claim with its time when it answers `write`, and answers `conflict` while a claim younger than 60 seconds exists; `recordBirthdate` and a new release on every non-`written` result of `writeBirthdate` clear it.

**Remediation brief**

- **Design intent:** the Durable Object is the one place two requests for a person meet, so the claim must be taken there in the same call that checks for a stored date. Planning Center offers no conditional write, so the read-then-write in the Worker cannot be made atomic on its own.
- **Full surface:** `apps/server/src/church-directory.ts:213-219` (`birthdateEntry`, take the claim), `:265` (`recordBirthdate`, clear it), `apps/server/src/birthdates.ts:116-131` (release on `conflict`, `unavailable`, `write-failed`), plus the table creation next to `birthdate_requests`.
- **Must preserve:** every test in `apps/server/test/birthdate-entry.test.ts`, in particular the 502 and 503 paths, which must leave the person able to enter again at once.
- **Failure of the fix:** a Worker that dies between the claim and the release leaves the claim; the 60-second age limit is the backstop, so the person can enter again after it.
- **Proof:** `bash docs/reviews/phon-74/repro/break-branch.sh`, server test "two concurrent under-18 self-entries with different dates leave Phon and Planning Center agreeing": fails now with `expected [ 200, 200 ] to deeply equal [ 200, 409 ]`, must pass after.

## Reviewed and Dismissed

- held: a Planning Center date before 1900 counts as none and a new entry is written over it, as the README and the ticket's "valid birthdate" intend (attack 3).
- held: a future date in Planning Center gives 409, no write, and takes the person out (attack 4).
- held: an entry for a person with no date anywhere writes once and stores it, Done-when 3 (attack 5).
- held: the admin's approval screen on a 409 shows the Planning Center message and drops the request (attack 6).
- held: `pnpm check:private --range origin/main..HEAD` exits 0, and the diff adds no em-dash.
- cleared: `apps/server/src/planning-center.ts:258-271`, a read whose body is not an object, not a `Person`, another person's id, or has no attributes answers `failed`, so nothing is stored and the route answers 502.
- cleared: `apps/server/src/church-directory.ts:2534`, an approval with no pending request is refused `not-found` before `approvalOf` could hand an empty date to the write.
- cleared: `apps/server/src/worker.ts:177`, an approval's `conflict` goes through `refusedOrUnwritten` to `refused`, which answers 409.
- cleared: `apps/server/src/church-directory.ts:283`, the new photo delete in `recordBirthdate` fires only for a non-adult date, and anyone reaching it had no date on file, so counted as a minor, whose photo the sync never keeps (`:1892`).
- cleared: `apps/server/src/age.ts:53`, `planningCenterBirthdate` is the exact expression `roster-sync.ts` `birthdateOf` held before, moved.
- cleared: `apps/server/src/birthdates.ts:43`, a failed read or no connection on an 18+ entry falls through to the pending request and its alert, since only `conflict` returns early; approval reads again before writing.
- cleared: `apps/server/src/church-directory.ts:286-300`, if `closeLostSockets` throws after a held under-13 date is stored, the evictions were recorded in the same transaction as the removal, so the sockets close later, the same as the under-13 write path.
- cleared: answering 200 with `ageGroup: 'under-13'` on a held under-13 date instead of 409 would contradict the ticket's "answer 409"; finding 1 fixes the app side instead.
- not run: a staff member editing the date in Planning Center in the milliseconds between Phon's read and its write; Planning Center's API offers no conditional write, so no fix exists at this layer and no fake reproduces the interleaving.
- not run: a merged or deleted Planning Center person whose read answers 404, giving 502 on every entry; the base's write would fail the same way, and the fake has no merged person.

## Verdict

Not ready: one MEDIUM break (finding 1, the app leaves a person taken out by a held under-13 date on the entry form) blocks the PR. Finding 2 is LOW, a follow-up ticket.

## Remediation — 2026-12-23

| Finding    | Commit                                                                                    | Proof                                                                                                                                                                      | Comments added | Verify verdict                         |
| ---------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------- |
| 1 (MEDIUM) | `1125766` phon#74 pre-PR review 3 finding 1: show signed-out page on 404 reload after 409 | red->green: `bash docs/reviews/phon-74/repro/break-branch.sh` (app test passes) and `pnpm --filter @phon/app exec jest test/router/birthdate-conflict.test.tsx` (5 passed) | 0              | proved by execution                    |
| 2 (LOW)    | deferred                                                                                  | n/a                                                                                                                                                                        | n/a            | deferred (below MEDIUM, in end report) |

### Known regressions, deferred

None.
