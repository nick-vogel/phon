# Pre-PR review: phon#163 Drop repeated server tests, and make the weak ones able to fail (adversarial)

**Branch:** `phon-163-server-tests` vs `origin/main` (merge-base `60046830d87ed449cab1d3dbc1b6406d56d57c2c`, Merge pull request #177 from nick-vogel/phon-163-server-source)
**Reviewed at:** HEAD `099b8af1724b751afd6266fba74e4ef7b363d2e9` (phon#163 pre-PR review 14), with no uncommitted changes. 35 files, +595 / −681. Without the review docs: 33 files, +166 / −681, all under `apps/server/test/`
**Reviewed against:** issue phon#163, the cover table in pull request #178, the audit ledger the issue names, `AGENTS.md` and `.claude/rules/`. The prior review docs were not used as a source of attacks
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

The branch changes tests only, so an attack is a fault put into the server's source in a throwaway copy. It lands when the tests of the base catch the fault and the tests of this branch do not. The checks this branch adds were attacked the other way: the fault each one names has to turn it red.

| Check                                                            | Method                                                                                                    | Result                                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Setup: server suite on HEAD                                      | `vitest run` in two shards, `node --test`                                                                 | 971 and 29 pass                                                                       |
| Setup: server suite on the base's tests                          | `vitest run` in two shards, `node --test`                                                                 | 1,012 and 28 pass                                                                     |
| Setup: lint and types on HEAD                                    | `biome check .`, `pnpm --filter @phon/server typecheck`                                                   | Pass                                                                                  |
| Attack 1: channel list grouped by kind, then name                | Fault in `church-directory.ts`. Full suite on HEAD, `youth-access` and `channel-list` on the base's tests | **Broke.** The base fails 1 test. HEAD passes all 971, and all 29 Node tests          |
| Attack 2: an oversight row carries `unread` and `mentions`       | Fault in `read-markers.ts`, 4 test files                                                                  | Held                                                                                  |
| Attack 3: the church is limited at 99 wrong codes                | Fault in `church-directory.ts`, `email-sign-in`                                                           | Held                                                                                  |
| Attack 4: a removal by oversight answers 204 and removes nothing | Fault in `moderation.ts`, `moderation`                                                                    | Held                                                                                  |
| Attack 5: a chat admin on no team is dropped by the sync         | Fault in `permissions.ts`, `roster-sync` and `small-group-sync`                                           | Held                                                                                  |
| Attack 6: a member may not post in a small group channel         | Fault in `permissions.ts`, 3 test files                                                                   | Held                                                                                  |
| Attack 7: two churches share one channel's messages              | Fault in `channel.ts`, `sign-in`                                                                          | Held                                                                                  |
| Attack 8: a connect gives the role, then refuses the nonce       | Fault in `planning-center.ts` and `sign-in.ts`, `connect` on both sides                                   | Held. HEAD fails it, the base passes it                                               |
| Attack 9: quiet hours edges                                      | 6 faults in `inQuietHours`, `pure.test.ts`                                                                | Held. All 6 caught                                                                    |
| Attack 10: an email no test expects                              | 6 probe tests on the main test Worker and a built one, waited for and not                                 | Held                                                                                  |
| Attack 11: the People profile a leaver keeps                     | 4 probe tests on `fakeServices` and `fakeGroups`                                                          | Held                                                                                  |
| Attack 12: each removed test names its cover                     | Script: test titles of base and HEAD, and each title pull request #178 quotes                             | Held for the names. Attack 1 is the one row found where the named test does not cover |

**Overall:** One removed test held a rule that no test holds now: the channel list is sorted by name across channel kinds. The server still sorts it that way, so nothing is wrong for a person today. Every other fault was caught, and the checks this branch adds do go red.

## Confirmed Issues

### 1. No test holds the channel list's order across channel kinds — LOW

- **Location:** `apps/server/test/youth-access.test.ts:77`, the test the pull request names as cover
- **Attribution:** introduced. `git log -S'lists the minor announcements and their own team channels only' 6004683..HEAD -- apps/server/test` names `dcd476b` (phon#163 Drop the channel, message and role tests that repeat another test), which removed the test. With the same fault, the base's `youth-access.test.ts` fails and this branch's full suite passes.
- **Real-world trigger:** a later change groups or reorders `GET /channels` by kind, and the build stays green. No such change exists, and the source is untouched here, so no person meets a wrong list today. LOW, capped for want of a user path. Upgrade to MEDIUM if an open branch changes the sort in `channelsFor`: check with `git log --all --not HEAD --oneline -- apps/server/src/church-directory.ts`.

**Evidence**

The removed test pinned the adult's list exactly, over seven channels of six kinds:

```ts
expect((await listChannels(churchId, 'abe')).channels.map((c) => c.id)).toEqual([
  'news',
  'general',
  'team-2',
  'staff',
  'group-1',
  'team-1',
  'leads-1',
])
```

Its named cover asks only whether each channel is somewhere in the list (`channels.some(...)` in `access`). `channel-list.test.ts:32`, "lists every open channel of their church, sorted by name", seeds three channels of the one kind `open`.

**Failure mode**: sort by kind and then by name in `channelsFor`. The adult's list becomes Announcements, General, Staff, Tuesday group, Kids, Worship, Worship leads, where the contract gives Announcements, General, Kids, Staff, Tuesday group, Worship, Worship leads. All 971 Vitest tests and 29 Node tests pass.

**Recommended fix**, run in a throwaway copy: it passes on the real source and fails on the fault.

```diff
--- a/apps/server/test/youth-access.test.ts
+++ b/apps/server/test/youth-access.test.ts
@@ it('opens each channel kind for the minor and the adult as the rule says')
       expect(await access(churchId, 'tia', channelId), `minor ${kind}`).toEqual(minor)
       expect(await access(churchId, 'abe', channelId), `adult ${kind}`).toEqual(adult)
     }
+    expect((await listChannels(churchId, 'abe')).channels.map((c) => c.id)).toEqual([
+      'news',
+      'general',
+      'team-2',
+      'staff',
+      'group-1',
+      'team-1',
+      'leads-1',
+    ])
   })
```

**Remediation brief**

- **Design intent:** `GET /channels` answers the channels a person may open, sorted by name whatever their kind. `packages/api-types/src/index.ts:289` states it as the wire contract and `apps/server/src/read-markers.ts:17` repeats it. The directory sorts in `channelsFor` (`apps/server/src/church-directory.ts:549`). The app does not sort again: `apps/app/src/channel-list.ts:87` and `:88` split off the oversight rows and keep the server's order, so a changed order shows on the home screen.
- **Full surface:** `apps/server/test/youth-access.test.ts:77-94` only. The channels are seeded by that file's `CHANNELS`, and `listChannels` is already imported there. The pull request's table row "youth-access: the minor's and the adult's lists" already names this test and becomes true with the fix, so it needs no edit.
- **Must preserve:** the twelve access checks in the loop above, minor and adult for each of six kinds, which are the child safety cover. Keep the test's title, since two rows of the pull request's table quote it. The fix removes no line.
- **Do not touch:** `apps/server/src/church-directory.ts`. The sort is right. Leave `channel-list.test.ts:32` as it is too: it pins every field of an open channel and that IDs do not decide the order.
- **Proof:** from the repo root, `sh docs/reviews/phon-163/repro/channel-order.sh`. It copies the server, puts the fault in and runs the suite in two shards. It exits 1 now ("The suite passed with the channel list grouped by kind.") and 0 once a test catches the fault. It exits 2 when the control run on the real source fails.

## Reviewed and Dismissed

- held: an oversight row that carries `unread` and `mentions` fails `oversight.test.ts` "lists it as oversight that they may not post in, and reads its history" and `channel-creation.test.ts` "creates it for exactly the people it names, and answers its members".
- held: a limit of 99 wrong codes fails both tests of the church-wide limit in `email-sign-in.test.ts`, "counts only a wrong code for a live one" among them.
- held: a removal by oversight that removes nothing fails the "removes" row of "records an admin who %s in a private channel they read by oversight", and 7 more tests in `moderation.test.ts`.
- held: a sync that keeps admins and drops chat admins fails 4 tests, the renamed one in `small-group-sync.test.ts` and "lets a chat admin taken off every team open the church-wide channels" among them.
- held: refusing a member's post in a small group channel fails 11 tests in `small-group-sync.test.ts` and `avatars.test.ts`, so the adult's posts cut from `youth-access.test.ts` are covered.
- held: one message store for two churches fails "reads its own church's channel of a shared ID, not the other church's". The base's version of that test failed too in this one run.
- held: a connect that grants the role before it refuses the nonce fails the new nonce row in `connect.test.ts` with "expected 'admin' to be 403". The base's 51 connect tests pass on the same fault.
- held: `pure.test.ts` catches the end counted as inside by day and past midnight, the start counted as outside by day and past midnight, the minutes dropped, and no wrap past midnight.
- held: an unexpected email fails the test that caused it, through the main test Worker and through a built one. When a test does not wait for the send, the next test fails instead. `support/mailer.ts` says so ("for an email refused before the test ends"), and the run is still red.
- held: a person who leaves a team or a Group keeps their birthdate and photo, a later Group record replaces the kept one, a birthdate changed before leaving is kept, and a profile held as missing stays missing.
- held: every removed test title has a row in pull request #178, and every title the table quotes exists on HEAD. "The three 'tells ...' tests of `/me`" is a shorthand for tests in `roles.test.ts`. The counts it gives (1,012 to 971 Vitest tests, 28 to 29 Node tests, 166 lines in and 681 out) are right.
- cleared: another caller's own limit, `apps/server/test/caller-limits.test.ts:98`, a second address gets its own count and `counts.size` is 2. `callerKey` is a pure function of the address.
- cleared: an administrator Phon does not know connecting a church that has people and no admin, `apps/server/test/connect.test.ts:587`, `churchWithAdmin` seeds Ben and Cy and then connects Ana, who is in neither row.
- cleared: the raw birthdate request, `apps/server/test/support/people.ts:200`, the fake answers 422 to a wrong type, ID, content type or extra attribute, and 401 or 403 to a wrong token or no User-Agent.
- cleared: the right code after four wrong ones, `apps/server/test/email-sign-in.test.ts:760`, a test of its own that stays.
- cleared: the cut `pushing.length` check, `apps/server/test/device-ownership.test.ts:302`, each case expects exactly one church, so the equality that stays is stronger.
- cleared: concurrency in the changed files, `apps/server/vitest.config.ts`, the files of one worker share a runtime and run one after another, so the refused emails list has one writer at a time.
- cleared: callers of the removed helpers, `apps/server/test/support/time-zones.ts:8` and `:32`, `zoneAtHour` has no caller, and `localHour` and `onTheHour` are used only in that file. The type check passes.

## Verdict

One proven break, LOW: a follow-up, not a merge blocker. No CRITICAL, HIGH or MEDIUM.
