# Pre-PR review: phon#182 open what a tapped notification is about (adversarial)

**Branch:** `phon-182-push-taps` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `2df1bc7` (phon#182 pre-PR review 2 remediation) + 0 files with uncommitted changes, 33 files total, +1588 / −147. The tree was clean at the start.
**Reviewed against:** issue phon#182, `AGENTS.md`, `.claude/rules/testing.md` and `.claude/rules/public-repository.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

`pre-pr-review-3.md` was written by another session while this pass ran. It re-checks the fix for review 2. Nothing here comes from it, except the two full-suite rows below, which say so.

## What was verified and how

The attacks ran as router tests on the real root layout and screens, over the repo's own fakes for the phone and the server. No phone, simulator or emulator was used. The three preserved files are in `docs/reviews/phon-182/repro/`.

| Check                                                                      | Method                                                                                                 | Result                                                                                                                 |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Attack: Android hands back the first tap after a second was opened         | `repro/rehanded-tap.test.tsx`, plus a reading of Android's source for which tap it hands back          | **Broke** (finding 1)                                                                                                  |
| Attack: the message menu is open when a tap leads elsewhere                | `repro/menu-over-screen.test.tsx`, two destinations                                                    | **Broke** (finding 2)                                                                                                  |
| Attack: flag off, and the server fails after a tap                         | `repro/flag-off.test.tsx`, with a no-tap control that passes                                           | **Broke** (finding 3)                                                                                                  |
| Attack: a draft in one channel, then a tap for another                     | Router test                                                                                            | Held                                                                                                                   |
| Attack: a tap for the channel under its own Alerts screen                  | Router test                                                                                            | Held                                                                                                                   |
| Attack: newer messages marked read, on a fresh and an already open channel | Router test on the library's own list, 50 messages, tap on the 33rd                                    | Held                                                                                                                   |
| Attack: push data of 16 odd shapes                                         | Node script on the real `pushSubject`                                                                  | Held                                                                                                                   |
| Attack: two quick taps, the first still waiting on the server              | Router test                                                                                            | Held                                                                                                                   |
| Attack: a push during the read that follows an approval                    | Router test                                                                                            | Held                                                                                                                   |
| Attack: the photo viewer is open when a tap leads elsewhere                | Source of chat library 7.2.0. A router probe did not open the viewer                                   | Cleared                                                                                                                |
| Attack: oversight channel, missing birthdate, long history, refusal codes  | Code read                                                                                              | Cleared                                                                                                                |
| Attack: the attachment menu is open when a tap leads elsewhere             | Two router probes, neither opened the menu                                                             | Not run                                                                                                                |
| Attack: a second tap in the same render that finishes the first            | None                                                                                                   | Not run                                                                                                                |
| Recommended fixes for findings 1 and 3                                     | Applied to copies outside the repository, and both repros plus `tapped-push.test.tsx` run against them | Both repros pass. 1 of the 17 tests in `tapped-push.test.tsx` fails until the fake in finding 1's Full surface changes |
| Setup: `tapped-push.test.ts` and `read-marker.test.ts` at HEAD             | `node --test`                                                                                          | 19 pass                                                                                                                |
| Setup: privacy check                                                       | `pnpm check:private` on the tree                                                                       | Pass                                                                                                                   |
| Setup: all router and app Node tests at HEAD                               | Not run by this pass. `pre-pr-review-3.md` reports them at the same commit                             | 215 and 336 pass, as reported there                                                                                    |

**Overall:** Three breaks. One is MEDIUM: on Android, a tap that was already opened can open again, which the README says does not happen. The other two are LOW. The parts that decide where a tap may lead held under every attack that ran.

## Confirmed Issues

### 1. Only the last opened tap is remembered, so Android's first one opens again — MEDIUM

- **Location:** `apps/app/src/opened-push.ts:10-18`
- **Attribution:** introduced. `git log -S OPENED_PUSH_STORAGE_KEY origin/main..HEAD -- apps/app/src` names `8c6d881` (phon#182 pre-PR review 1 question A: a tap that was opened stays closed when Android hands it over again).
- **Real-world trigger:** on Android, someone starts Phon from a notification. Later, with Phon in the background, they tap a second one. Android then ends the app to free memory, and they reopen it from the recent apps. Phon opens the first notification's channel, not the channel list.
- **What is proved, and what is read:** the run proves that the app opens the first tap again when the phone hands it back. That Android hands back the first and not the second comes from its source, not from a device. `ActivityRecord.java` in AOSP `main`, read 2026-12-28, holds `final Intent intent;    // the original intent that generated us`, and `deliverNewIntentLocked` passes a later intent on without storing it there. `MainActivity` is `singleTask` in Expo's template, so a second tap arrives that way. `ExpoNotificationLifecycleListener.onCreate` reads `activity.intent`. The branch says the same in `opened-push.ts:3-7`. To see it on an emulator: tap one, press Home, tap another, press Home, run `adb shell am kill chat.phon.app`, and reopen from the recent apps.

**Evidence**

```ts
export async function wasPushOpened(id: string): Promise<boolean> {
  return (await SecureStore.getItemAsync(OPENED_PUSH_STORAGE_KEY).catch(() => null)) === id
}
export async function markPushOpened(id: string): Promise<void> {
  await SecureStore.setItemAsync(OPENED_PUSH_STORAGE_KEY, id).catch(() => {})
}
```

**Failure mode:** tap `push-a` opens channel 1 and stores `push-a`. Tap `push-b` opens channel 2 and stores `push-b` over it. The phone hands over `push-a`, which is not `push-b`, so channel 1 opens. Expected `/`, received `/channels/channel-1`.

**Recommended fix** (tried on a copy: the repro passes)

```diff
+const KEPT = 50
+let writes: Promise<void> = Promise.resolve()
+
+async function openedPushes(): Promise<string[]> {
+  try {
+    const kept: unknown = JSON.parse((await SecureStore.getItemAsync(OPENED_PUSH_STORAGE_KEY)) ?? '[]')
+    return Array.isArray(kept) ? kept.filter((id) => typeof id === 'string') : []
+  } catch {
+    return []
+  }
+}
+
 export async function wasPushOpened(id: string): Promise<boolean> {
-  return (await SecureStore.getItemAsync(OPENED_PUSH_STORAGE_KEY).catch(() => null)) === id
+  return (await openedPushes()).includes(id)
 }

-export async function markPushOpened(id: string): Promise<void> {
-  await SecureStore.setItemAsync(OPENED_PUSH_STORAGE_KEY, id).catch(() => {})
+export function markPushOpened(id: string): Promise<void> {
+  writes = writes
+    .then(async () => {
+      const others = (await openedPushes()).filter((opened) => opened !== id)
+      const kept = [id, ...others].slice(0, KEPT)
+      await SecureStore.setItemAsync(OPENED_PUSH_STORAGE_KEY, JSON.stringify(kept))
+    })
+    .catch(() => {})
+  return writes
 }
```

**Remediation brief**

- **Design intent:** one tap opens one screen, once, across launches. The phone's storage is the only memory that outlives the app being ended. The tap Android hands back is the one that started the current activity, however many came after it, so the memory has to hold more than the newest. The writes run one after another because each now reads before it writes, and two at once would lose an ID.
- **Full surface:** `apps/app/src/opened-push.ts:3-18`, with the doc comment on the key, which says "the last tapped notification". Its only caller is `apps/app/src/open-tapped-push.ts:24` and `:30`, unchanged. `storeOpenedPush` in `apps/app/test/router/fakes.ts:61-63` stores a bare ID and has to store `JSON.stringify([id])`. Add the repro as a case beside "a tap that was opened is not opened again when the phone hands it over again" in `apps/app/test/router/tapped-push.test.tsx`. README line 120 already promises this behaviour and stays.
- **Must preserve:** a read that fails says no, and a write that fails is dropped, so neither stops a tap from opening. Every tap the app is done with is recorded, dropped ones too. The tap is forgotten before the write finishes. `tapped-push.test.tsx` pins the first launch case.
- **If the fix fails:** a stored value that is not a JSON list reads as empty, which includes the bare ID a development build stored before. That costs one more opening. More than 50 taps in one life of the activity push the first one out, which costs the same.
- **Do not touch:** `useTappedPush` and `forgetTappedPush` in `apps/app/src/push.ts`.
- **Proof:** from the repo root, `pnpm --filter @phon/app exec jest --silent --config ../../docs/reviews/phon-182/repro/jest.config.cjs rehanded-tap`. It fails now and has to pass after.

### 2. The message menu stays over the screen a tap opens — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:497-501`
- **Attribution:** introduced. Before this branch no notification moved the person off the channel. `d8926d8` (phon#182 pre-PR review 1 question B: close the channel's sheets when a tap leads elsewhere) closes the GIF and who-reacted sheets and not this menu.
- **Real-world trigger:** someone long-presses a message, leaves the menu open, and taps a notification, from its banner or after coming back to the phone.
- **Severity:** LOW, since the right screen does open and one tap outside the menu should uncover it (the menu's own `onDismiss`, read and not run). Upgrade to MEDIUM if the device walk shows that the menu cannot be closed there.

**Evidence**

```ts
const closeSheets = useCallback(() => {
  setChoosingGif(false)
  setReactorsOf(null)
}, [])
```

**Failure mode:** with the menu open in channel 1, a tap on a report push opens Reports, and the menu's Report, Remove, Pin and reaction buttons are still mounted 2 seconds later. The same happens for a tap on another message of the same channel. The menu is a React Native `Modal` (`lib/components/ContextMenu/index.js:490`), a window of its own, so it draws over the new screen. The run shows that it stays open. That a phone draws it on top was not seen on a device.

**Recommended fix** (not tried): give the chat library a way to close its open menu, and call it from `closeSheets`. The menu's open state is local to each bubble (`isPickerVisible`, `lib/Bubble/BubbleMenu.js:60`), so the screen cannot reach it today. The repo already patches that file in `patches/@kesha-antonov__react-native-chat@7.2.0.patch`. Add a `closeMenus()` to the library's `ChatHandle` there, have each open bubble menu close on it through its existing `close`, and call `chat.current?.closeMenus()` in `closeSheets`.

**Remediation brief**

- **Design intent:** a tap that leads somewhere shows that place. The screen closes every window it has open when it loses focus, and when a tap names another message in it.
- **Full surface:** `closeSheets` at `[channelId].tsx:497`, called at `:501` and `:514`. `chat` is declared above it. The library patch, for `BubbleMenu.js`, `Chat/Chat.js:168` (where `scrollToMessage` is put on the handle) and `Chat/types.d.ts:28`. The attachment menu is also a `Modal` with its own state (`lib/attachments/AttachmentMenu/index.js:496`), so it probably has the same fault. That was not proved: see Reviewed and Dismissed.
- **Must preserve:** the draft, the pending sends and the list's place. Do not remount `Chat` with a new `key` to close the menu. The sheet cases in `tapped-push.test.tsx`, and `bubble-gestures.test.tsx` and `reaction-bar-placement.test.tsx`, which pin the menu.
- **Do not touch:** the photo viewer, which is not a window of its own.
- **Proof:** `pnpm --filter @phon/app exec jest --silent --config ../../docs/reviews/phon-182/repro/jest.config.cjs menu-over-screen`. Both cases fail now.

### 3. With the flag off, a tap throws away what the app knows of the person — LOW

- **Location:** `apps/app/src/open-tapped-push.ts:50-52`
- **Attribution:** introduced. `git log -S 'forgetMe()' origin/main..HEAD -- apps/app/src/open-tapped-push.ts` names `7367c0a` (phon#182 pre-PR review 1 findings 1, 3 and 5).
- **Real-world trigger:** someone who may create channels taps a notification on a bad connection, and the server does not answer. The New channel button goes from the channel list until a later load answers. It happens with the flag off too, so it reaches everyone when this branch ships, and not only once taps are released.
- **Severity:** LOW. The button comes back with the next load that succeeds, and nothing is lost.

**Evidence**

```ts
forgetMe()
const me = await getMe()
if (me.flags?.release_push_taps !== true) return null
```

**Failure mode:** the flag is off, the list has loaded, and the server then answers 500. Without a tap, the app coming to the front keeps the button, since the member is still held. After a tap, the held member is gone, the list's own `getMe()` fails, and `setMe(null)` takes the button away.

**Recommended fix** (tried on a copy: the repro passes, and so does "someone made a moderator while the app runs opens the reports"). In `apps/app/src/api/client.ts`:

```diff
 export function getMe(): Promise<Member> {
   if (me === null) {
-    const loading = withinLimit(MEMBER_LIMIT_MS, async (signal, restart) =>
-      jsonInParts<Member>(await call('/me', { method: 'GET', signal }), signal, restart),
-    )
+    const loading = loadMe()
     me = loading
     loading.catch(() => {
       if (me === loading) me = null
     })
   }
   return me
 }
+
+export async function readMeAgain(): Promise<Member> {
+  const kept = me
+  const token = bearerToken()
+  const loading = loadMe()
+  const member = await loading
+  if (me === kept && bearerToken() === token) me = loading
+  return member
+}
+
+function loadMe(): Promise<Member> {
+  return withinLimit(MEMBER_LIMIT_MS, async (signal, restart) =>
+    jsonInParts<Member>(await call('/me', { method: 'GET', signal }), signal, restart),
+  )
+}
```

In `apps/app/src/open-tapped-push.ts`:

```diff
-  forgetMe()
-  const me = await getMe()
+  const me = await readMeAgain()
```

**Remediation brief**

- **Design intent:** a tap is decided on a fresh answer, since the one held since the start may be older than the role or the flag. The held answer serves every other screen, and goes only when there is a newer one or the person changes.
- **Full surface:** `getMe` in `apps/app/src/api/client.ts:161-172`, and `apps/app/src/open-tapped-push.ts:3` (the import) and `:49-51`. The other callers of `forgetMe`, in `app/index.tsx:198`, `app/birthdate.tsx:60` and `:67` and `client.ts:212`, stay as they are.
- **Must preserve:** a failed fresh read still drops the tap. A sign-out during the read never leaves the last person's answer for the next one, which the token check holds. A `forgetMe()` during the read wins when a member was held, which `me === kept` holds. The doc comments on `getMe` and `forgetMe`. Suites: `tapped-push.test.tsx`, `slow-network.test.tsx`, `auth-routing.test.tsx`.
- **If the fix fails:** the read rejects, the caller drops the tap, and the held member stays.
- **Do not touch:** `forgetMe()` in `app/index.tsx:198`. A pull asks for a new answer on purpose.
- **Proof:** `pnpm --filter @phon/app exec jest --silent --config ../../docs/reviews/phon-182/repro/jest.config.cjs flag-off`. The "a tap" case fails now, and "no tap" passes.

## Reviewed and Dismissed

- held: a draft typed in one channel does not show in the channel a tap opens, and Back returns to the first channel. The router gives the other channel a screen of its own.
- held: a tap for a channel that is under its own Alerts screen opens one screen on top. Back then passes Alerts and the earlier copy of the channel, as it does for any screen opened from there.
- held: a tap on message 33 of 50 never marked the newest read, on a fresh channel or one already open that caught up after a drop. The newest marked was 6 messages on in the first case and 1 in the second, which is within one made-up screen of the target. Row heights in this test are invented, so it shows direction and not what a phone draws.
- held: 16 odd shapes of push data (missing, null, a list, numbers, a JSON string, an unknown type). Each reads as not understood, except two empty strings, which read as a message in a channel no one has and so lead to the channel list.
- held: two quick taps, the first still waiting. Only the second opens, and Back leads to the channel list.
- held: a push that arrives during the read after an approval. The newest list shows, and the older answer that comes later changes nothing.
- cleared: `lib/components/mediaViewer/` in chat library 7.2.0 has no `Modal`, and `lib/Chat/Chat.js:464` draws the photo viewer inside the chat, so the next screen covers it.
- cleared: `apps/app/src/channel-route.ts:20`, a tap on a channel the person reads by oversight passes the server's own oversight and posting answers, as the channel list does.
- cleared: `apps/app/app/_layout.tsx:124-158`, no screen for a missing birthdate comes before the channels in this app, so a tap has none to wait behind. Birthdate is opened from Settings.
- cleared: `apps/server/src/channel.ts:243`, the history is read whole, so a tapped message is never missing for being too old.
- cleared: `apps/app/src/api/client.ts:77`, every 403 becomes `not-allowed`, which is the one refusal `useAdminList` looks for, so an admin who loses the role does not keep the old list.
- not run: the attachment menu left open while a tap leads elsewhere. The first probe found no button by the library's default name, "Attach". The second pressed "Add a photo" and no named button appeared, so the menu was not seen open. The attack budget of 12 was then spent. Check it on the device walk.
- not run: a second tap that arrives in the same render that finishes the first, whose clearing could drop the second. Nothing here can time a phone's event that closely.

## Verdict

**Not ready to merge.** One MEDIUM break, finding 1, blocks the merge. Findings 2 and 3 are LOW and can be follow-ups.

## Remediation

The three repro files moved out of the repository. The cases for findings 1 and 3 are now in `apps/app/test/router/tapped-push.test.tsx`, and each failed before its fix.

| Finding | Commit    | What changed                                                                                                                                                                         |
| ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | `7f471a8` | The phone keeps the last 50 opened taps, newest first, and writes them one after another.                                                                                            |
| 2       | none      | Open, LOW. On the iPhone Simulator the menu closed at a touch outside it. The library has no call that closes it, and a new patch to the library waits for a decision on that patch. |
| 3       | `f7f1a83` | A tap asks for a fresh member, which replaces the held one only once it is here.                                                                                                     |
