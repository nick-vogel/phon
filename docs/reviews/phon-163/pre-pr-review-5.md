# Pre-PR review: phon#163 Cut app tests that repeat another test

**Branch:** `phon-163-app-tests` vs `origin/main` (merge-base `fa1095d`, Merge pull request #171 from nick-vogel/phon-163-app-source)
**Reviewed at:** HEAD `fc0cb88` (Merge branch 'main' into phon-163-app-tests; branch commits `0faaaf3`, `4f5b978`, `b8d1789`) + 0 files with uncommitted changes, 35 files total, +282 / −864. A fresh review of the whole branch. Reviews 1 to 4 in this folder cover PR #170 and PR #171.
**Reviewed against:** phon#163, parent phon#156, the app test rows of the audit's `ledger.csv` and `report.md`, `AGENTS.md`, `.claude/rules/`, the global rules, and the body of PR #172
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, 2 code-review agents + verify pass

## What was verified and how

"Old tests" are `apps/app/test` at `fa1095d`, "new tests" are the branch's. The source is the same at both, so each ran against the same mutations, in scratch copies outside the repository.

| Check                                       | Method                                                                                                                     | Result                                                                                                                                                                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy                        | `pnpm exec biome check apps/app/test`, `pnpm --filter @phon/app typecheck`, `pnpm check:private --range origin/main..HEAD` | Pass                                                                                                                                                                                                                                      |
| App tests                                   | `pnpm --filter @phon/app test`, on Node 26                                                                                 | 341 Node and 179 Jest tests pass. Jest's "worker process has failed to exit gracefully" warning also appears, as review 3 recorded for earlier branches.                                                                                  |
| CI                                          | `gh pr checks 172`, run 52331673692 on `fc0cb88`                                                                           | Lint, app and server tests pass                                                                                                                                                                                                           |
| Scope                                       | `git diff --stat fa1095d HEAD -- . ':!apps/app/test'`                                                                      | Empty: no shipped code changes                                                                                                                                                                                                            |
| Removed unit tests                          | 24 source mutations, each against the old and the new Node tests, leaving out `chat-patch-worklets.test.ts`                | The old tests catch all 24. The new ones catch 20. The other four are the alert and sound permissions (finding 1), the `team` label (finding 2), the announcements label (named in the PR), and the KLIPY text, which router tests catch. |
| Wrong code limit (503)                      | An agent made `checkCode` answer `wait` for a 503                                                                          | Caught by "answers try-again for a 200 with no token, any other status, or no network"                                                                                                                                                    |
| KLIPY search text                           | Changed the text, ran the composer router tests                                                                            | 6 tests fail, as the PR says                                                                                                                                                                                                              |
| Mention list's email row                    | Removed the `(?:^\|\s)` guard in `mention-completion.tsx`                                                                  | The new row fails. The old suite passes, 26 of 26.                                                                                                                                                                                        |
| Auth return links on the sign-in screen     | An agent let the links through `redirectSystemPath`, both and then one                                                     | The email code screen test fails both times. The removed test missed the second.                                                                                                                                                          |
| Long press with the React action on         | Read both tests                                                                                                            | Same setup, gesture and assertions as the first test in the file                                                                                                                                                                          |
| Two dropped negative checks                 | An agent made the turned-off path set the error too. Read the oversight one.                                               | Neither could fail                                                                                                                                                                                                                        |
| Splash screen dependency                    | Took the package out of `apps/app/node_modules`, ran the type check                                                        | Fails on `app/_layout.tsx`                                                                                                                                                                                                                |
| Colour check                                | An agent compared the old and new patterns over 170 files and the 149 names. Planted `'White'` and `hwb()`.                | No name lost, no new false positive, both plants caught                                                                                                                                                                                   |
| Shared fixtures                             | Read each converted test for a changed default                                                                             | No test became vacuous. Reader is `person-1`, author is `person-2`.                                                                                                                                                                       |
| Shared socket, sign-in and Reanimated patch | Read `channel-socket.ts`, `fakes.ts`, `signed-in.ts` and the import order                                                  | Sound. A later `answerServer` replaces an earlier one, and `hold()` never opens a socket.                                                                                                                                                 |
| `await cleanup()`                           | Read `reset.ts` and the library                                                                                            | Correct: `cleanup` is async, and it runs before the fakes reset                                                                                                                                                                           |
| Server tests                                | Not run here                                                                                                               | No server file changes. CI ran them.                                                                                                                                                                                                      |
| Phone or simulator run                      | Not run                                                                                                                    | No shipped code changes                                                                                                                                                                                                                   |

**Overall:** The cuts hold, and several tests are stronger than before. No test became vacuous. Five LOW findings remain: two fixed values lost their only test without the PR saying so, and three cleanups stop partway. None blocks the merge.

## Approach decisions

- A permission request is checked where the app sends it, in `push-registration.test.tsx`, and not by comparing the constant with a copy.
- Router tests take the signed-in member, the channel list and the launch answers from `router/signed-in.ts`. A test with a failing or held route answers it after `signIn()`, or keeps its own block.
- The audit's owner decisions in this branch (batch08-16, 08-19, 08-20, 08-25, 09-04) follow the report's recommendation. Review 3, item A, records that the maintainer approved all of them.

## Confirmed Issues

### 1. No test checks that the prompt asks iOS for alerts and sounds — LOW

- **Location:** `apps/app/test/router/push-registration.test.tsx:351`
- **Attribution:** Introduced by `4f5b978` (phon#163 cut the app's unit tests that repeat another test or a fixed value). The removed test in `app-badge.test.ts` compared all three permissions.
- **Real-world trigger:** None today, since the constant is right. It needs a later edit of `NOTIFICATION_PERMISSIONS`. LOW, capped: no user path.

**Evidence**

```ts
await waitFor(() => expect(mockPermission.asked?.ios?.allowBadge).toBe(true))
```

**Failure mode** With the constant cut to `{ ios: { allowBadge: true } }`, all 9 tests in the file pass, and so do the Node tests. The iOS side reads a missing `allowAlert` or `allowSound` as false, so a new install would get no banner and no sound. The PR says the test reads "whether the prompt asks for the badge", but not that the other two lost their check.

**Recommended fix**

```diff
-  await waitFor(() => expect(mockPermission.asked?.ios?.allowBadge).toBe(true))
+  await waitFor(() =>
+    expect(mockPermission.asked).toEqual({
+      ios: { allowAlert: true, allowBadge: true, allowSound: true },
+    }),
+  )
```

Tried in a scratch copy: 9 of 9 pass on the real source, and this test fails on the mutation.

**Remediation brief**

- **Design intent:** `src/push.ts:64` passes `NOTIFICATION_PERMISSIONS` from `src/app-badge.ts:14` to `requestPermissionsAsync`. Passing any argument turns off the library's defaults, so every permission the app wants has to be named. The router mock records the argument.
- **Full surface:** `apps/app/test/router/push-registration.test.tsx:351` only. `mockPermission.asked` already holds the whole request.
- **Must preserve:** The `waitFor` is also how this test knows the prompt is open before the session ends. `asked` starts as `null` in `beforeEach`, so the new assertion still waits.
- **Do not touch:** `app-badge.test.ts`. The removed comparison with a copy stays removed.
- **Proof:** `node docs/reviews/phon-163/repro/app-test-mutants.mjs`. The first line says `SURVIVES` now and `caught` after.

### 2. The PR's list of what is no longer checked leaves out the team channel's label — LOW

- **Location:** the body of PR #172, and `apps/app/test/channel-list.test.ts:109`
- **Attribution:** Introduced by `4f5b978`, which removed the six label tests. Its message names announcements, small groups and team leads.
- **Real-world trigger:** None today. A later edit of the label would go unnoticed. LOW, capped: no user path.

**Evidence** The PR says: "the spoken kind for announcements, small group and team leads channels". The remaining `team` rows only match `/lead/i`, which comes from "you lead this team".

**Failure mode** With `team: 'team channel'` changed in `src/channel-list.ts:51`, every Node test passes. `open` and `private` are still caught. phon#163 asks that each removed test names what still covers it, so the list has to be complete.

**Recommended fix** Say "announcements, small group, team and team leads channels" in the PR body. No test is needed: each label is a fixed value, and the maintainer approved removing them.

**Remediation brief**

- **Design intent:** `KIND_LABELS` is a fixed table read by one line of `channelListView`. The remaining tests prove that a row speaks its kind, through `open` and `private`.
- **Full surface:** The PR body only. The commit is pushed and is not rewritten.
- **Must preserve:** The `open channel` assertion the branch added at `channel-list.test.ts:207`.
- **Do not touch:** The removed label tests stay removed.
- **Proof:** `node docs/reviews/phon-163/repro/app-test-mutants.mjs`. The second line keeps saying `SURVIVES`, which is what the PR should state.

### 3. Three router tests keep their own copy of the signed-in member and channel — LOW

- **Location:** `apps/app/test/router/channel-notices.test.tsx:18-31` and `:60-68`; `channel-send-delivery.test.tsx:18-31` and `:54-60`; `slow-network.test.tsx:35-48`
- **Attribution:** Pre-existing, exposed. The copies were on the base. This branch makes `signed-in.ts` the shared one and leaves these, though the PR says "One copy of the shared parts".
- **Real-world trigger:** A new required field on `Member` has to be added in each copy. LOW: tests only.

**Evidence** `MEMBER` and `CHANNELS` in all three files hash the same as the ones this branch removed from `dead-connection.test.tsx`. The audit's row batch09-13 lists 12 files, and no other open branch changes these three.

**Recommended fix**

- `channel-notices.test.tsx`: delete `MEMBER`, `CHANNELS` and the local `signIn`. Import `MEMBER` and `signIn` from `./signed-in`, add `const signInToChannel = () => signIn({ history: HISTORY, people: PEOPLE })`, and call it at the 13 places that call `signIn()`.
- `channel-send-delivery.test.tsx`: delete `MEMBER` and `CHANNELS`, import `MEMBER` and `signIn`, and make the seven lines at 54-60 one `await signIn()`.
- `slow-network.test.tsx`: delete `MEMBER` and `CHANNELS`, and import both.
- Drop the imports that are then unused.

Tried in a scratch copy: 21 lines in, 76 out, lint and types clean, 56 of 56 tests in the three files pass.

**Remediation brief**

- **Design intent:** `signIn()` answers all five launch routes. A test that depends on a route failing or being unanswered must not use it unless it answers that route again afterwards.
- **Full surface:** The three files above. If they are left out instead, the PR body should name them.
- **Must preserve:** `channel-send-delivery.test.tsx:278-283` keeps its own block: it leaves `GET /channels` unanswered and has `GET /me` fail. The sign-in blocks in `slow-network.test.tsx` stay as they are, since they leave the messages and people routes unanswered.
- **Do not touch:** `birthdate-conflict.test.tsx`, which open branches of phon#93 change. `sign-in-flows.test.tsx`, `new-channel.test.tsx` and `ADMIN` in `channel-reactions.test.tsx` hold different people.
- **Proof:** `git grep -c "canAssignRoles: false" -- apps/app/test/router/channel-notices.test.tsx apps/app/test/router/channel-send-delivery.test.tsx apps/app/test/router/slow-network.test.tsx` prints each file now and nothing after. Then `pnpm --filter @phon/app exec jest test/router/channel-notices test/router/channel-send-delivery test/router/slow-network` passes.

### 4. Four exports have no reader now that their tests are gone — LOW

- **Location:** `apps/app/src/channel-reconnect.ts:12` (`reconnectDelayMs`), `apps/app/src/photo-size.ts:7` (`LONG_SIDE`), `apps/server/src/expo-push.ts:15` and `:21` (`ANDROID_MESSAGES_CHANNEL`, `ANDROID_URGENT_CHANNEL`)
- **Attribution:** Pre-existing, exposed. At the base, a test was the only outside reader of each. This branch removes those tests.
- **Real-world trigger:** None. The code works the same. LOW.

**Evidence** `git grep` over `apps` and `packages` finds each name only in its own file. The audit's rows batch08-17 and batch08-30 ask for the exports to go with the tests.

**Recommended fix** Remove the word `export` at the four places. This branch changes only tests, so put it on `phon-163-app-source-2`, the branch for shipped code, which still has all four.

**Remediation brief**

- **Design intent:** Each value is used inside its own file. The app's channel names live in `apps/app/src/notification-channels.ts`, and a test holds the server's to them through a real push.
- **Full surface:** The four lines above.
- **Must preserve:** The values and their comments. `notification-channels.test.ts`, `channel-reconnect.test.ts` and `photo-size.test.ts` hold the values without the exports.
- **Do not touch:** `mayCompose`, `NOTIFICATION_PERMISSIONS` and `GIF_SEARCH_PLACEHOLDER`: app files import them.
- **Proof:** `git grep -nE "export (const|function) (reconnectDelayMs|LONG_SIDE|ANDROID_(MESSAGES|URGENT)_CHANNEL)" -- apps` prints four lines now and none after. Lint, types and tests pass.

### 5. The icon test's copy of the colour pattern does not know `hwb()` — LOW

- **Location:** `apps/app/test/app-icon.test.ts:73-75`
- **Attribution:** Introduced by `0faaaf3` (phon#163 let React Native name the colours in the colour check), which added `hwb` to the check this comment says it follows.
- **Real-world trigger:** Someone puts an `hwb()` colour in the icon's SVG, outside a `fill`, `stroke`, `color` or `stop-color` attribute. LOW: unlikely, and those four attributes are checked separately.

**Evidence**

```ts
// A hex colour or a colour function anywhere, as the colour check finds one; `phon#251` is not.
assert.doesNotMatch(svg, /\b(?:rgba?|hsla?)\(|style=/)
```

**Recommended fix**

```diff
-    assert.doesNotMatch(svg, /\b(?:rgba?|hsla?)\(|style=/)
+    assert.doesNotMatch(svg, /\b(?:rgba?|hsla?|hwb)\(|style=/)
```

**Remediation brief**

- **Design intent:** The icon's artwork takes its colour from the theme, so the SVG may name none.
- **Full surface:** `apps/app/test/app-icon.test.ts:75`. `git grep hsla -- apps scripts` finds only this line and `colour-literals.test.ts:32`.
- **Must preserve:** The hex pattern, the `style=` check and the attribute check above them.
- **Do not touch:** The two patterns stay separate. The colour check reads `.ts` and `.tsx` files, not the SVG.
- **Proof:** `git grep -c "hsla?|hwb" -- apps/app/test` prints one file now and two after. `node --test apps/app/test/app-icon.test.ts` passes.

### 6. Comment hygiene — LOW (aggregated)

- `apps/app/test/fixtures.ts:19`: "A text message from someone else; each test sets what it reads." → "A text message from someone else. `report-rows.test.ts` reads this body." That file asserts `See you Sunday` three times without setting it.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The announcements, small group and team leads labels, and the development build profile, have no test: stated in the PR, and the maintainer approved it.
- The EAS preview build's internal distribution lost its check: a preview build sent to the store still fails "gives every store build a submit profile of the same name".
- `installChannelSocket().hold()` fires `onclose` on `close()`, which the old composer stand-in did not: the app marks its own closes first, so the screen never hears it.
- The new colour pattern reads any quoted word, so it could take a quote pair the old one skipped: no line in the app, source or scripts reads differently.
- `burntsienna` is now a colour: React Native draws it as one.
- The backslash handling in `scannedFiles` is gone: it only mattered on Windows, where nobody runs these tests.
- `reaction-bar-placement.test.tsx` presses at the frame's top plus 15: this matches every coordinate it replaced.
- The report fixture's author (`author`) no longer matches its message's (`person-2`): the code compares the report's author, so the tests now also catch a mix-up of the two.
- `QUESTION` in `dead-connection.test.tsx` moved from 09:01 to 09:00: nothing reads the time.
- The Node tests are outside `tsc`: the same at the base.

## Minor / nits

- `apps/app/test/colour-literals.test.ts:33` could say the word is matched in any case, since the check lowercases it before asking React Native.
- `phon-163-app-source-2` holds this branch's three commits. Fixes made here have to be merged there too.

## Test quality

The branch adds no whole new behaviour, so its tests pass at the base by design: the source is the same. They were checked by mutation instead. New or stronger assertions: the `hwb()` and `'White'` samples, the `open channel` label, the read-only composer comparison, the email row, the badge permission, and the single padding and build number tests. Each fails on its mutation. Tautology shapes: 0. Removal tests: 0. To strengthen: finding 1.

## Before opening the PR

- **CI readiness:** PR #172 is already open, green and mergeable.
- **Commit hygiene:** Commit this doc and `repro/app-test-mutants.mjs`.
- **Likely reviewer asks:** The two gaps in the PR's coverage list (findings 1 and 2).

## Verdict

**Ready with follow-ups.** 0 CRITICAL, 0 HIGH, 0 MEDIUM, 6 LOW, one of them a comment. No finding blocks the merge. Findings 1, 2, 5 and 6 are a few lines and fit this branch. Finding 3 fits here too, or the PR can name the files left out. Finding 4 belongs on `phon-163-app-source-2`. The branch claimed no prior review findings.

## Closure

PR #172 kept its reviewed head, so its fixes land with the next part of phon#163, together with this doc.

| Finding | Closed by                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1       | The push registration test compares the whole request. The review's mutation script said `SURVIVES` before and `caught` after. |
| 2       | The body of PR #172 names the team channel's label.                                                                            |
| 3       | The three files use `signed-in.ts`.                                                                                            |
| 4       | The four exports are gone.                                                                                                     |
| 5       | The icon test's pattern knows `hwb()`.                                                                                         |
| 6       | The fixture's comment names its reader.                                                                                        |

The script, `repro/app-test-mutants.mjs`, is not committed: its first mutation is caught now, and its second is the gap the PR states.
