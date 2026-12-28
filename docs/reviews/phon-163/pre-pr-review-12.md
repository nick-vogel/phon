# Pre-PR review: phon#163 Drop repeated server tests, and make the weak ones able to fail

**Branch:** `phon-163-server-tests` vs `origin/main` (merge-base `5bef83c`, Merge pull request #176 from nick-vogel/phon-quiet-hours-text)
**Reviewed at:** HEAD `bbc6eea` (Merge remote-tracking branch 'origin/main' into phon-163-server-tests; branch commits `44bfc5e`, `dcd476b`, `ee6a922`) + 0 files with uncommitted changes, 0 untracked, 33 files total, +124 / −658. A fresh review (`--fresh`): reviews 1 to 8 are of this issue's earlier branches.
**Reviewed against:** `nick-vogel/phon#163`, the audit's `ledger.csv` and `report.md`, `.claude/rules/testing.md`, `.claude/rules/public-repository.md`, the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`, and the claims in the body of pull request #178, which is already open
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents + verify pass

## What was verified and how

| Check                                   | Method                                                                                   | Result                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Types                                   | `pnpm --filter @phon/server typecheck`                                                   | Pass                                                                                                |
| Lint                                    | `pnpm lint`                                                                              | Pass, 444 files                                                                                     |
| Private terms                           | `pnpm check:private --range origin/main..HEAD`                                           | Pass                                                                                                |
| Server tests                            | `pnpm --filter @phon/server test`, here and in CI on `bbc6eea`                           | Pass. CI prints 967 Vitest tests in 46 files, and 29 Node tests                                     |
| Product source                          | `git diff --name-only 5bef83c`                                                           | Only `apps/server/test` changes                                                                     |
| Each removed test has a cover           | Two agents, by breaking the source or by reading. The table at the end marks which       | Two removals lost something: findings 2 and 3                                                       |
| Tests the ledger says must stay         | Read against the ledger's rejected rows and `reason` column                              | All present, including `roles.test.ts:309` and the two rejected email sign-in tests                 |
| The new sync checks can fail            | `roster-sync` and `small-group-sync` run with the base's three fakes                     | Both new checks fail there; the other 96 tests pass                                                 |
| The gaps in findings 1 to 4             | `repro/server-test-gaps.patch` breaks the source in four places                          | The branch's tests catch none of the four. The base's removed tests catch those of findings 2 and 3 |
| The recommended fixes                   | Applied in a scratch checkout, with the broken source and with the real one              | Each fails on its break. All pass on the real source                                                |
| Tests new to the branch against `$BASE` | Not a useful oracle here: the branch changes no source, so every test passes at the base | Replaced by breaking the source                                                                     |
| App and scripts suites                  | Not run here: no file of theirs changes                                                  | CI passes both on `bbc6eea`                                                                         |

**Overall:** No product behaviour changes, and no private channel, tenant isolation or child safety rule lost its test. Two removed tests held something their named cover does not, and one reworked check still cannot fail. All three are small test edits. Fix them before the merge.

## Approach decisions

- A refusal that must grant nothing is tested with an exchange that succeeds and is then refused, so that there is something to grant. The case mirrors the nonce row in `apps/server/test/sign-in.test.ts:181`.
- The refusals of a start are one table over both `/auth` start routes. This is the second of the two fixes the ledger offers in row batch06-10.
- A check that a removed test held alone moves into the test that stays, as the branch already does.

## Confirmed Issues

### 1. The check that a refused connect "grants nothing" cannot fail — MEDIUM

- **Location:** `apps/server/test/connect.test.ts:559`
- **Attribution:** introduced. `ee6a922` replaced the old check, which could not fail either, with this one. Pull request #178 lists it under "Can fail now".
- **Real-world trigger:** none today, because the source is right. It would take a later change that gives the role before it refuses. The severity follows the tautology audit: a check on who becomes a church's admin claims cover it does not have.

**Evidence**

```ts
(request) => ({ ...request, codeVerifier: 'x'.repeat(43) }),
...
// The church answers 403 to a person it does not know.
expect(await roleOf(planningCenter, organizationId, 'ana')).toBe(403)
```

**Failure mode:** with a wrong verifier, Planning Center issues nothing, and `exchangeCodeForTokens` answers null at `apps/server/src/planning-center.ts:107`. The Worker never learns the person or the church, so it has nobody to give a role to. With the source changed to make Ana an admin and only then answer 400 to a wrong nonce, this test and the rest of `connect.test.ts` pass.

**Recommended fix**

```diff
-  it('refuses a refused exchange with sign-in-failed, and grants nothing', async () => {
+  it.each([
+    ['a verifier that does not match the challenge', { codeVerifier: 'x'.repeat(43) }],
+    ['a nonce that does not match the ID token', { nonce: 'another-nonce-value' }],
+  ])('refuses %s with sign-in-failed, and grants nothing', async (_label, change) => {
     const planningCenter = fakePlanningCenter()
     const organizationId = newOrganizationId()

     const run = await connectChurch(
       planningCenter,
       { organizationId, personId: 'ana', administrator: true },
-      (request) => ({ ...request, codeVerifier: 'x'.repeat(43) }),
+      (request) => ({ ...request, ...change }),
     )
```

**Remediation brief**

- **Design intent:** `POST /auth/connect` exchanges the app's code, checks the ID token, checks that the person is a Planning Center administrator, and only then makes them an admin of the church. A refusal at any step leaves the church's directory without them. A wrong nonce is refused after Planning Center has named the person, so only that row can show a role given too early.
- **Full surface:** `apps/server/test/connect.test.ts:559-573`. The "Can fail now" line about a refused church connection in the body of pull request #178 becomes true with this fix.
- **Must preserve:** the wrong verifier row, the 400, the `sign-in-failed` body and the `roleOf` check at the end.
- **Do not touch:** `apps/server/test/connect.test.ts:671`, which the ledger says must stay (batch06-09).
- **Proof:** see "The proof for findings 1 to 4" below. The nonce row fails with `expected 'admin' to be 403`.

### 2. No test aims to check that an admin's removal by oversight removes the message — MEDIUM

- **Location:** `apps/server/test/moderation.test.ts:140`
- **Attribution:** introduced. `dcd476b` removed "lets an admin remove in a private channel they read by oversight", which read the history back as a member.
- **Real-world trigger:** none today, because the source is right. An admin who is not in a private channel and removes a message there is a normal use, and a later break would leave the message up while the admin is told that it is gone.

**Evidence:** the test that stays checks the 204 and the oversight record, and never the message:

```ts
expect((await act(churchId, message.id)).status).toBe(204)
expect(
  (await readOversightLog(churchId, 'ana')).views.map((v) => [v.adminId, v.channelId]),
).toEqual([['ana', 'staff']])
```

**Failure mode:** with `removeMessage` changed to answer 204 and remove nothing for an admin reading by oversight, all 24 tests of `moderation.test.ts` pass. The base's removed test fails on a break of the same kind. In nine related files, one agent found a single test that fails: `apps/server/test/failed-eviction.test.ts:110`, which is about a socket that should have closed.

**Recommended fix**

```diff
-    ['removes', (churchId: string, id: string) => removeMessage(churchId, 'ana', 'staff', id)],
-    ['pins', (churchId: string, id: string) => pinMessage(churchId, 'ana', 'staff', id)],
-    ['unpins', (churchId: string, id: string) => unpinMessage(churchId, 'ana', 'staff', id)],
-  ])('records an admin who %s in a private channel they read by oversight', async (_l, act) => {
+    ['removes', (churchId: string, id: string) => removeMessage(churchId, 'ana', 'staff', id), []],
+    ['pins', (churchId: string, id: string) => pinMessage(churchId, 'ana', 'staff', id), ['Staff only']],
+    ['unpins', (churchId: string, id: string) => unpinMessage(churchId, 'ana', 'staff', id), ['Staff only']],
+  ])('records an admin who %s in a private channel they read by oversight', async (_l, act, left) => {
@@
     ).toEqual([['ana', 'staff']])
+    const { messages } = await readHistory(churchId, 'cy', 'staff')
+    expect(messages.map((held) => held.body)).toEqual(left)
   })
```

Then run `pnpm format`, which wraps the long rows.

**Remediation brief**

- **Design intent:** an admin may moderate a private channel they are not in. The act goes through, and the oversight record names the admin and the channel. A removed message leaves the members' history and stays, marked, in the admins'.
- **Full surface:** `apps/server/test/moderation.test.ts:140-155`. `readHistory` is already imported there.
- **Must preserve:** the empty record before the act, the 204, and exactly one record after it. Read the history as Cy, a member: a read by Ana adds a record of its own.
- **Do not touch:** `apps/server/test/failed-eviction.test.ts`.
- **Proof:** see below. The "removes" row fails with `['Staff only']` where it expects `[]`.

### 3. No test checks that `/auth/connect/start` refuses a bad start — MEDIUM

- **Location:** `apps/server/test/sign-in.test.ts:56`, the table the removed test was said to repeat
- **Attribution:** introduced. `44bfc5e` removed "refuses a start with no PKCE challenge" from `connect.test.ts`.
- **Real-world trigger:** none today. `/auth/start` and `/auth/connect/start` share one function, so the table covers the second route only while they do. Rated MEDIUM because the route starts the sign-in that names a church's admin, and sign-in findings are never LOW.

**Evidence:** the table asks one route only: ``const response = await fetchDeployed(`/auth/start?${query}`)``. `start` in `apps/server/src/sign-in.ts:75` serves both, and tells them apart by its `scope` argument.

**Failure mode:** with the check skipped when `scope` is set, `/auth/connect/start` answers 302 to a start with no PKCE challenge, and every start test on the branch passes. The base's removed test fails with `expected 302 to be 400`.

**Recommended fix**

```diff
-    const response = await fetchDeployed(`/auth/start?${query}`)
+    for (const path of ['/auth/start', '/auth/connect/start']) {
+      const response = await fetchDeployed(`${path}?${query}`)

-    expect(response.status).toBe(400)
-    expect(response.headers.get('location')).toBeNull()
+      expect(response.status, path).toBe(400)
+      expect(response.headers.get('location'), path).toBeNull()
+    }
```

**Remediation brief**

- **Design intent:** a start route sends the browser to Planning Center only with a PKCE challenge, a state and a nonce of the right shape. Without all three it answers 400 and no `location`.
- **Full surface:** `apps/server/test/sign-in.test.ts:56-80`. `/connect/start` is a third route with its own `start` in `apps/server/src/connect.ts:53`, and `apps/server/test/connect.test.ts:54` covers it.
- **Must preserve:** all six rows and both checks.
- **Do not touch:** `start` in either source file.
- **Proof:** see below. All six rows fail with `/auth/connect/start: expected 302 to be 400`.

### 4. The quiet hours table passes when the minutes are ignored — LOW

- **Location:** `apps/server/test/unit/pure.test.ts:112`
- **Attribution:** pre-existing, exposed. The four removed tests used whole hours too, but this table is now the only test of the edges, and its times such as `21:59` read as if they check the minute.
- **Real-world trigger:** none today, because the source is right. The app sets quiet hours in steps of 30 minutes (`apps/app/app/quiet-hours.tsx:27`), so windows such as 21:30 to 06:30 are real. A break would hold or send a push up to an hour wrong, which is a nuisance and loses nothing.

**Evidence**

```ts
['22:00', '02:00', ['22:00', '23:30', '00:30', '01:59'], ['21:59', '02:00', '12:00']],
['13:00', '15:00', ['13:00', '14:59'], ['12:59', '15:00', '00:30']],
```

**Failure mode:** both windows start and end on the hour, so cutting `21:59` to `21:00` changes no answer. With `hour * 60 + minute` changed to `hour * 60` in `apps/server/src/alerts.ts:156`, the table passes. It also passes with the minutes dropped in `minutesOf`.

**Recommended fix**

```diff
       ['13:00', '15:00', ['13:00', '14:59'], ['12:59', '15:00', '00:30']],
+      ['07:15', '07:45', ['07:15', '07:44'], ['07:14', '07:45']],
```

**Remediation brief**

- **Design intent:** a window holds from its start up to, not including, its end, to the minute, on the clock in the person's own zone.
- **Full surface:** the one table.
- **Must preserve:** both rows there now. They catch a start that is left out, an end that is counted in, and a window past midnight.
- **Do not touch:** the zone tests in `apps/server/test/quiet-hours.test.ts`, which hold the zone half of the rule.
- **Proof:** see below. The row fails at `07:15` with the patch. With the minutes dropped in `minutesOf` instead, it fails at `07:14`.

### 5. Pull request #178 does not name what covers each removed test — LOW

- **Location:** the body of pull request #178, "Repeated tests gone"
- **Attribution:** introduced. #163 asks: "Each test removed names the test that still covers its behaviour." Pull requests #170 and #172 each carry a table for it.
- **Real-world trigger:** a reader of this pull request, now or later, who asks whether a removed test is safe to lose.

**Evidence:** the body says "the behaviour was broken on purpose in a throwaway copy, and the test that stays failed", for each one, and names none of them. Findings 2 and 3 show two removals for which that did not hold in full.

**Recommended fix:** add a "Removed" and "Covered by" table to the body, from "What covers each removed test" below, and correct the sentence for those two.

**Remediation brief**

- **Design intent:** the body carries the proof of each cut, so nobody has to repeat it.
- **Full surface:** the body of pull request #178. The commit messages stay as they are.
- **Must preserve:** the rest of the body, and its line counts and test counts, updated after the fixes. Findings 1 to 4 add one Vitest test, which makes 968.
- **Do not touch:** the commits already pushed.
- **Proof:** `gh pr view 178 --repo nick-vogel/phon --json body --jq .body | grep "Covered by"` prints the table's header. Run `pnpm check:private --stdin` on the new body first.

### 6. Two test names leave out the rule that moved into them — LOW

- **Location:** `apps/server/test/alert-levels.test.ts:132` and `apps/server/test/small-group-sync.test.ts:948`
- **Attribution:** introduced by `dcd476b` and `ee6a922`.
- **Real-world trigger:** a maintainer who reads the name, takes the extra lines for leftovers and cuts them. No other test in either file is named for those rules.

**Evidence:** the first now also checks that another member's alert level stays. The second now also checks that a chat admin keeps the role once out of the Group. Both checks work: each fails when its rule is broken. `tests-state-a-rule` asks a name to say which rule the test holds.

**Recommended fix**

```diff
-  it('turns a private channel off, and gets nothing, not even an @mention', async () => {
+  it('turns a private channel off for themselves only, and gets nothing, not even an @mention', async () => {
```

```diff
-  it('lets a chat admin on no team who is in a synced Group open the church-wide channels as a member after a sync, and post in general', async () => {
+  it('lets a chat admin on no team who is in a synced Group open the church-wide channels as a member after a sync, post in general, and keep the role once out of the Group', async () => {
```

**Remediation brief**

- **Design intent:** one name, every rule the test holds.
- **Full surface:** the two lines.
- **Must preserve:** both test bodies.
- **Do not touch:** the other merged tests, whose names already say what moved in.
- **Proof:** `pnpm --filter @phon/server exec vitest run test/alert-levels.test.ts test/small-group-sync.test.ts` passes.

### 7. Comment hygiene — LOW (aggregated)

- `apps/server/test/support/mailer.ts:18` — "fails the test even when the code under test caught the refusal." → "fails the test even when the code under test caught the refusal, for an email refused before the test ends." One agent sent an email from the test Worker 0, 5 and 40 ms late: it was refused, and the tests passed. `fetchWith` waits for `waitUntil`, so a late email there is seen.
- `apps/server/test/support/mailer.ts:10` — "a Worker that should send none gets the refusing mailer" → "a Worker a test builds that should send none gets the refusing mailer". `fetchDeployed` runs the real entry, with its real mailer over the local `EMAIL` binding. Pre-existing, and in the comment above the one this branch rewrote.

## The proof for findings 1 to 4

One patch breaks the source in the four places. From the repo root, on a clean tree:

```sh
git apply docs/reviews/phon-163/repro/server-test-gaps.patch
pnpm --filter @phon/server exec vitest run test/connect.test.ts test/sign-in.test.ts test/moderation.test.ts
pnpm --filter @phon/server exec node --test test/unit/pure.test.ts
git apply -R docs/reviews/phon-163/repro/server-test-gaps.patch
```

- **Now:** 1 Vitest test fails and 108 pass, and all 10 Node tests pass. The one failure is the nonce row for `/auth/session` at `sign-in.test.ts:181`: the patch drops the nonce check from the exchange both routes share, to let the connect route give the role first. It fails before and after the fixes.
- **After the fixes:** 9 Vitest tests fail (that one, the nonce row of finding 1, the "removes" row of finding 2 and the six rows of finding 3), and the quiet hours test fails.
- **With the patch taken back:** 110 Vitest tests and 10 Node tests pass.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The private channel test was cut from both files. It was not: `roles.test.ts:309` holds the member and the chat admin, the empty list, and 404 on the history and the socket.
- A minor's refused post lost its test. The removed loop only saw the socket's 404 again, and `youth-access.test.ts:77` holds that for each channel kind. The pull request already names the older gap, a minor on a socket that was already open.
- Quiet hours outside UTC lost their test. With the zone forced to UTC, two tests of `quiet-hours.test.ts` fail.
- The failed send no longer covers a directory that fails both calls. `send-delivery.test.ts` still fails both in "tells a sender with no client ID too", and the merged test must fail `openersOf` alone, as ledger row batch07-15 says.
- `refusedEmails` blames the wrong test. No case was found. Only the email sign-in routes get the mailer, and no test sends a code request through the two entries that do not wait.
- The registry load after a list and a backfill lost its test. The two budgets at `registry-load.test.ts:151` and `:195` stay, and no state was found that a list or a backfill could leave behind.
- The User-Agent on a refused sign-in lost its test. A refusal makes the same Planning Center calls, and the directory refuses after them.
- The removed age rows, network recorder tests and flag fallback. None were removed. The ledger rates them medium or leaves them to the maintainer.

## Minor / nits

- `send-delivery.test.ts:141`: the retry under the same client ID sends another text than the one that failed. A real app sends the same one.
- `email-sign-in.test.ts:231`: the removed test asked for an address that another church knows, and the 21 requests now use strangers only. One of them could be `ada@example.org`.
- `support/services.ts`: `addMember` and `setLeaders` replace a birthdate or photo that a test held with `holdProfile` earlier, and `setBirthdate` and `setPhoto` do nothing for a person who has left every team. No test that this hides a fault from was found.
- `moderation.test.ts:139`: the group "a removal the server refuses" holds tests of removals the server allows. Pre-existing.

## Test quality

New test: 1, `inQuietHours` in `pure.test.ts`, which can fail on every edge but the minute (finding 4). Reworked checks that cannot fail: 1 (finding 1). Removal tests: 0. Snapshots: 0. The branch changes no source, so "red at the base" does not apply, and each new or moved check named in the tables here was tried against broken source or the base's fakes.

### What covers each removed test

"Broken" means the rule was broken in the source, and the test that stays failed. "Read" means the two were compared by reading.

| Removed                                                                       | Covered by                                                                                                  | How                                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| alert-levels: changes nothing for anyone else's alerts                        | alert-levels, "turns a private channel off, and gets nothing, not even an @mention"                         | Broken                                                     |
| alert-levels: announcements still push to a member who tried to turn them off | alert-levels, "cannot be turned off or down by any role" and the test after it                              | Read                                                       |
| announcements: stores every member's message in an open channel               | live-messages, "returns the messages in send order" and "returns the same message the live frame carried"   | Broken                                                     |
| birthdate-entry: the raw request checks                                       | birthdate-entry, "applies at once and is written to their Planning Center profile"                          | Broken for the body, read for the token                    |
| caller-limits: another caller has their own limit                             | caller-limits, "counts an IPv6 caller by its /64"                                                           | Broken                                                     |
| caller-limits: signed-in routes stay outside the limit                        | caller-limits, "enforces the local RateLimit binding at 100 requests per minute"                            | Broken                                                     |
| channel-creation: a chat admin cannot add themselves by creating one          | channel-creation, "cannot create a private channel, and nothing is created"                                 | Read                                                       |
| channel-list: the member's own ID and name                                    | roles, "tells a member they may create nothing and assign no roles"                                         | Read                                                       |
| channel-preview: null with no messages                                        | channel-preview, "is null once every message in the channel is deleted"                                     | Broken                                                     |
| channel-preview: a text message's fields                                      | channel-preview, "is replaced by the next message"                                                          | Read                                                       |
| church-list: names a nameless church on the next tick                         | church-list, "still applies the roster when the name read fails, and fills the name on a later tick"        | Broken                                                     |
| connect: `/auth/connect/start` with no challenge                              | **None until finding 3 is fixed**                                                                           | Broken, not caught                                         |
| connect: another administrator can connect afterwards                         | connect, "makes a person the sync already knows the first admin, keeping their name"                        | Read                                                       |
| email-sign-in: the answer to a send that fails                                | email-sign-in, "logs a send that fails after the answer"                                                    | Broken                                                     |
| email-sign-in: the right code after 99 wrong ones                             | email-sign-in, "counts only a wrong code for a live one"                                                    | Broken                                                     |
| email-sign-in: a church that is not connected, with no Planning Center call   | email-sign-in, "answers any number of requests at a church that is not connected"                           | Broken                                                     |
| images: an image ID no message has                                            | images, "refuses a person of another church who names the same channel and image IDs"                       | Read                                                       |
| live-messages: echoes to the sender                                           | live-messages, "returns the same message the live frame carried"                                            | Broken                                                     |
| live-messages: empty history                                                  | live-messages, "answers %s with an error frame and stores nothing"                                          | Broken                                                     |
| moderation: removal by oversight is allowed                                   | moderation, "records an admin who %s in a private channel they read by oversight"                           | Read                                                       |
| moderation: the message is gone after it                                      | **None by intent until finding 2 is fixed**                                                                 | Broken, not caught in the file                             |
| oversight: a private channel hidden from a member and a chat admin            | roles, "is hidden from %s who is not in it"                                                                 | Broken                                                     |
| quiet-hours: past midnight, and the end not included                          | pure, "holds from the start of a window up to, not including, its end"                                      | Broken                                                     |
| quiet-hours: none set                                                         | quiet-hours, "changes nothing for anyone else"                                                              | Read                                                       |
| quiet-hours: answers back what was set                                        | quiet-hours, "refuses invalid quiet-hours payloads with 400 and keeps what was set"                         | Broken                                                     |
| read-markers: read, with no mentions, before any message                      | channel-creation, "creates it for exactly the people it names", and the list test in channel-list           | Read                                                       |
| read-markers: unread, then read at the marker                                 | read-markers, "is each person's own"                                                                        | Read                                                       |
| read-markers: oversight carries neither unread nor mentions                   | oversight, "lists it as oversight that they may not post in, and reads its history"                         | Broken                                                     |
| registry-load: one call for five lists                                        | registry-load, "is one more churches call once the cache period has passed"                                 | Broken                                                     |
| registry-load: no added call after a list and a backfill                      | registry-load, "is one ownedBy call" and "stays within budget for a first registration"                     | Read                                                       |
| roles: a private channel is listed and opened by its members                  | channel-creation, "creates it for exactly the people it names", and youth-access, "opens each channel kind" | Read                                                       |
| roster-sync: a chat admin off every team stays, with their role               | roster-sync, "lets a chat admin taken off every team open the church-wide channels"                         | Broken                                                     |
| roster-sync: an admin with an active profile stays                            | roster-sync, "keeps the first admin, on no team and in no Group, current"                                   | Broken                                                     |
| send-delivery: counts no @mention                                             | send-delivery, "tells the sender, by its client ID, that it was not sent"                                   | Broken                                                     |
| sign-in: the User-Agent on every call                                         | sign-in, "gives the app a Phon session and no Planning Center token"                                        | Broken for a sign-in that succeeds, read for a refused one |
| urgent: `/me` offers it by role                                               | roles, the three "tells ..." tests of `/me`                                                                 | Read                                                       |
| youth-access: the minor's and the adult's lists                               | youth-access, "opens each channel kind for the minor and the adult as the rule says"                        | Broken, order by reading                                   |
| youth-access: the minor's post refused anywhere else                          | youth-access, the same test                                                                                 | Broken                                                     |
| youth-access: a private channel for adults only                               | channel-creation, "creates it for exactly the people it names"                                              | Read                                                       |

## Before opening the PR

- **CI readiness:** pull request #178 is open already, and every check passes on `bbc6eea`.
- **Commit hygiene:** commit this doc and `repro/server-test-gaps.patch`. One commit for each finding.
- **Likely reviewer asks:** the table of covers (finding 5).

## Verdict

**Ready once findings 1, 2 and 3 are fixed.** They are test edits in three files, and all three fixes were run. Findings 4 to 7 are LOW and can follow, but 4 is one line and 5 is an acceptance criterion of #163, so both fit the same pass. There are no CRITICAL or HIGH findings, and the server's source is untouched.

## Remediation

| Finding | State | Commit    | Proof                                                                         |
| ------- | ----- | --------- | ----------------------------------------------------------------------------- |
| 1       | Fixed | `8917f95` | With the patch the nonce row fails: expected 'admin' to be 403                |
| 2       | Fixed | `ac2dc4f` | With the patch the "removes" row fails: 'Staff only' where it expects nothing |
| 3       | Fixed | `e45b402` | With the patch all six rows fail: `/auth/connect/start` answers 302           |
| 4       | Fixed | `14d24a6` | With the patch the table fails at 07:15                                       |
| 5       | Fixed |           | The body of pull request #178 has the table                                   |
| 6       | Fixed | `cebb660` | Two names only                                                                |
| 7       | Fixed | `225cf65` | Two comments only                                                             |

The patch was run at `225cf65`: 9 of 110 Vitest tests and 1 of 10 Node tests failed, as the review said. It is deleted with this table, since its checks are in the suite now. `git show 225cf65:docs/reviews/phon-163/repro/server-test-gaps.patch` still has it.

On `b2e551d`, with `main` merged in (pull request #177), on Node 24: lint and type check pass, and 971 Vitest and 29 Node server tests pass.
