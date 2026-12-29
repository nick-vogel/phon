# Pre-PR review: phon#182 Open what a notification is about when someone taps it

**Branch:** `phon-182-push-taps` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `bb1a685` (phon#182 Open what a notification is about when someone taps it) + 0 files with uncommitted changes, 0 untracked, 21 files total, +516 / −23
**Reviewed against:** phon#182, `AGENTS.md`, `.claude/rules/` and the global review rules. No plan, spec or earlier review of this branch exists (`--fresh` run).
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents (one on the code, one on the tests) + verify pass

## What was verified and how

Everything ran in scratch checkouts outside the repository, on Node 26.3.0, except one read-only run in the branch's own checkout.

| Check                                               | Method                                                                                                                            | Result                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Router tests                                        | Jest, all 22 files at HEAD                                                                                                        | **1 fails**, 194 pass (finding 1)     |
| The failing test again                              | `tapped-push.test.tsx` 3 times in parallel, the test alone, and in the branch's own checkout. The test agent ran it 14 more times | Fails every time                      |
| App Node tests                                      | `node --test 'test/*.test.ts'`                                                                                                    | 336 pass                              |
| Server tests this branch changes                    | Vitest on `flags`, `connect` and `roles`                                                                                          | 81 pass                               |
| Script tests                                        | `pnpm test:scripts`                                                                                                               | 159 pass                              |
| Rest of the server suite                            | Not run: the server change is one registry entry and its var                                                                      | Left to CI                            |
| App types, lint, privacy                            | `tsc` for the app and `test/router`, `biome ci .`, `pnpm check:private` on the tree and on `origin/main..HEAD`                    | Pass                                  |
| Read marker during a jump                           | `repro/read-marker-at-message.test.tsx`                                                                                           | Defect proved (finding 2)             |
| Role change and flag flip while the app runs        | `repro/tap-outcomes.test.tsx`, plus a throwaway test for the flag                                                                 | Defect proved (finding 3)             |
| A tap for an admin screen already open              | `repro/tap-outcomes.test.tsx`                                                                                                     | Defect proved (finding 4)             |
| New tests against the base, and against broken code | The new tests at `e243281` with stubs, and 28 mutants of the code                                                                 | See Test quality                      |
| The recommended fixes for findings 1 to 4           | Applied together in scratch (for finding 4, Birthdate requests only), full Jest run with both repro files, types and lint         | 202 pass, types and lint pass         |
| iPhone, Android phone, Simulator, Emulator          | Not run                                                                                                                           | Still owed: see Before opening the PR |

**Overall:** The core holds: the shape check, the permission checks, the flag, the time limit and the drop at a sign-out all work. The branch is not ready, because one of its own tests is red, and three more defects would show once the flag is on. All four have small fixes that were tried.

## Approach decisions

- **Waiting for a screen that comes first:** the hook waits until the router has left the oversight notice, not only until the guard's value flips.
- **Who the person is at a tap:** ask the server again with `forgetMe()` then `getMe()`, as a pull on the channel list does (`apps/app/app/index.tsx`).
- **Read marker during a jump:** hold the rows reported before the jump, and send them only when no jump follows.
- **Admin lists that go stale:** mirror `apps/app/app/reports.tsx` (reload in view and on the foreground, newest read wins, a loaded list survives a failed read nobody asked for), plus `subscribePushReceived` as the channel list uses it.

## Confirmed Issues

### 1. A tap that waited behind the oversight notice can be lost, and the branch's own test for it is red — MEDIUM (blocks the PR)

- **Location:** `apps/app/src/open-tapped-push.ts:19`, red test at `apps/app/test/router/tapped-push.test.tsx:105`
- **Attribution:** introduced. The hook and the test are both new in `bb1a685`.
- **Real-world trigger:** the suite, on every run. On a phone, `/me` and `/channels` would both have to answer before the router acts on the guard, which is unlikely over a network. With `/me` held back in a test, the channel opened. "MEDIUM, capped: upgrade if a device walk loses a tap after the notice."

**Evidence**

```ts
if (!ready) return
let stopped = false
void withinLimit(PUSH_TAP_LIMIT_MS, () => destinationOf(tapped.data))
```

**Failure mode**: `ready` turns true in the render where the person accepts the notice, while the router's stack is still `[oversight-notice]`. With instant answers, `navigate` runs on that stack, then the guard's own redirect replaces the channel with the list. Traced result: path `/`, stack `[oversight-notice, index]`, tap already forgotten. Without a tap the stack is `[index]`, so the race also leaves the notice under the list.

**Recommended fix** (alone, it turns the file green, 9 of 9):

```diff
-import { router } from 'expo-router'
+import { router, usePathname } from 'expo-router'
@@
   const tapped = useTappedPush()
+  const onNotice = usePathname() === '/oversight-notice'
@@
-    if (!ready) return
+    if (!ready || onNotice) return
@@
-  }, [tapped, ready, signedOut])
+  }, [tapped, ready, onNotice, signedOut])
```

**Remediation brief**

- **Design intent:** a tap is held in `expo-notifications` until `forgetTappedPush`. The root layout's guards decide which screens exist, and the router applies a guard change after the render that made it. A navigation belongs after that change has landed.
- **Full surface:** `apps/app/src/open-tapped-push.ts:14-32`. Its only caller is `apps/app/app/_layout.tsx:83`.
- **Must preserve:** a tap while signed out is still dropped, so that check stays before the new one. The update screen still holds a tap (`update-required-call.test.tsx`).
- **Do not touch:** the urgent setup screen needs no such wait: with instant answers its tap ended at `[index, channel]`. Do not turn the test green by delaying `/me` in it, which hides the race.
- **Proof:** `pnpm --filter @phon/app exec jest test/router/tapped-push.test.tsx` fails now and passes after.

### 2. Opening at an older message marks every newer message as read — MEDIUM

- **Location:** `apps/app/app/channels/[channelId].tsx:514`
- **Attribution:** introduced. The jump is new, and the order of these lines comes from this branch.
- **Real-world trigger:** several messages arrive in one channel and the person taps the notification of an earlier one.

**Evidence**

```ts
readMarker.current?.seen(rows)
listDrawn.current = true
openAtMessage()
```

**Failure mode**: the chat library opens its list at the end (`initialScrollAtEnd`), so the first rows reported hold the newest message. `seen` sends it as the read marker at once, and only then does the list jump back. The server's `markRead` then takes every mention in between off the person's total. They are left at the older message with nothing showing the later ones as unread. Proved: opening at `old` sends a marker for `new`.

Rated MEDIUM and not HIGH because an ordinary opening already marks up to the newest message. There, the person does land on it.

**Recommended fix** (tried: the repro and `channel-opens-at-message.test.tsx` pass):

```diff
   const loadedIds = useRef<ReadonlySet<string>>(new Set())
+  const historyLoaded = useRef(false)
+  const rowsBeforeJump = useRef<IMessage[] | null>(null)
@@
     openAt.current = null
+    rowsBeforeJump.current = null
     chat.current?.scrollToMessage(target, { animated: false, isHighlighted: true })
@@
     loadedIds.current = new Set(messages.map(({ id }) => id))
+    historyLoaded.current = facts.historyLoaded
     openAtMessage()
-  }, [messages, openAtMessage])
+    if (!facts.historyLoaded || rowsBeforeJump.current === null) return
+    readMarker.current?.seen(rowsBeforeJump.current)
+    rowsBeforeJump.current = null
+  }, [messages, facts.historyLoaded, openAtMessage])
@@
-      readMarker.current?.seen(rows)
+      const target = openAt.current
+      const jumps =
+        target !== null &&
+        (!historyLoaded.current || loadedIds.current.has(target)) &&
+        !rows.some(({ _id }) => String(_id) === target)
+      if (jumps) rowsBeforeJump.current = rows
+      else readMarker.current?.seen(rows)
       listDrawn.current = true
       openAtMessage()
```

**Remediation brief**

- **Design intent:** the read marker is the newest message the list says is on screen, and the server only moves it forward, so one early send cannot be undone. The list can report new rows in the commit that adds them, before this screen's effects run, so the handler cannot yet know whether the target loaded. That is why the rows are held and the effect decides.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:481-519`: the refs, `openAtMessage`, the `messages` effect and `onViewableItemsChanged`.
- **Must preserve:** an opening with no `messageId` marks as it does today. A target already on screen marks at once, since no later report comes for a list that does not move. A target that is gone marks the newest. `apps/app/src/read-marker.ts` and `test/read-marker.test.ts` stay as they are.
- **If the fix itself fails:** rows held while the history never loads are never sent. That is right, since the next opening sends them. One case stays: a channel already open when the app comes back can report the newest rows in the same commit that adds the target, and marks them.
- **Do not touch:** the target stays pending when it has not loaded yet. A tap on an open channel can arrive before the reconnect brings its message in.
- **Proof:** `cp docs/reviews/phon-182/repro/read-marker-at-message.test.tsx apps/app/test/router/ && pnpm --filter @phon/app exec jest test/router/read-marker-at-message.test.tsx`. Now 2 fail and 2 pass, after 4 pass. Keep these tests, merged into `channel-opens-at-message.test.tsx` or as their own file, without the repro line in the header.

### 3. A tap decides from the person's role as it was when the app started — MEDIUM

- **Location:** `apps/app/src/open-tapped-push.ts:39`
- **Attribution:** introduced. `getMe()`'s cache is older (`apps/app/src/api/client.ts:161`), and this branch is what relies on it at a tap.
- **Real-world trigger:** someone is made a chat admin while Phon stays open in the background. A report comes in, the server alerts them by their current role, and the tap shows the channel list. Birthdate request and new admin pushes read the same cached answer. Turning the flag on does not reach a running app either.

**Evidence**

```ts
const me = await getMe()
if (me.flags?.release_push_taps !== true) return null
```

**Failure mode**: `getMe()` keeps its answer for the session. Proved: with `/me` changed to a moderator after the start, a report push lands on `/`. This also makes the README's "The app first asks the server who the person is" untrue. The other way round is not a leak: someone demoted reaches a screen the server refuses to fill.

**Recommended fix** (tried: the repro passes, and so does the rest of the suite):

```diff
-import { getChannels, getMe } from './api/client'
+import { forgetMe, getChannels, getMe } from './api/client'
@@
+  forgetMe()
   const me = await getMe()
```

**Remediation brief**

- **Design intent:** the server decides what a person may open, so a tap is judged on its answer now. `forgetMe()` is the existing way to ask again.
- **Full surface:** `apps/app/src/open-tapped-push.ts:35-43`. The README sentence at `README.md:120` becomes true with the fix.
- **Must preserve:** a push the app does not understand asks the server nothing, so `forgetMe()` stays after the `subject === null` return.
- **Accepted cost:** one `/me` request for each understood tap, the flag off included. With no network, a tap for an admin screen now leaves the app where it was, as the README says.
- **Do not touch:** the cache in `getMe()`, which every screen shares.
- **Proof:** `cp docs/reviews/phon-182/repro/tap-outcomes.test.tsx apps/app/test/router/ && pnpm --filter @phon/app exec jest test/router/tap-outcomes.test.tsx -t moderator` fails now and passes after. Move the test into `tapped-push.test.tsx`.

### 4. A tap for an admin screen that is already open shows its old list — MEDIUM

- **Location:** `apps/app/app/birthdate-requests.tsx:45`, `apps/app/app/roles.tsx:51`, `apps/app/app/reports.tsx:63`
- **Attribution:** pre-existing, exposed. The two screens already loaded only once. This branch makes a tap lead to them, and `navigate` keeps a screen that is already on top.
- **Real-world trigger:** an admin leaves Phon on Birthdate requests, someone enters a birthdate, and the admin taps the alert. The screen can still say that nothing is waiting, until they pull down.

**Evidence**

```ts
useEffect(() => {
  void refresh()
}, [refresh])
```

**Failure mode**: proved for Birthdate requests: after the background, the foreground and the tap, the list was read once in total. Roles has the same code. Reports reloads on the foreground, so only a tap on a banner while Reports is in view is left stale there. That last case is read from the code, not run.

**Recommended fix:** in Birthdate requests and Roles, replace the mount effect with the pattern below. In Reports, call `come()` from `subscribePushReceived` inside its existing focus effect. Tried on Birthdate requests:

```diff
+  const reads = useRef(0)
+  const asked = useRef(false)
   const refresh = useCallback(async () => {
+    reads.current += 1
+    const current = reads.current
     try {
-      setLoad({ state: 'loaded', requests: (await getBirthdateRequests()).requests })
+      const { requests } = await getBirthdateRequests()
+      if (current !== reads.current) return
+      asked.current = false
+      setLoad({ state: 'loaded', requests })
     } catch (error) {
-      setLoad({ state: 'failed', message: describeLoad(error) })
+      if (current !== reads.current) return
+      const refused = error instanceof ServerError && error.problem === 'not-allowed'
+      const keeps = !asked.current && !refused
+      const failed: Load = { state: 'failed', message: describeLoad(error) }
+      setLoad((shown) => (keeps && shown.state === 'loaded' ? shown : failed))
     }
   }, [])

-  useEffect(() => {
-    void refresh()
-  }, [refresh])
+  useFocusEffect(
+    useCallback(() => {
+      void refresh()
+      const foreground = AppState.addEventListener('change', (state) => {
+        if (state === 'active') void refresh()
+      })
+      const unsubscribe = subscribePushReceived(() => void refresh())
+      return () => {
+        foreground.remove()
+        unsubscribe()
+      }
+    }, [refresh]),
+  )
```

Also set `asked.current = true` before the `refresh()` in the pull handler and before the `refresh()` that follows a decision or a role change.

**Remediation brief**

- **Design intent:** a list the app reloads by itself must not lose what it shows. The newest read wins, so a slow background read cannot bring back a request the admin has just approved. A failure shows only when the person asked for the read, or when the server refuses them.
- **Full surface:** `apps/app/app/birthdate-requests.tsx:37-47` and its two callers of `refresh()`, the pull and `decide`. `apps/app/app/roles.tsx:43-53` and its two, the pull and `choose`. `apps/app/app/reports.tsx:63-79`.
- **Must preserve:** a pull that fails still says so, and so does a failed reload after a choice. The done or failed line from the last choice, and the busy row, survive a background reload.
- **If the fix itself fails:** a background read that fails leaves the loaded list, and the next reload or a pull brings it up to date.
- **Do not touch:** the read rules in `reports.tsx:39-60`, which are the precedent.
- **Proof:** the same copied file, `-t "Birthdate requests"`: fails now and passes after. Add the same case for Roles. `fakes.ts` mocks `subscribePushReceived` as a no-op, so the banner case needs that fake to call its listeners.

### 5. The new tests miss six rules the feature depends on — MEDIUM

- **Location:** `apps/app/test/router/tapped-push.test.tsx`
- **Attribution:** introduced.
- **Real-world trigger:** a later edit breaks one of these rules and the suite stays green. The code is right today in each case.

**Evidence and failure mode:** each edit below was made to the code, and no test noticed.

| Rule                                                                    | Edit that survives                                               | Test to add or change                                                                                                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A tap in flight at a sign-out does not move the next person             | Drop `if (stopped) return` (`open-tapped-push.ts:24`)            | The third test in `repro/tap-outcomes.test.tsx`, as it is. It passes at HEAD, and an equivalent probe failed with the line gone                            |
| A tap that starts a closed app is kept while the stored session is read | Drop `session.loaded` from `signedOut` (`_layout.tsx:85`)        | The "starts the app" test signs in through `saveSession`, so the session is already loaded. Use `storeSession` in a file of its own, as `fakes.ts` advises |
| Urgent setup stays first                                                | `ready: sawNotice && !updateRequired`                            | Start without `markUrgentSetupSeen`, expect `/urgent-setup`, press Done, expect the channel                                                                |
| One tap opens one screen                                                | `navigate` changed to `push`                                     | With the channel already open, tap its push, go back once, expect `/`                                                                                      |
| A lost channel leads to the list, with nothing under it                 | `dismissTo('/')` changed to `navigate('/')`                      | Start at the list, open Settings, tap, expect `/` and `router.canGoBack()` to be false                                                                     |
| The phone's last tap is read, and forgetting clears it                  | `useTappedPush` always null, or `forgetTappedPush` doing nothing | A small test on the real `src/push.ts`, faking only the native module, as `push-registration.test.tsx` does                                                |

**Remediation brief**

- **Design intent:** the router tests run the real app on a fake of `src/push.ts`, so they prove what a tap leads to and never that a tap arrives.
- **Full surface:** the files above. Two more belong in the same commit. No test has the server refuse or fail, only answer late, so add a `test.each` over `/me` and `/channels` answering 500 (HEAD stays put and drops the tap). And "a tap while signed out is dropped, so the next sign-in opens the channel list" (`tapped-push.test.tsx:108`) never signs in: sign in and expect `/`, or shorten its name.
- **Must preserve:** `.claude/rules/testing.md` rule 4: related flows share a suite, and only the cold start needs its own file.
- **Do not touch:** the update screen test. It leans on the test before it, says so, and fails loudly when run alone.
- **Proof:** make each edit in a scratch copy, see the new test fail, and put it back.

### 6. Comment hygiene — LOW (aggregated)

- `AGENTS.md:12` — "The registry holds only `ops` flags so far: the first epic that needs a release flag adds the `release` kind." → "The registry holds `ops` and `release` flags."
- `README.md:120` — "A tap waits behind the update screen and the oversight notice" → "A tap waits behind the update screen, the oversight notice and the urgent setup screen"
- `apps/app/src/push.ts:141` — "on the first render or soon after it" → "soon after the first render" (the library's hook starts at `undefined` and reads the phone's answer in a layout effect)

## Needs Further Investigation

### A. On Android, an old tap may open again when the app returns from Recents

`expo-notifications` rebuilds a tap from the launch intent when Firebase itself drew the notification, and `clearLastNotificationResponse` does not clear that intent. Which path Phon's pushes take was not established. **To settle it:** on an Android device or Emulator, close Phon, tap a push, go to the channel list, press Home, end the process with `adb shell am kill <package>`, and reopen from Recents. If the channel opens again, remember the last handled notification's identifier.

### B. An open sheet may stay over the screen a tap opens

The who-reacted sheet and the GIF picker are React Native modals on the channel screen, and nothing closes them when another screen is pushed. **To settle it:** open each one, tap a banner for another channel, and look. If it stays, close both when the channel screen loses focus.

### C. Where a jump to a far message lands

The library scrolls by estimated heights for rows it has not drawn. **To settle it:** tap a push for a message far up a long channel with images, on an iPhone and an Android phone.

## Reviewed and Dismissed

- A draft follows the person into the channel a tap opens: no. A tap for another channel opens a second screen with an empty composer, and Back returns to the first. Run with two channels.
- Two taps in a row open two screens: no. The first is stopped when the second arrives.
- A tap for an old message finds nothing because history is paged: no. The server returns the whole history.
- A tap reveals a channel the person lost: no. It leads to the list and names nothing.
- A second tap for the same message does not scroll back: true of the code, but the server sends one push per message to each phone, and a tap removes it.
- Channel screens pile up when taps alternate between channels: this is the stack's normal behaviour, and Back walks through them.
- The missing birthdate screen the issue names: the app has none that comes first. `/birthdate` opens only from Settings, so nothing needs holding back.
- `navigate` before the router is mounted: Expo Router queues it.
- The registry, both `vars` blocks, the generated types and `FlagName` agree, and the flag is off in each.

## Minor / nits

- `withinLimit`'s `signal` is not passed on, so a late `/channels` request runs to its end. Its answer is ignored.
- A tap for a lost channel closes every screen above the list, and with them an unsent draft.
- With Alerts open over a channel, a tap for that channel opens a second copy of it, and a draft stays in the first.
- `flags.test.ts:39` now checks the missing and non-boolean cases for `ops_gif_search` only. A loop over both flags would cover the new one.

## Test quality

One new Node file and two new router files, plus one test added to `update-required-call.test.tsx`. At `e243281`, with stubs where the base lacks the code, the new tests are red except these:

- "stays at the newest message", both rows. Keep "is gone", which fails when the loaded check goes. "was not named" caught nothing tried, so drop it.
- "opens nothing over the update screen". Keep it: it fails when the update check goes.
- "nothing for data that is missing", green with a stub that answers null. Keep it: it fails when the type check goes.

The `flags`, `roles` and `connect` edits that are green at the base are refactors. No removal tests and no copy tests were added. Finding 5 lists the gaps.

## Before opening the PR

- **CI readiness:** red until finding 1 is fixed. Types, lint and the privacy check pass.
- **Commit hygiene:** the branch is one clean commit. Delete the copied repro files from `apps/app/test/router/`, or merge them into the suite.
- **Likely reviewer asks:** the device walk the issue requires: an iOS Simulator and an Android Emulator, each from closed, background and open. Nothing on the branch records one. Settle A, B and C on that walk.

## Verdict

**Not ready to open a PR.** Fix findings 1 to 5 first. Finding 1 alone keeps CI red. Finding 6 can go in the same pass. Findings A to C and the device walk must be settled before the flag is turned on.

## Remediation

| Finding    | Commit    | What changed                                                                                                                                                                                                                                  |
| ---------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | `7367c0a` | A tap waits until the router has left the notice. On Node 26 the test fails without it every time; on Node 24, which CI runs, it passes either way.                                                                                           |
| 2          | `b706017` | Not the recommended fix. The channel's list now opens at the message (`initialScrollIndex`), so the newer rows are never on screen on the way there and are never marked. The Android walk also needed this: see below.                       |
| 3          | `7367c0a` | `forgetMe()` before `getMe()` at each understood tap.                                                                                                                                                                                         |
| 4          | `ee69aa4` | The reload rules of Reports moved to one hook, `useAdminList`, that Reports, Roles and Birthdate requests share, with a reload on a push added.                                                                                               |
| 5          | `7367c0a` | A test for each of the six rules, and for a server that fails. Each rule was broken in turn, and a test failed each time.                                                                                                                     |
| 6          | `8c6d881` | The three wordings.                                                                                                                                                                                                                           |
| Question A | `8c6d881` | Real on the Android emulator: the channel opened again from the recent apps. The phone now keeps the last opened notification's ID.                                                                                                           |
| Question B | `d8926d8` | Real on the iPhone Simulator, not on Android: the who-reacted sheet stayed over Reports. The channel closes its sheets. The chat library's own message menu still stays until a touch outside it, and the library has no call that closes it. |
| Question C | none      | A jump to message 10 of 60 text messages landed on it on both. Not tried: a long channel with images.                                                                                                                                         |

**The device walk** used a fake server and invented people, on an iPhone 18 Pro Simulator (iOS 27.2) and an Android 17 emulator. Android taps were started with the data a push carries, not from a notification.

- **Found on Android:** with the app closed, the channel could open at its newest message. The scroll went out just before the list finished its own opening scroll, and the list then went back to its end. Of 5 starts with the rows on screen logged, 2 ended there. With the list opened at the message, 6 of 6 starts landed on it, with no move.
- **After the fixes, on both:** a message with the app closed, from the background and in front, and a report. Not every push was tried in every state.
- **Not walked:** a real phone, a push sent through Expo, and the birthdate request and new admin pushes.
