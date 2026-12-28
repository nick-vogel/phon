# Pre-PR review: phon#182 re-check of the fixes for review 1

**Branch:** `phon-182-push-taps` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `e17bb15` (phon#182 pre-PR review 1 remediation) + 0 files with uncommitted changes, 0 untracked, 31 files total, +1378 / −147
**Re-checked doc:** `docs/reviews/phon-182/pre-pr-review-1.md` (`--recheck`)
**Scope:** the fix commits, and nothing else on the branch:

- `b706017` finding 2: open the list at the message, so nothing newer is marked read
- `ee69aa4` finding 4: read the admin lists again when a push arrives or the app comes to the front
- `7367c0a` findings 1, 3 and 5: hold a tap until the notice is gone, and ask who the person is at each tap

The closure table names two more: `8c6d881` (question A, which also holds the finding 6 wordings) and `d8926d8` (question B). Their subjects do not say "finding", so they are outside the scope. Only the finding 6 wordings in `8c6d881` were checked. The tests of both commits ran as part of the suite.

**Reviewed against:** `pre-pr-review-1.md`, its findings and Approach decisions
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), one reader, no agents

## What was verified and how

Everything ran in two scratch checkouts outside the repository, on Node 26.3.0: HEAD, and `22457b0`, the parent of the first fix commit.

| Check                               | Method                                                                                                                        | Result                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Router tests                        | Jest, all 25 files at HEAD                                                                                                    | 212 pass                                                  |
| App Node tests                      | `node --test 'test/*.test.ts'`                                                                                                | 336 pass                                                  |
| App types, lint, privacy            | `tsc` for the app and `test/router`, `biome ci .`, `pnpm check:private` on the tree and on `origin/main..HEAD`                | Pass                                                      |
| Repro for findings 3, 4 and 5       | Review 1's `tap-outcomes.test.tsx`                                                                                            | 3 of 3 pass                                               |
| Repro for finding 2                 | Review 1's `read-marker-at-message.test.tsx`                                                                                  | 2 of 4 fail, and prove nothing: see Closure               |
| Finding 2 on the library's own list | A throwaway test with 30 messages, opened at the sixth, on both checkouts                                                     | The newest rows are no longer marked: see Closure         |
| Each fix has a test that can fail   | 13 edits, one at a time: findings 1, 2 and 3 undone, three rules of finding 4, and seven edits for the six rules of finding 5 | A test failed for all 13                                  |
| Return to a channel after a tap     | `repro/return-to-channel.test.tsx` on both checkouts                                                                          | 2 of 3 fail at HEAD, 3 of 3 pass at `22457b0` (finding 1) |
| New messages after a tap            | Three live messages after opening at the newest, on both checkouts                                                            | Same result on both                                       |
| The recommended fix for finding 1   | Applied in scratch, full Jest run with the repro and two throwaway tests, app types                                           | 230 pass, types pass                                      |
| Server suite, script tests          | Not run: no fix commit touches `apps/server` or `scripts/`                                                                    | Left to CI                                                |
| Node 24, which CI runs              | Not run: not installed here                                                                                                   | Left to CI                                                |
| iPhone, Android, Simulator          | Not run                                                                                                                       | The walk in review 1 is the implementer's, not repeated   |

**Overall:** All six findings are closed. The fix for finding 2 broke one thing: after a tap, a channel opens at the tapped message again each time the person comes back to it, where it used to open at its newest. Fix that before the PR.

## Prior-review closure

| Finding | Verdict                                     | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Closed                                      | The tap waits until the router has left the notice. Its test passes, and fails without the wait.                                                                                                                                                                                                                                                                                                                                                                                                |
| 2       | Closed, with a regression (finding 1 below) | With the library's own list, opened at the sixth of 30 messages, the furthest row marked read was the 13th. Before the fix it was the 25th. That is with the history answered at once. With the history held until the empty list had drawn, HEAD again marked no further than the 13th, but the old code gives no comparison: in that setup even a channel opened without a tap marked only up to the 8th. The 800-point rows are made up, so this shows direction and not what a phone marks. |
| 3       | Closed                                      | The moderator repro passes, and its test fails without `forgetMe()`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 4       | Closed                                      | All three lists are read again on the foreground and on a push. Reports keeps its rules, now in `useAdminList`.                                                                                                                                                                                                                                                                                                                                                                                 |
| 5       | Closed                                      | Each of the six rules was broken, and a test failed each time. The two extra tests (a failing server, the sign-in after a dropped tap) are there.                                                                                                                                                                                                                                                                                                                                               |
| 6       | Closed                                      | The three wordings are in `AGENTS.md:12`, `README.md:120` and `apps/app/src/push.ts`.                                                                                                                                                                                                                                                                                                                                                                                                           |

**Why review 1's repro for finding 2 fails and is not evidence:** its stand-in for the chat library always reports the newest row first, and never says the list is ready. The fix changes where the list opens and waits for that ready signal, so the stand-in no longer acts as the library does. `channel-opens-at-message.test.tsx` replaces it.

**One case stays, as review 1 accepted:** a channel already open at its newest, when the app comes back with new messages, can mark the newest before it moves to the tapped one.

## Approach decisions

- **Read marker during a jump:** overturned by the remediation. The list opens at the message, in place of holding the rows reported before a jump.
- **Admin lists that go stale:** the rules of Reports live in `apps/app/src/use-admin-list.ts`, which all three screens share.
- **How long a tapped message decides where the list opens:** until the person leaves the screen. After that, the channel opens at its newest, as any other opening does.

## Confirmed Issues

### 1. After a tap, a channel opens at the tapped message again each time the person comes back to it — MEDIUM

