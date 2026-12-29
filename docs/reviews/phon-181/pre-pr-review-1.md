# Pre-PR review: phon#181 Fix six small server faults from the code audit

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `4adb8bc` (phon#181 Push text: the cut falls between characters) + 0 files with uncommitted changes, 0 untracked, 22 files total, +569 / −88
**Reviewed against:** phon#181, `.claude/rules/`, `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents + verify pass

## What was verified and how

Mutations and repros ran in scratch worktrees outside the repository, at `e243281` ("base") and at HEAD.

| Check                                                | Method                                                                                                                                                             | Result                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Lint, types, privacy                                 | `pnpm lint`, `pnpm typecheck`, `pnpm check:private --range origin/main..HEAD`                                                                                      | Pass                                                                                              |
| Server suite at HEAD                                 | `pnpm test` in `apps/server`                                                                                                                                       | 976 Vitest and 30 Node tests pass                                                                 |
| App suite at HEAD                                    | `pnpm test` in `apps/app`                                                                                                                                          | 332 Node tests pass, Jest exits 0                                                                 |
| New tests against base                               | Changed test files copied onto base and run                                                                                                                        | All 10 new tests fail on an assertion there: 7 server, 1 push text, 2 app                         |
| A birthdate entered while an approval runs           | `repro/approval-race.test.ts`, on base and HEAD                                                                                                                    | Fails on both (finding 1)                                                                         |
| Recommended fix for finding 1                        | Applied in scratch, then the repro, `birthdate-entry.test.ts` and the server source types                                                                          | 2 of 2 and 50 of 50 pass, types pass                                                              |
| The move of pending evictions                        | `INSERT` removed; then the `DELETE` widened to the whole church. An agent ran the full server suite on each, and the verify pass ran `badge.test.ts` and the repro | The branch's tests pass on both mutations, the repro fails on both (finding 2)                    |
| Other parts of the badge, name and push fixes        | An agent removed each in turn: the `DELETE`, the `openableBy` filter, `comparableName`, the segmenter                                                              | A new test fails each time                                                                        |
| Path guard, 403 mapping, malformed approval body     | An agent removed each in turn                                                                                                                                      | A test fails each time                                                                            |
| Every decode of a path part                          | `grep decodeURIComponent` over `apps/server/src`                                                                                                                   | All calls are in `worker.ts`, after the guard                                                     |
| Planning Center's 403 claim                          | Planning Center's own help and API docs, through its documentation search                                                                                          | Supported (see Reviewed and Dismissed)                                                            |
| Real Planning Center, a phone or Simulator, a deploy | Not run                                                                                                                                                            | No credentials or infrastructure were used. The connect answers were tested against the fake only |

**Overall:** The six fixes do what the issue asks in the ordinary order of events, the administrator check still fails closed, and no stored table changes. Two things should be fixed before the PR. An approval still goes through when the person enters another date while Planning Center is being read, and nothing tests the step that keeps a lost channel's sockets closing after a list load.

## Approach decisions

- Approvals: the directory compares the date the admin saw. It compares again after the Planning Center read and right before the write, through the same `approvalOf`. No claim or lock is stored, since the issue allows no table change.
- Badge: `setMentionTotal` moves the person's pending evictions to `pending_oversight_evictions`, which closes sockets and takes no mentions. Finding 2 tests that choice and does not change it.
- Broken escapes: one check of the whole path, before the first route behind sign-in.

## Confirmed Issues

### 1. A birthdate entered while an approval is running is lost, and the older one is written — MEDIUM

- **Location:** `apps/server/src/birthdates.ts:83-85`
- **Attribution:** pre-existing, untouched. The repro fails the same way on base. It is still a gate, because phon#181's third criterion says the approval is refused when the pending birthdate is no longer the one the admin saw, and this order of events still breaks it.
- **Real-world trigger:** a person corrects a typo in their birthdate in the moment an admin presses Approve. The window lasts as long as the token refresh, the Planning Center read and the write. It is narrow, so MEDIUM. Upgrade to HIGH if a real approval is ever found to have replaced an under-18 birthdate.

**Evidence**

```ts
const approval = await directory.approvalOf(identity, personId, seen)
if (typeof approval === 'string') return approval
const written = await writeBirthdate(env, directory, identity, personId, approval.birthdate)
```

`seen` is compared once. `writeBirthdate` then reads and writes Planning Center, and `recordBirthdate` deletes the person's request whatever date it holds.

**Failure mode**, executed with the read held open:

- Another adult date is entered. The approval answers `approved`, the older date is written and stored, and the newer request is gone. The admin never sees it, and the person can no longer enter one, since a birthdate is on file.
- An under-18 date is entered. It is written and stored first, then the approval writes the older adult date over it, in Planning Center and in Phon. The person ends as `adult`, which opens adult channels to a minor.

**Recommended fix**

```diff
   const approval = await directory.approvalOf(identity, personId, seen)
   if (typeof approval === 'string') return approval
-  const written = await writeBirthdate(env, directory, identity, personId, approval.birthdate)
-  return written === 'written' ? 'approved' : written
+  const held = await heldBirthdate(env, directory, identity, personId)
+  if (typeof held === 'string') return held
+  const current = await directory.approvalOf(identity, personId, seen)
+  if (typeof current === 'string') return current
+  const { birthdate } = current
+  const stored = await storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
+  return stored === 'written' ? 'approved' : stored
 }
```

```diff
   const held = await heldBirthdate(env, directory, identity, personId)
   if (typeof held === 'string') return held
-  if (!(await updateBirthdate(personId, birthdate, held.accessToken))) {
+  return storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
+}
+
+async function storeBirthdate(
+  directory: Directory,
+  identity: Identity,
+  personId: string,
+  birthdate: string,
+  accessToken: string,
+): Promise<'written' | 'write-failed'> {
+  if (!(await updateBirthdate(personId, birthdate, accessToken))) {
```

**Remediation brief**

- **Design intent:** Planning Center is the one source of a birthdate. It is read before any write, so a birthdate it holds is never overwritten. An 18+ entry waits as one request per person, a newer entry replaces it, and an under-18 entry is written at once, which deletes the request. An approval must write only a date that is still waiting, and only the one the admin saw when the app says which.
- **Full surface:** `apps/server/src/birthdates.ts:68-87` (`approveBirthdate` and its comment, whose "before anything is read or written" must also say that the check runs again right before the write) and `apps/server/src/birthdates.ts:118-134` (`writeBirthdate`, which `enterBirthdate` at line 58 still calls). `approvalOf` in `apps/server/src/church-directory.ts` needs no change.
- **Must preserve:** `heldBirthdate` still runs first and still answers `conflict` and stores what Planning Center holds. An app that sends no date still approves the date that is waiting: `seen` stays undefined in the second call, and `current.birthdate` is written. A failed read or write keeps the request. The `console.error` lines stay. `apps/server/test/birthdate-entry.test.ts` pins these.
- **Intended change:** an approval whose request is gone by the second check, declined or replaced by an under-18 entry, now answers `not-found` in place of writing. The app already says "request is no longer waiting".
- **What stays open:** a date entered during the Planning Center write itself. Closing it needs a stored claim. Say so in the comment, and do not add one here.
- **Do not touch:** the unconditional `DELETE FROM birthdate_requests` in `recordBirthdate`. A birthdate Planning Center holds must clear any request.
- **Proof:** `cp docs/reviews/phon-181/repro/approval-race.test.ts apps/server/test/ && pnpm --filter @phon/server exec vitest run test/approval-race.test.ts; rm apps/server/test/approval-race.test.ts` gives 2 failures now and must pass after. Move both tests into `apps/server/test/birthdate-entry.test.ts` with the fix.

### 2. No test holds the step that keeps a lost channel's sockets closing after a list load — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:988-1000`
- **Attribution:** introduced, by `d815755` (phon#181 Badge: a channel list load and an eviction never count a lost channel twice).
- **Real-world trigger:** none today, since the code is right. The risk is a later edit. A person removed from a private channel, whose eviction failed once, would keep an open socket that no retry closes. The channel's check of who may get its live frames (`openersOf`) limits what such a socket gets, so MEDIUM.

**Evidence**

```ts
`INSERT OR IGNORE INTO pending_oversight_evictions (church_id, channel_id, person_id)
 SELECT church_id, channel_id, person_id FROM pending_evictions
 WHERE church_id = ? AND person_id = ?`,
```

**Failure mode:** with this `INSERT` removed, all 976 server tests pass and the person's eviction is silently dropped. With `AND person_id = ?` removed from the `DELETE` after it, all 976 pass too, and one person's list load drops the pending evictions of everyone else in the church. The three new badge tests read only the badge.

**Recommended fix:** add the test in `repro/eviction-survives-list-load.test.ts` to the "a channel list load beside the eviction from a channel the person lost" block of `apps/server/test/badge.test.ts`. No source change.

**Remediation brief**

- **Design intent:** a lost channel is recorded as a pending eviction, which closes the person's sockets and takes that channel's mentions from their total. After a list load the total already leaves the channel out, so the eviction must survive but take nothing. Only the loader's own evictions change.
- **Full surface:** `apps/server/test/badge.test.ts` only.
- **Must preserve:** the three tests already in that block.
- **Do not touch:** `setMentionTotal`, `pendingEvictions` and `evicted`, which were read through and hold (see Reviewed and Dismissed).
- **Proof:** `cp docs/reviews/phon-181/repro/eviction-survives-list-load.test.ts apps/server/test/ && pnpm --filter @phon/server exec vitest run test/eviction-survives-list-load.test.ts; rm apps/server/test/eviction-survives-list-load.test.ts` passes now. It must fail with the `INSERT` removed, and fail with `AND person_id = ?` removed from the `DELETE` at `church-directory.ts:997`. Both were seen.

### 3. A decline can still drop a birthdate the admin never saw — LOW

- **Location:** `apps/server/src/church-directory.ts:414`, `apps/server/src/worker.ts:227`, `apps/app/src/api/client.ts:477`, `apps/app/app/birthdate-requests.tsx:62`
- **Attribution:** pre-existing, untouched. The issue names approvals only.
- **Real-world trigger:** the admin sees a typo and presses Decline after the person has already corrected it. LOW, because nothing is written and the person can enter the date again.

**Evidence:** `declineBirthdate(identity, personId)` deletes the request with no date to compare.

**Failure mode:** an agent entered one date, then another, then declined: 204, and the list was empty. The admin reads "Declined" and the correction is gone.

**Recommended fix:** a follow-up that sends the date the admin saw with the decline, optional as in the approval, and answers the same `birthdate-changed`.

**Remediation brief**

- **Design intent:** a decision on a request applies to the date the admin looked at. An app that sends no date keeps today's behaviour.
- **Full surface:** the four sites above, `DELETE /birthdate-requests/:personId` in `README.md:223`, and `ApproveBirthdateRequest` in `packages/api-types/src/index.ts`, which would serve both.
- **Must preserve:** a decline with no body, from app builds already on phones, still answers 204.
- **Do not touch:** the approval's own check (finding 1).
- **Proof:** a new test in `apps/server/test/birthdate-entry.test.ts`: enter A, enter B, decline as A, expect 409 `birthdate-changed` and B still waiting. Today it answers 204.

### 4. The badge can still drift by two other routes — LOW

- **Location:** `apps/server/src/church-directory.ts:2727` (`evicted`), `apps/server/src/read-markers.ts:46-52`
- **Attribution:** pre-existing, untouched. An agent saw the first on base too.
- **Real-world trigger:** an admin removes someone from a channel, adds them back and removes them again before they load their list. Or a mention arrives while their list is loading. LOW, because the next list load corrects both.

**Failure mode**, both executed by an agent and not repeated in the verify pass: after remove, add and remove, the badge reads 1 where the channels hold 2, since the channel's mentions are taken at each removal and never given back at the return. With a mention posted between the list's read and `setMentionTotal`, the badge reads 3 where the channels hold 4.

**Recommended fix:** a follow-up issue. The first needs the mentions added back when a person regains a channel. The second needs `setMentionTotal` to skip a total that changed since the list was read.

**Remediation brief**

- **Design intent:** the total is a running count that each list load resets to the true sum.
- **Full surface:** `evicted`, `setMentionTotal`, `takeMentions` and `addMentions` in `apps/server/src/church-directory.ts`, and `channelList` in `apps/server/src/read-markers.ts`.
- **Must preserve:** every test in `apps/server/test/badge.test.ts`, and no stored table change within phon#181.
- **Do not touch:** the move of pending evictions (finding 2).
- **Proof:** a new test in `apps/server/test/badge.test.ts`: one mention in each of `staff` and `general`, remove Cy from `staff`, add, remove, then one more mention in `general`. Expect 2. Today it is 1.

### 5. The app's channel list still cuts an emoji in half — LOW

- **Location:** `apps/app/src/channel-preview.ts:58`
- **Attribution:** pre-existing, untouched. The same fault as the issue's sixth item, on another surface.
- **Real-world trigger:** a newest message whose 100th character, the author's name included, falls inside an emoji. The row then ends in a broken character.

**Evidence:** `line.length > PREVIEW_LENGTH ? \`${line.slice(0, PREVIEW_LENGTH)}…\` : line`

**Failure mode:** executed. For the member's own message of 94 letters, an emoji and more text, the preview ends in `\ud83d…`.

**Recommended fix:** a follow-up that cuts before the character the limit falls inside, as `cutText` in `apps/server/src/expo-push.ts` does.

**Remediation brief**

- **Design intent:** a preview is one line of at most 100 units and an ellipsis.
- **Full surface:** `oneLine` in `apps/app/src/channel-preview.ts`.
- **Must preserve:** a line of 100 units or fewer is shown whole. `apps/app/test/` holds the preview tests.
- **Do not touch:** `cutText`.
- **Proof:** a new Node test of `channelPreview` with that message, expecting `text.isWellFormed()` to be true. Today it is false. Check first that Hermes has `Intl.Segmenter`: this review did not.

### 6. Comment hygiene — LOW

- `apps/server/src/church-directory.ts:413`: "with `approvalOf`'s checks" → "with `birthdateDecision`'s checks", since `approvalOf` now also compares the date and a decline does not.
- `apps/server/src/church-directory.ts:1006`: "their mentions there are taken away when their eviction runs" → "their mentions there leave the total when their eviction runs or their list loads, whichever is first".
- `apps/server/src/church-directory.ts:2722`: "for lost oversight or an ended session" → "for lost oversight, an ended session, or a loss their channel list already left out".
- `apps/server/src/read-markers.ts:20`: "set there to the sum of their `mentions`" → "set there to the sum of their `mentions`, less any channel they lost meanwhile".
- `packages/api-types/src/index.ts:590-592`: "or the connect itself failed, a check of that which Planning Center did not answer included, and can be tried again" → "or the connect failed, or Planning Center did not answer that check. Both can be tried again".
- `packages/api-types/src/index.ts:680-682`: "or the sign-in itself failed, a check of the first that Planning Center did not answer included, and can be tried again" → "or the sign-in failed, or Planning Center did not answer the administrator check. Both can be tried again".
- `README.md:88`: "whatever its case, in any alphabet" → "ignoring upper and lower case, beyond A to Z too", since `Straße` and `STRASSE`, and `İstanbul` and `istanbul`, still count as different names.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The 403 rule has no evidence: it has. Planning Center's docs say an application's `/me` "enforces the current user's access and permissions within that application" ([Authentication](https://api.planningcenteronline.com/docs/overview/authentication)), and that organization administrators have full administrator access to all products except Giving ([Permissions in account settings](https://help.planningcenter.com/en/136856-permissions-in-account-settings.html)). The docs do not name the 403 status itself. A 403 gave the same answer before this branch.
- A null or missing `site_administrator` now says to try again: intended, and it still connects no one.
- Moving evictions changes who is evicted or the close code: it does not. Both tables read as a lost channel, and `evict` takes the same path.
- An eviction already running when its row moves: its mark still matches, it finds no row to take mentions for, and it clears the moved one. The second new badge test covers it.
- A channel regained after its row moved: `pendingEvictions` drops it, as before.
- The `member` filter differs from the channels the list counts: it does not. Both use `mayOpenAsMember` with the same inputs.
- `isOrganizationAdministrator` is dead code: `apps/server/src/roster-sync.ts:255` uses it, and a failed check there keeps people in.
- A path that decodes whole but not in parts, or the reverse: neither exists, because a slash is never inside a multi-byte sequence.
- `problemOf` uses up the body before `checked` reads it: it reads a clone.
- Older app builds: they send an approval with no body, which reads as no date. For the failed connect they show "Could not sign in. Please try again", which lets the person retry.
- `Exodo` and `Éxodo` count as different names: a stated choice, with a comment and a test.
- `body.cancel()` outside the `try` in `planning-center.ts`: the same pattern as the file's other calls.

## Minor / nits

- `apps/server/src/expo-push.ts:114-118`: a message that starts with one character of more than 180 units, such as a letter under 200 stacked accents, gives a push of only an ellipsis.
- `apps/server/src/worker.ts:787`: `birthdateSeen` reads the body with no `try`, where `readJsonObject` has one. It matters only when the caller drops the connection.
- `apps/server/src/worker.ts:132`: with no session, an unknown path with a broken escape now answers 401 where it answered 404. A wrong method with a broken escape answers 404, not 405.
- `apps/app/app/sign-in.tsx:72`: no test holds the `.catch`. An offline connect does not reach it, since `createSession` handles that. Only a browser or secure storage failure does, and without it the line would say "Could not sign in".
- `apps/app/app/birthdate-requests.tsx`: "Check the new one below" shows before the list has loaded again, and stays if that load fails. The buttons are disabled meanwhile.

## Test quality

Tests added: 10. Green against base: 0. Removal tests: 0. Tautology shapes found: 0. The gap is finding 2: the badge tests state the total and never the eviction.

## Before opening the PR

- **CI readiness:** lint, types, both suites and the privacy check pass at HEAD.
- **Commit hygiene:** six commits, one per fault, each with its test. Commit this doc and `repro/`.
- **Likely reviewer asks:** the approval race, the decline, and what app builds already on phones show for a failed connect.

## Verdict

**Not ready to open the PR yet.** Fix findings 1 and 2 first. Finding 6 can go in the same pass. Findings 3, 4 and 5 are older than the branch and can ship as follow-up issues.

## Remediation

| Finding | State | Commit    | Proof                                                                                                                                       |
| ------- | ----- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Fixed | `cbf9473` | Two tests in `birthdate-entry.test.ts` hold the Planning Center read open and enter another date. Both fail without the change              |
| 2       | Fixed | `79e1d8d` | A test in `badge.test.ts` fails with the `INSERT` removed, and with the `DELETE` widened to the whole church                                |
| 3       | Fixed | `a8e7eaa` | A decline carries the date the admin saw, and answers 409 `birthdate-changed` when another waits. Server and app tests failed first         |
| 4       | Open  |           | Older than the branch, and the next list load corrects both                                                                                 |
| 5       | Fixed | `9c8c095` | `oneLine` drops the first half of a character the cut falls inside, with no `Intl.Segmenter`. A joined emoji can still lose its later parts |
| 6       | Fixed | `fc76a5c` | The comments and the README only                                                                                                            |

The three tests of `repro/` moved into the suites with the fixes, so the folder is not committed. At `fc76a5c`, on Node 24: lint and type check pass, 980 and 30 server tests pass, and 333 and 183 app tests pass. Not run: a phone, a Simulator, the real Planning Center.
