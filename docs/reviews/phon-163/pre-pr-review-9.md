# Pre-PR review: phon#163 Cut the last repeated app tests, and fix the script tests

**Branch:** `phon-163-app-tests-2` vs `origin/main` (merge-base `92b65f9`, Merge pull request #174 from nick-vogel/phon-163-app-source-2)
**Reviewed at:** HEAD `0bf22fd` (Merge remote-tracking branch 'origin/main' into phon-163-app-tests-2) + 0 files with uncommitted changes, 0 untracked, 21 files total, +199 / −609. A fresh review of the whole branch. Reviews 1 to 8 in this folder cover PRs #170, #171, #172 and #174.
**Reviewed against:** phon#163, the app test and script rows of the audit's `ledger.csv`, `AGENTS.md`, `.claude/rules/`, the global rules, and the body of PR #175, which is already open on this HEAD
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents + verify pass

## What was verified and how

"Old tests" are the files at `92b65f9`, "new tests" are the branch's. The app source is the same at both, apart from one lost `export`, so both ran against the same mutations, in scratch copies outside the repository.

| Check                           | Method                                                                                                                       | Result                                                                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy            | `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, and again with `--range origin/main..HEAD`                              | Pass                                                                                                                                                                                                                             |
| App tests                       | `pnpm --filter @phon/app test`                                                                                               | 329 Node and 176 Jest tests pass. Jest's "worker process has failed to exit gracefully" warning appears, as in review 5.                                                                                                         |
| Script tests                    | `pnpm test:scripts`                                                                                                          | 159 pass                                                                                                                                                                                                                         |
| CI                              | `gh pr view 175`, runs 52339184258 and 52339234025 on `0bf22fd`                                                              | Lint, app, script and server tests pass                                                                                                                                                                                          |
| Merge with `main`               | `git merge-tree --write-tree origin/main HEAD`                                                                               | Clean. `main` is one pull request ahead, in `quiet-hours.tsx` only.                                                                                                                                                              |
| Removed message tests           | 25 mutations of `channel-messages.ts`, against the old and the new unit tests                                                | The new tests catch 22. The other three are two ways to lose the deleted mark (finding 2) and one extra member read (finding 3). The old tests catch those three, and miss two of the people list waits that the new ones catch. |
| Deleted mark, whole app suite   | History merge leaves deleted messages out, all Node and Jest tests                                                           | All 329 and 176 pass (finding 2)                                                                                                                                                                                                 |
| Extra member read, router tests | An agent ran the 10 router suites that mention channels                                                                      | All 120 pass (finding 3)                                                                                                                                                                                                         |
| Second church                   | Sign-in screen shows only the first church, `sign-in-flows.test.tsx`                                                         | Old test fails (agent run), new test passes (finding 1)                                                                                                                                                                          |
| New request checks              | Month and day swapped, first person always sent, GIF page never moves, search words dropped                                  | Each fails its test                                                                                                                                                                                                              |
| Merged send tests               | An agent used one fixed client ID, then a Discard that keeps the send                                                        | Each fails its test                                                                                                                                                                                                              |
| Composer height                 | 9 mutations of the line count and line height in `theme.ts`                                                                  | The new `[3.5, 2]` row catches three lines at the largest text, which the old table and sweep missed. See Dismissed for the two that survive in practice.                                                                        |
| Contrast limit                  | Limit set to 4.47 and 4.55                                                                                                   | Both fail                                                                                                                                                                                                                        |
| Script wiring                   | Wrapped build, extra argument on a profile, unwrapped profile                                                                | Each fails                                                                                                                                                                                                                       |
| Exported git identity           | The three script suites with an author and a committer exported                                                              | 87 pass                                                                                                                                                                                                                          |
| Git identity from global config | The address test with `author.email` and `committer.email` in the global config                                              | Fails (finding 4)                                                                                                                                                                                                                |
| Recommended fixes               | Findings 1 to 3 applied in a scratch copy: `app-test-gaps.sh`, router type check, Biome. Finding 4: the three script suites. | All pass, and each mutation is caught                                                                                                                                                                                            |
| Server tests                    | Not run here                                                                                                                 | No server file changes. CI ran them.                                                                                                                                                                                             |
| Phone or simulator run          | Not run                                                                                                                      | No shipped behaviour changes                                                                                                                                                                                                     |

**Overall:** The cuts mostly hold, and several tests check more than before. Three cuts dropped a check that nothing else makes, although the PR says each has a cover. The app itself is right in all three places. Fix finding 1 before the merge. Findings 2 and 3 are one or two lines each and fit the same commit range.

## Approach decisions

- Carried forward: router tests take the signed-in member, the channel list and the launch answers from `router/signed-in.ts`. A test with a failing or held route answers it after `signIn()`.
- Carried forward: the maintainer approved every recommendation in the audit's report (review 3, item A). That covers dropping the border checks at sign-in (batch09-12).
- **Overturned in part:** batch09-12 also drops the second church. Finding 1 restores it, because it was the only check that every church is listed. The border checks stay out.
- A lost check goes back as an assertion in the test that stays, not as the removed test again. This mirrors how the branch merged the client ID and discard checks.

## Confirmed Issues

### 1. No test shows more than one church at sign-in any more — MEDIUM

- **Location:** `apps/app/test/router/sign-in-flows.test.tsx:161-196`, for `apps/app/app/email-sign-in.tsx:169`
- **Attribution:** Introduced by `40cf238` (phon#163 sign in through signed-in.ts in the last five router tests), found with `git log -S'Hilltop Chapel' 92b65f9..HEAD -- apps/app/test`.
- **Real-world trigger:** None today, since the screen lists every church. It needs a later edit of the list. As a plain coverage gap it would be LOW. It is MEDIUM because it guards sign-in, and a gap that touches sign-in is never LOW.

**Evidence**

```ts
test('the churches and the names to pick from are rows to press, and a name takes one press', async () => {
  answerServer('GET', '/churches', {
    status: 200,
    body: { churches: [{ churchId: 'church-1', name: 'Riverside Chapel' }] },
  })
```

**Failure mode** With `churches.churches.map(` changed to `churches.churches.slice(0, 1).map(`, a member of any other church cannot pick it, so they cannot sign in by email code. Every test in the file passes. No other router test answers `/churches` with more than one church. The old test failed, because it read the second row's borders. The PR says only that the lines around the rows lost their check.

**Recommended fix**

```diff
-    body: { churches: [{ churchId: 'church-1', name: 'Riverside Chapel' }] },
+    body: {
+      churches: [
+        { churchId: 'church-1', name: 'Riverside Chapel' },
+        { churchId: 'church-2', name: 'Hilltop Chapel' },
+      ],
+    },
```

```diff
-  await fireEvent.press(await screen.findByRole('button', { name: 'Riverside Chapel' }))
+  await fireEvent.press(await screen.findByRole('button', { name: 'Hilltop Chapel' }))
```

```diff
-  expect(serverRequests.at(-1)?.body).toMatchObject({ choiceToken: 'choice-1', personId: 'tess' })
+  expect(serverRequests.at(-1)?.body).toEqual({
+    churchId: 'church-2',
+    choiceToken: 'choice-1',
+    personId: 'tess',
+  })
```

**Remediation brief**

- **Design intent:** The email sign-in screen lists every church that connected Phon. The person picks theirs, and each later request carries that church's ID. Picking the second church proves both that it is listed and that its ID is the one sent. The old test proved only the first.
- **Full surface:** This one test: the `/churches` answer at `:164`, the press after "Sign in with an email code", and the body check at `:192`. The other `/churches` answers, at `sign-in-flows.test.tsx:106` and `:153`, `app-version-header.test.tsx:26` and `auth-routing.test.tsx:48`, test other rules and stay.
- **Must preserve:** The three presses (Tess, Tess, Ruth) and `chosen.count` of 1, which hold that a name takes one press. The 500 answer and its error line.
- **Do not touch:** Do not bring back `edges()` or any border width. The maintainer approved that cut, and `.claude/rules/testing.md` rule 2 excludes style values.
- **Proof:** `sh docs/reviews/phon-163/repro/app-test-gaps.sh` prints `finding 1: MISSED` now, and must print `finding 1: caught`. Then `pnpm --filter @phon/app exec jest sign-in-flows` and `pnpm --filter @phon/app typecheck`.

### 2. No test fails when the history drops a message marked as deleted — LOW

- **Location:** `apps/app/test/channel-messages.test.ts:416-421`, for `mergeHistory` at `apps/app/src/channel-messages.ts:55-70`
- **Attribution:** Introduced by `fc5fc17` (phon#163 cut the repeated channel message and composer height tests), which removed "shows a message as marked deleted when an admin sees it was deleted while down".
- **Real-world trigger:** None today. It needs a later edit of `mergeHistory`. LOW, capped: no user path.

**Evidence**

```ts
const stale = message('m1', 'ben', { pinned: pin, reactions })
const fresh = message('m1', 'ben')
assert.deepEqual(mergeHistory([stale], [fresh], emptyFrameRecord()), [fresh])
```

**Failure mode** The server sends deleted messages to admins only, marked. With the merge's filter also leaving out any message that has `deleted`, admins would no longer see them in a channel's history, and all 505 app tests pass. The other tests with a deleted message start after the merge. The PR says the merge tests catch what only the six removed tests caught, which is not true for this one.

**Recommended fix**

```diff
-    const fresh = message('m1', 'ben')
+    const fresh = message('m1', 'ben', { deleted })
```

**Remediation brief**

- **Design intent:** `mergeHistory` shows the newest history read as the server sent it, except where the socket has said something newer. Whether a deleted message is shown is the server's decision, so the merge never drops one or takes its mark off.
- **Full surface:** Line 419 only. `deleted` is already a constant at `:45` of the same file.
- **Must preserve:** The stale copy keeps its pin and its reaction, and the fresh copy has neither. Together they catch a stale copy that wins, a kept pin and kept reactions. All three were run against this fix and are still caught.
- **Do not touch:** The other five removed tests of this group. Each has a cover that fails on its mutation.
- **Proof:** `sh docs/reviews/phon-163/repro/app-test-gaps.sh` prints `finding 2: MISSED` now, and must print `finding 2: caught`.

### 3. No test fails when a channel keeps reading the member after a failed read recovered — LOW

- **Location:** `apps/app/test/channel-messages.test.ts:684-699`, for `memberReads` at `apps/app/src/channel-messages.ts:225-227`
- **Attribution:** Introduced by `fc5fc17`, which removed "reads the member again when a socket opens after the read failed".
- **Real-world trigger:** None today. It needs a later edit of `retry`. LOW, capped: no user path. The cost would be one extra request at each reconnect.

**Evidence**

```ts
retry() {
  if (!loaded) take()
},
```

**Failure mode** The removed test failed a read, landed the next, asked once more, and checked that nothing was read. The test that stays stops when the read lands. The first test in the group asks after a landing, but with no failure before it. `failing` stays true inside `memberReads` once a read lands, so with `if (!loaded || failing) take()` every later reconnect reads `/me` again. All unit tests pass.

**Recommended fix**

```diff
-  it('reads the member again each time it is asked while every read fails', async () => {
+  it('reads the member again each time it is asked while reads fail, and not once one lands', async () => {
```

```diff
     reads[2]?.answer('me')
     await settle()
     assert.deepEqual(applied, ['me'])
+    controller.retry()
+    assert.equal(reads.length, 3)
   })
```

**Remediation brief**

- **Design intent:** A channel screen reads the signed-in member once. After a failure, each socket open and each request from the member reads again, until one read lands. After that nothing reads it again.
- **Full surface:** This one test. `retry` is called from `apps/app/app/channels/[channelId].tsx:352` (socket open) and `:422` (the member asks), and both depend on the same check.
- **Must preserve:** The two failures reported in order, and one applied member.
- **Do not touch:** `memberReads` itself is right. `failing()` answers `!loaded && failing`, so the flag that stays true never reaches the screen.
- **Proof:** `sh docs/reviews/phon-163/repro/app-test-gaps.sh` prints `finding 3: MISSED` now, and must print `finding 3: caught`.

### 4. A git identity in the caller's global config still makes the privacy test fail — LOW

- **Location:** `scripts/lib/scratch-repo.mjs:10-20`
- **Attribution:** Pre-existing, untouched. `git show 92b65f9:scripts/lib/scratch-repo.mjs` has the same gap. `52aa988` (phon#163 fix the three open findings in the script tests) closes review 2, finding 1, for exported variables, and its new comment says "under the repository's own identity", which is not true for this case.
- **Real-world trigger:** A contributor whose global git config sets `author.email` or `committer.email` runs `pnpm test:scripts`, and one test fails. The privacy check itself is right.

**Evidence**

```js
const env = envWithoutGitDiscovery()
for (const name of IDENTITY) delete env[name]
```

**Failure mode** Git takes `author.email` and `committer.email` before `user.email`, from any config level, and the scratch repository sets only `user.*`. The test at `scripts/check-private-terms.test.mjs:344-358` then commits under the caller's address, and gets exit 0 where it expects 1.

**Recommended fix**

```diff
-  const env = envWithoutGitDiscovery()
+  const env = {
+    ...envWithoutGitDiscovery(),
+    GIT_CONFIG_GLOBAL: '/dev/null',
+    GIT_CONFIG_NOSYSTEM: '1',
+  }
   for (const name of IDENTITY) delete env[name]
```

**Remediation brief**

- **Design intent:** A scratch repository commits the same way in any caller's shell. Its own config, and an explicit `--author`, decide the identity.
- **Full surface:** `gitIn` only. Its callers are `scripts/check-private-terms.test.mjs`, `scripts/check-release-tag.test.mjs` and `scripts/check-rollback-target.test.mjs`. `initScratchRepo` sets the branch name and the `user.*` identity itself, so it needs nothing from the global config.
- **Must preserve:** The removal of the `GIT_AUTHOR_*` and `GIT_COMMITTER_*` names, the discovery scrub, and the throw on a failed command. The parent environment is not changed.
- **Do not touch:** `runIn`, `envWithoutGitDiscovery` and the privacy check. Real scripts must keep reading the caller's config.
- **Proof:** From the repository root, this fails now and must pass after:

  ```sh
  config=$(mktemp)
  printf '[author]\n\temail = someone@example.com\n[committer]\n\temail = someone@example.com\n' > "$config"
  GIT_CONFIG_GLOBAL="$config" pnpm exec vitest run scripts/check-private-terms.test.mjs -t 'author or committer address'
  rm "$config"
  ```

  Then `pnpm test:scripts`. With the fix, the three suites passed, 87 of 87.

### 5. Comment hygiene — LOW (aggregated)

- `scripts/lib/scratch-repo.mjs:10`: "so a caller's export would sign the commits." → "so a caller's export would name the commits' author and committer." In git, signing means a GPG or SSH signature.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The commits do not name a cover for each removed test: the body of PR #175 has the full table, which is what the issue asks for. Two of its rows need the correction under "Before opening the PR".
- The composer sweep over 26 text sizes is gone: a mutation that shows one line only between 1.2 and 1.9 now survives. The line count is one formula with a floor of two, so no plausible edit breaks only the middle. Rounding in place of flooring survives in the old tests too.
- `README.md:272` says only text messages show twice: correct. A photo or GIF is posted as an image with no client ID and no pending row.
- `signIn()` answers more routes than some old setups: every test that needs a failing or held route sets it after `signIn()`, and none sets one before.
- The members in `new-channel` and `sign-in-flows` lost four permissions: those tests read only `canCreate` and `canAssignRoles`.
- The admin turned under 18 still proves its rule: "Roles" shows before the save and goes after it.
- `/^Welcome/` as the wait for the channel list: no other text in the app holds "Welcome".
- `pull` could hang on a held answer: every pull with a held answer uses `startPull`.
- `listening.mockClear()` in `beforeEach`: the app adds its listeners in effects, not at import.
- `JSON.parse` in the fake server could throw: every string body the app sends through `fetch` comes from `JSON.stringify`, and photo uploads use another path.
- `peopleRetryMs` lost its `export`: nothing else imports it, and its waits are now written out.
- `.sort()` on pairs in `with-env.test.mjs`: script names are unique, so the order is stable.
- The early `rm` in `check-private-terms.test.mjs:478`: it removes the right folder, and the later one in `afterEach` accepts a folder that is gone.
- The three deleted proof scripts are named in review 2: their findings are closed and their checks are in the suite, as phon#162 did with other settled proofs.
- `saveSession('test-session')` twice more in `slow-network.test.tsx`: those tests never start the app, so they are not copies of the sign-in block.

## Minor / nits

- `birthdate-conflict.test.tsx:56` signs in a plain member for a test about an admin. The screen never reads the member, so it passes. `canManageBirthdates: true` would match the name.
- `channel-composer.test.tsx:113` and `:117` compare the whole query, so they also hold the order of its parts.
- `slow-network.test.tsx:60-66` does nothing when no list is on screen. Each test that pulls has a later check that would fail.

## Test quality

The branch adds no app behaviour, so its tests pass at the base by design, and a run at the base proves nothing. They were checked by mutation instead. Whole new tests: 0. New or stronger assertions: the saved birthdate, the person picked, the GIF page and search text, the people list waits, the two greys, the largest text row, the pin and reaction on the old copy, the script wiring, and the client ID line. Each fails on its mutation, apart from the client ID line, where the test already failed without it. Tautology shapes: 0. One is gone, the people list waits. Removal tests: 0. To strengthen: findings 1 to 3.

## Before opening the PR

PR #175 is already open, green and mergeable.

- **CI readiness:** Green on `0bf22fd`. The branch has to run again after the fixes.
- **Commit hygiene:** Commit this doc with `repro/app-test-gaps.sh`. Delete the script once findings 1 to 3 are closed, as this branch did with the last three.
- **Correct the PR body:** "For each row, the source was broken for a moment and the test that stays failed" does not hold for the dropped socket row and the member read row until findings 2 and 3 are fixed. "No longer checked by any test" leaves out the second church until finding 1 is fixed.

## Verdict

**Not ready to merge as it stands. Ready once finding 1 is fixed.** 0 CRITICAL, 0 HIGH, 1 MEDIUM, 4 LOW, one of them a comment. Findings 2 and 3 are not gates, but the issue asks that each removed test has a cover, and together they are four lines. Finding 4 can be a follow-up.

The branch claimed five earlier findings. Four are fixed in full: review 2, findings 2 and 3, and review 6, findings 2 and 3. Review 2, finding 1, is fixed as it was written, for exported variables, and finding 4 is the part it did not name. None was closed by a comment alone, apart from review 6, finding 3, which was about comments.

## Remediation

| Finding | State | Commit    | Proof                                                                                       |
| ------- | ----- | --------- | ------------------------------------------------------------------------------------------- |
| 1       | Fixed | `1d97074` | `app-test-gaps.sh` printed MISSED in the review and prints "finding 1: caught" now          |
| 2       | Fixed | `a8458d0` | The same script prints "finding 2: caught"                                                  |
| 3       | Fixed | `ba784c4` | The same script prints "finding 3: caught"                                                  |
| 4       | Fixed | `52f6af7` | The address test passes with an `author.email` and a `committer.email` in the global config |
| 5       | Fixed | `8fa6b3f` | The comment only                                                                            |

On `d4f2bea`, with `main` merged in, on Node 24: lint and type check pass, 329 and 176 app tests pass, and 159 script tests pass. `repro/app-test-gaps.sh` exits 0, so it is deleted with this table. `git show d4f2bea:docs/reviews/phon-163/repro/app-test-gaps.sh` still has it.