- **Location:** `apps/app/app/channels/[channelId].tsx:579`
- **Attribution:** introduced by `b706017`, the fix for review 1's finding 2. The same test passes at its parent, `22457b0`.
- **Real-world trigger:** someone taps a notification, reads on, opens Alerts from the channel's header, and goes back. The same holds when a second tap opens another channel or Reports over this one, and they go back.

**Evidence**

```ts
const newerThanTarget = chatMessages.findIndex(({ _id }) => String(_id) === messageId)
const openAtRow = newerThanTarget > 0 ? chatMessages.length - 1 - newerThanTarget : null
```

**Failure mode:** `messageId` stays in the route for as long as the screen is on the stack. Each return empties the messages and reads the history again, and the list treats that as a new opening and uses `initialScrollIndex` again. Proved with the library's own list: opened at a message, left for Alerts, 20 messages arrive, back. At HEAD the newest message is not drawn, and the rows around the tapped one are. At `22457b0` the newest is drawn. A channel opened without a tap shows its newest on both. A tap on the newest message fails the same way once later ones have arrived.

The person lands on something they have read, with the newer messages below the screen. Nothing is lost or wrongly marked read, which is why this is MEDIUM and not higher.

**Recommended fix** (tried: the repro passes, and so do the full router suite and the app's types):

```diff
   useFocusEffect(useCallback(() => closeSheets, [closeSheets]))
+  const [leftAt, setLeftAt] = useState<string>()
+  useFocusEffect(
+    useCallback(
+      () => () => {
+        if (openAt.current === null) setLeftAt(messageId)
+      },
+      [messageId],
+    ),
+  )
@@
-  const openAtRow = newerThanTarget > 0 ? chatMessages.length - 1 - newerThanTarget : null
+  const openAtRow =
+    newerThanTarget > 0 && messageId !== leftAt ? chatMessages.length - 1 - newerThanTarget : null
```

**Remediation brief**

- **Design intent:** a tap leads to its message once. `openAt` already holds that for the scroll and the highlight: it is null once the message was reached. `openAtRow` has to follow the same rule, or the list's opening position outlives the tap. Each focus of the screen is a new opening: it empties the messages and reads the history again.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:478-520` (`openAt`, `openAtMessage` and the focus effect beside them) and `:576-600` (`openAtRow` and `listProps`). Nothing else reads `openAtRow`.
- **Must preserve:** the first opening still starts at the message, so nothing newer is marked read on the way (`channel-opens-at-message.test.tsx`). A tap on another message of the open channel still moves to it. The sheets still close when the screen loses focus (`tapped-push.test.tsx`).
- **If the fix itself fails:** someone who leaves before the message was reached keeps it as the opening row, since `openAt` is still set. A message that is gone never loads, so it has no row and the channel opens at its newest.
- **Do not touch:** do not drop the row as soon as the message is reached. That turns `initialScrollAtEnd` back on while the list is on screen, and the list library then aims for its end again (`handleBootstrapInitialScrollDataChange` in `@legendapp/list` 3.7.2; read in its code, not run). Do not clear `messageId` from the route: the effect that closes the sheets and sets `openAt` depends on it.
- **Proof:** `cp docs/reviews/phon-182/repro/return-to-channel.test.tsx apps/app/test/router/ && pnpm --filter @phon/app exec jest test/router/return-to-channel.test.tsx`. Now 2 fail and 1 passes, after 3 pass. Keep the test, without the repro line in its header.

## Needs Further Investigation

### A. How many newer rows a phone marks while it opens among tall messages

The list first places its rows by a guessed height of 64 points. In the test above that let rows a little newer than the tapped one count as on screen before their real height was known. The test's rows are 800 points high and measured late, so a phone may never do this. **To settle it:** on the walk review 1's question C still owes (a long channel with images), log what is sent to the read marker when a tap opens a message halfway up. If it is newer than the last row on screen, hold the marker until the list says it is ready.

## Reviewed and Dismissed

- The list stops following new messages once the tapped message is no longer the newest: no. Three live messages gave the same result before and after the fix.
- A failed `/me` at a tap forgets who the person is: true, and accepted in review 1. A pull on the channel list does the same.
- A push during an admin's own reload hides that reload's failure: no. The request stays marked as asked for until a read lands, so the newer read tells its failure.
- Reports lost a rule in the move to `useAdminList`: no. The code is the same, with the reload on a push added.

## Minor / nits

- Review 1's proof commands name two files under `docs/reviews/phon-182/repro/` that were never committed. This review ran the copies its session left behind. Their cases now live in `tapped-push.test.tsx`, `admin-lists.test.tsx` and `channel-opens-at-message.test.tsx`, so nothing needs restoring.
- The first line of the comment on `useTappedPush` in `apps/app/src/push.ts` runs past the width of the lines around it.

## Test quality

The fixes add three test files and extend two. Every edit in the table above made at least one of them fail, so none is empty. No removal tests were added. The gap is finding 1: no test leaves a channel that a tap opened and comes back.

## Before opening the PR

- **CI readiness:** green here on Node 26. CI runs Node 24.
- **Commit hygiene:** commit this doc and `repro/return-to-channel.test.tsx`.
- **Likely reviewer asks:** after the fix, repeat one step of the device walk: tap, open Alerts, go back.

## Verdict

**Not ready to open a PR.** Fix finding 1 first. Question A can wait for the device walk that must happen before the flag is turned on.

## Remediation

| Finding    | Commit    | What changed                                                                                                                                                                                 |
| ---------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | `0d690d9` | The tapped message sets where the list opens until the person leaves the screen. The repro is now `apps/app/test/router/return-to-channel.test.tsx`: 2 of its 3 cases failed before the fix. |
| Question A | none      | Left for the walk on real phones, before the flag is turned on.                                                                                                                              |
