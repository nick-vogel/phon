# Pre-PR review: phon#158 keep an unsent message when a member comes back to the channel (adversarial)

**Branch:** `phon-158-keep-unsent-message` vs `origin/main` (merge-base `0f64db7b06e2d682e33fd657664879475bbe8a8d`, `Merge pull request #164 from nick-vogel/phon-157-push-batches`)
**Reviewed at:** HEAD `8e8249736aa80259e026eabd62ac28b64f63b236` (`phon#158 pre-PR review 1`), clean working tree, 5 files total (+352 / -14; code and test surface excluding prior review doc: 4 files, +175 / -14: `apps/app/app/channels/[channelId].tsx`, `apps/app/test/router/channel-composer.test.tsx`, `apps/app/test/router/channel-reactions.test.tsx`, `apps/app/test/router/channel-socket.ts`)
**Reviewed against:** GitHub issue `nick-vogel/phon#158` ("Keep an unsent message when a member leaves the channel screen and comes back"), `AGENTS.md`, `.claude/rules/public-repository.md`, and `.claude/rules/testing.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                | Method                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Result                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Full app router Jest suite on HEAD                                                                   | `pnpm --filter @phon/app exec jest`                                                                                                                                                                                                                                                                                                                                                                                                                      | Passed: 20 suites, 159 tests pass (including `channel-composer.test.tsx` and `channel-reactions.test.tsx`)                                                                                                                                                         |
| App Node unit tests on HEAD                                                                          | `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=2 'apps/app/test/*.test.ts'`                                                                                                                                                                                                                                                                                                                                              | Passed: 80 suites, 360 tests pass                                                                                                                                                                                                                                  |
| Workspace typecheck, lint, and private-terms checks                                                  | `pnpm typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`                                                                                                                                                                                                                                                                                                                                                      | Passed: all 3 workspace packages typecheck cleanly; Biome checked 426 files with 0 errors (1 pre-existing warning in `docs/reviews/phon-68/repro/`); 0 private-term violations                                                                                     |
| Attack 1: Direct switch to another channel while on a channel screen                                 | Executed Jest router probe navigating directly from `/channels/channel-1` (with draft, mention, and both choices set, without opening Alerts first) to `/channels/channel-2` via `openLink`, `router.navigate`, and `router.replace`                                                                                                                                                                                                                     | **Held**: Expo Router mounts a separate `ChannelScreen` instance for `channel-2` in all 3 navigation modes; draft is `''` and both switches are unchecked                                                                                                          |
| Attack 2: Send options retained after permission or route param drops (`canMarkUrgent` / `leads`)    | Executed Jest repro `docs/reviews/phon-158/repro/hidden-send-options.test.tsx`: (a) admin toggles Urgent ON, opens `phon://roles`, demotes self to member (`setRole` calls `forgetMe`), returns to channel (`GET /me` returns `canMarkUrgent: false`), Urgent switch disappears, taps Send; (b) leader toggles Team announcement ON, opens `phon://channels/channel-1?name=Welcome` without `leads=true`, Team announcement switch disappears, taps Send | **Broke** (LOW, Confirmed Issue 1): both hidden options are still sent (`urgent: true` on refocus, introduced by `c62f6fc`; `teamAnnouncement: true` on same-channel param drop, pre-existing)                                                                     |
| Attack 3: Eviction via HTTP 404 `not-found` with a pending `Not sent` message                        | Executed Jest repro `docs/reviews/phon-158/repro/not-found-keeps-pending.test.tsx`: member sends a message, socket drops (`Not sent`), opens Alerts, returns to 404 `not-found` (`This channel is not available`), then opens Alerts again and returns while `GET /channels/channel-1/messages` is held                                                                                                                                                  | **Broke** (LOW, Confirmed Issue 2): composer draft is cleared (`''`), but `failed('not-found')` leaves `pending` uncleared so `Not sent` reappears until the second 404 answers (pre-existing, untouched)                                                          |
| Attack 4: Session expiry (`401 not-signed-in`) with unsent draft, then sign-in as another user       | Executed Jest router probe triggering 401 on return from Alerts (redirecting to `/sign-in`), then saving a new session for a different member and opening `channel-1`                                                                                                                                                                                                                                                                                    | **Held**: `Stack.Protected` unmounts `ChannelScreen` on sign-out, so the next user starts with an empty composer (`''`)                                                                                                                                            |
| Attack 5: Unicode, emoji, duplicate mentions, and offline send refusal across Alerts round-trip      | Executed Jest router probe typing `Hola @José Núñez and @Bea Stone 👋 @Bea Stone` with picked mentions and both toggles ON, opening Alerts, returning with socket held, tapping Send (refused offline), then accepting socket and sending                                                                                                                                                                                                                | **Held**: offline refusal keeps text, mentions, and both toggles; reconnect send transmits `mentions: ['person-6', 'person-3']`, `teamAnnouncement: true`, `urgent: true`, then clears composer and both toggles                                                   |
| Attack 6: Unpicked `@` mention suggestions across Alerts round-trip when `/people` fails             | Executed Jest router probe typing `Hi @Bea` (suggestions open), opening Alerts, returning with `GET /channels/channel-1/people` answering 500                                                                                                                                                                                                                                                                                                            | **Held**: draft stays `'Hi @Bea'` and mention suggestions clear cleanly with no crash                                                                                                                                                                              |
| Attack 7: Same-channel deep link while Alerts is open (`channel-1 -> Alerts -> openLink(channel-1)`) | Executed Jest router probe opening `phon://channels/channel-1?name=Welcome&leads=true` while `channel-alerts` is on top of `channel-1`                                                                                                                                                                                                                                                                                                                   | **Held**: Expo Router pushes a fresh empty `channel-1` screen on top of `channel-alerts` without clobbering the underlying screen's state                                                                                                                          |
| Attack 8: Who-reacted sheet render-time reset across Alerts round-trip and socket `4403` eviction    | Executed Jest router probe opening the who-reacted sheet, navigating to Alerts and back (messages clear on focus then reload from history), then reopening and calling `socket.evict()`, with `console.error` spied                                                                                                                                                                                                                                      | **Held**: sheet closes on focus and stays closed after history reloads; closes on `4403` eviction; 0 `console.error` calls                                                                                                                                         |
| Attack 9: Who-reacted sheet render-time reset under `<React.StrictMode>` double-render               | Executed Jest router probe wrapping the router in `<React.StrictMode>`, opening the sheet, delivering empty reactions (`reactions: []`), delivering a new reaction, and marking the message `deleted`                                                                                                                                                                                                                                                    | **Held**: sheet closes and stays closed on subsequent reactions and `deleted` updates with no render-phase `setState` warnings or loops (only an unrelated `RNSScreen` `findNodeHandle` StrictMode warning)                                                        |
| Attack 10: Render-time `setReactorsOf(null)` termination and hook ordering                           | Code inspection of `apps/app/app/channels/[channelId].tsx:817-845`                                                                                                                                                                                                                                                                                                                                                                                       | **Cleared**: guard `reactorsOf !== null && reactors === null` flips `reactorsOf` to `null` once so the retry render cannot re-enter it, and all subsequent hooks (`closeReactors`, `renderReactions`, `reactions`, `messageActions`) still execute unconditionally |
| Attack 11: Issue #158 promises, repo rules, commit hygiene, and em-dash check                        | Checked all 4 acceptance criteria and 3 invariants of `nick-vogel/phon#158`, `git log` author/committer noreply addresses on `c62f6fc` and `8e82497`, `pnpm check:private`, `.claude/rules/testing.md`, and em-dash grep on `apps/` diff                                                                                                                                                                                                                 | **Held**: all acceptance criteria and invariants met; GitHub noreply addresses on both commits; 0 em-dashes in `apps/` diff; 0 private terms                                                                                                                       |

**Overall:** Every core promise of `phon#158` held across navigation, unicode/mention/offline round-trips, `401` sign-out, socket `4403` eviction, and StrictMode render-time `reactorsOf` resets. Two low-severity edge breaks were proved by execution: (1) `asUrgent` (introduced on refocus) and `asTeamAnnouncement` (pre-existing on same-channel param drop) stay `true` and are still sent after their switch disappears from `SendOptions`, and (2) `failed('not-found')` leaves `pending` uncleared after HTTP 404 eviction (pre-existing, untouched). Neither is a merge blocker; both are LOW follow-ups.

## Confirmed Issues

### 1. Hidden `Urgent` and `Team announcement` options stay enabled and are still sent after the screen stops offering them — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:617-625`, `apps/app/app/channels/[channelId].tsx:663-667`, `apps/app/app/channels/[channelId].tsx:759`, `apps/app/app/channels/[channelId].tsx:784`
- **Attribution:** `asUrgent` surviving refocus when `me.canMarkUrgent` flips to `false` is **introduced** by `c62f6fc` (`phon#158 keep an unsent message when a member comes back to the channel`), verified via `git show 0f64db7b06e2d682e33fd657664879475bbe8a8d:apps/app/app/channels/[channelId].tsx` lines 235-238 where `$BASE` previously ran `setAsTeamAnnouncement(false); setAsUrgent(false)` on every focus. `asTeamAnnouncement` surviving a same-channel link that drops `leads=true` while focused is **pre-existing, untouched** (`useFocusEffect` did not re-run when `channelId` and `overseeing` were unchanged).
- **Real-world trigger:** Requires opening a custom-scheme URL over a mounted channel screen (`phon://roles` to demote oneself, `phon://birthdate`, or `phon://channels/<same-id>` without `leads=true`), because no in-app control on `ChannelScreen` or `ChannelAlertsScreen` navigates to a screen that calls `forgetMe()` or alters `leads` without unmounting `ChannelScreen` first. Even when triggered, the server still validates both flags and refuses unauthorized sends with an error notice. Capped at LOW (no normal in-app user path; upgrade to MEDIUM only if a future in-app screen reachable from a channel calls `forgetMe()` or updates channel route params in place without unmounting).

**Evidence** — `apps/app/app/channels/[channelId].tsx:617-625`, `663-667`:

```tsx
      for (const message of outgoing) {
        const send: PendingSend = {
          clientId: Crypto.randomUUID(),
          body: message.text,
          mentions: mentionedIds(message.text, picked),
          teamAnnouncement: asTeamAnnouncement,
          urgent: asUrgent,
          sentAt: Date.now(),
          state: 'sending',
          attempt: 1,
        }
```
```tsx
const canMarkUrgent = me?.canMarkUrgent === true
const area = useMemo(
  () => composerArea({ overseeing, readOnly, leadsTeam, canMarkUrgent }),
  [overseeing, readOnly, leadsTeam, canMarkUrgent],
)
const composing = area.kind === 'compose'
```

**Failure mode** — Admin opens `channel-1` with `leads=true` and `canMarkUrgent=true`, toggles `Urgent` ON, opens `phon://roles`, demotes self to `member` (`setRole` calls `forgetMe()`), and navigates back; `GET /me` returns `canMarkUrgent: false`, so `SendOptions` hides the `Urgent` switch, yet tapping Send transmits `{ type: 'send', body: 'Hello team', urgent: true, clientId: ... }`. Likewise, opening `phon://channels/channel-1?name=Welcome` (without `leads=true`) hides the `Team announcement` switch, yet tapping Send transmits `{ type: 'send', body: 'Hello team', teamAnnouncement: true, clientId: ... }`. `onPick` and `onPickGif` read the same unguarded `asTeamAnnouncement` and `asUrgent` state. Proved by `docs/reviews/phon-158/repro/hidden-send-options.test.tsx`.

**Recommended fix** — Reset each option during render when `area` no longer offers it, mirroring the guarded render-time reset used for `reactorsOf` at `apps/app/app/channels/[channelId].tsx:826`:

```diff
   const composing = area.kind === 'compose'
+  if (asTeamAnnouncement && (!composing || !area.offerTeamAnnouncement)) {
+    setAsTeamAnnouncement(false)
+  }
+  if (asUrgent && (!composing || !area.offerUrgent)) {
+    setAsUrgent(false)
+  }
```

**Remediation brief**

- **Design intent:** `composerArea` (`apps/app/src/composer-area.ts`) is the single source of truth for whether the composer offers `Team announcement` and `Urgent`. Whenever an option is not offered, `SendOptions` hides its switch, so the corresponding state flag must also be `false` so no send path (`onSend`, `onPick`, `onPickGif`) can transmit a hidden option and so a later permission restoration does not silently re-enable a stale toggle.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:667` (guarded resets immediately after `composing`), which covers all three consumers (`onSend` at lines 621-622, `onPick` at line 759, and `onPickGif` at line 784) without duplicating checks.
- **Must preserve:** Returning from Alerts to the same channel must still keep `asTeamAnnouncement` and `asUrgent` checked when `leadsTeam` and `canMarkUrgent` remain `true` (pinned by `apps/app/test/router/channel-composer.test.tsx`). Initial mount while `me === null` starts both flags at `false`, so neither guard fires on mount. Neither guard triggers when the flag is already `false`, avoiding render loops.
- **Do not touch:** `apps/app/src/composer-area.ts` and `apps/app/src/chat-composer.tsx` (both already derive visibility accurately from `area`). Do not restore `setAsTeamAnnouncement(false)` / `setAsUrgent(false)` inside `useFocusEffect`, which would break `phon#158`.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-158/repro/jest.config.cjs hidden-send-options.test.tsx` (fails 2/2 on HEAD `8e82497`, must pass 2/2 after fix), plus `pnpm --filter @phon/app exec jest test/router/channel-composer.test.tsx`.

### 2. HTTP `404 not-found` eviction leaves pending unsent sends uncleared, unlike WebSocket `4403` eviction — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:270-275` (compared with `apps/app/app/channels/[channelId].tsx:379-399`)
- **Attribution:** **Pre-existing, untouched**, verified via `git show 0f64db7b06e2d682e33fd657664879475bbe8a8d:apps/app/app/channels/[channelId].tsx` lines 263-267: on `$BASE`, `failed('not-found')` already called only `reconnect.stop()` and `setAccess('unavailable')` while `pending` already persisted across focus (`lines 159-160`). Commit `c62f6fc` added `emptyComposer()` there and did not widen the pre-existing `pending` leak.
- **Real-world trigger:** A member has a `Not sent` pending message in a channel, opens Alerts, is removed from the channel while Alerts is open, returns (`GET /channels/:id/messages` returns `404 not-found`, showing `"This channel is not available"`), and then taps the still-visible Alerts bell and returns again on a slow network; while the second `GET /channels/:id/messages` is in flight, `access` resets to `'open'` on focus and the old `Not sent` bubble briefly reappears even though the composer is empty. Pre-existing and transient with no server-side impact; LOW follow-up.

**Evidence** — `apps/app/app/channels/[channelId].tsx:269-275`:

```tsx
      const failed = (error: unknown) => {
        if (left || evicted) return
        if (error instanceof ServerError && error.problem === 'not-found') {
          reconnect.stop()
          emptyComposer()
          setAccess('unavailable')
        } else if (error instanceof ServerError && error.problem === 'not-signed-in') {
```

**Failure mode** — Member sends `"Pending before eviction"`, socket drops so it shows as `Not sent`, member opens Alerts, server removes member (`GET /channels/channel-1/messages` returns `404 { problem: 'not-found' }`), member returns and sees `"This channel is not available"`. Member taps Alerts and returns while `GET /channels/channel-1/messages` is held: the composer input is `''`, but `Not sent` is still rendered on screen. Proved by `docs/reviews/phon-158/repro/not-found-keeps-pending.test.tsx`.

**Recommended fix** — Share the full eviction cleanup between `failed('not-found')` and `onClose(evicted)` inside `useFocusEffect`, closing the current socket and clearing pending sends, unsent reactions, and background readers:

```diff
       const emptyComposer = () => {
         setDraft('')
         setPicked(new Map())
         setAsTeamAnnouncement(false)
         setAsUrgent(false)
       }
 
+      const evictChannel = () => {
+        evicted = true
+        reconnect.stop()
+        current?.history.stop()
+        current?.live.close()
+        marks?.stop()
+        readMarker.current = null
+        setMessages([])
+        setPending([])
+        setReactionTries([])
+        emptyComposer()
+        setPeople([])
+        setListNames(null)
+        setHistoryAuthors(new Map())
+        setAvatars(new Map())
+        peopleList.stop()
+        rereadPeople.current = null
+        setAccess('unavailable')
+        setSocket(null)
+        channelsChanged()
+      }
+
       const failed = (error: unknown) => {
         if (left || evicted) return
         if (error instanceof ServerError && error.problem === 'not-found') {
-          reconnect.stop()
-          emptyComposer()
-          setAccess('unavailable')
+          evictChannel()
         } else if (error instanceof ServerError && error.problem === 'not-signed-in') {
```
And replace lines 380-398 inside `if (closed.outcome === 'evicted')` with `evictChannel(); return`.

**Remediation brief**

- **Design intent:** Being evicted while connected (`4403` close frame) and discovering eviction on refocus (HTTP `404 not-found` on history or `/me`, when a rejected WebSocket upgrade closes with `1006` instead of `4403`) represent the same domain state: the person is no longer in the channel, so every channel-scoped local state (`messages`, `pending`, `reactionTries`, composer draft/mentions/options, `people`, author names/avatars), every background reader (`history`, `peopleList`, `marks`, `reconnect`), and the live socket must stop and clear, and the channel list must refresh via `channelsChanged()`.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:269-275` (`failed` `not-found` branch) and `apps/app/app/channels/[channelId].tsx:379-399` (`onClose` `evicted` branch). Note: `marks` (line 431) and `peopleList` (line 446) are initialized later in the `useFocusEffect` body, while `failed` and `onClose` are only invoked asynchronously after `useFocusEffect` finishes; `channelSocketEvents.close()` (`apps/app/src/api/channel-socket-events.ts:32-36`) is idempotent and suppresses further callbacks when called on an already-closed socket.
- **Must preserve:** All existing eviction, reconnect, notice, and composer tests in `apps/app/test/router/channel-composer.test.tsx`, `apps/app/test/router/channel-notices.test.tsx`, `apps/app/test/router/channel-send-delivery.test.tsx`, and `apps/app/test/router/channel-reactions.test.tsx`. Calling `channelsChanged()` triggers a channel-list reload only when `ChannelList` (`apps/app/app/index.tsx`) is mounted and subscribed; ensure no router test fails on an unexpected `GET /channels` call.
- **Do not touch:** `apps/app/app/channels/[channelId].tsx:276-278` (`not-signed-in` branch, verified in Attack 4 to unmount cleanly via `Stack.Protected`).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-158/repro/jest.config.cjs not-found-keeps-pending.test.tsx` (fails 1/1 on HEAD `8e82497`, must pass 1/1 after fix), plus `pnpm --filter @phon/app exec jest`.

## Reviewed and Dismissed

- held: Attack 1, navigating directly from `/channels/channel-1` (with draft, mention, and both choices set) to `/channels/channel-2` via `openLink`, `router.navigate`, and `router.replace` mounted a fresh `ChannelScreen` with empty draft and unchecked switches in all 3 modes.
- held: Attack 4, a `401 not-signed-in` failure on return from Alerts redirected to `/sign-in` and unmounted `ChannelScreen` via `Stack.Protected`, leaving an empty composer for the next signed-in member.
- held: Attack 5, unicode (`@José Núñez`), emoji, duplicate `@Bea Stone` mentions, and both toggles survived an Alerts round-trip and an offline send refusal while the socket was held, then sent exact mentions and both flags on reconnect and cleared composer state cleanly.
- held: Attack 6, unpicked `@Bea` mention suggestions open across an Alerts round-trip cleared cleanly when `GET /channels/channel-1/people` answered 500 on return while keeping the typed draft.
- held: Attack 7, opening `phon://channels/channel-1?name=Welcome&leads=true` while `channel-alerts` sat above `channel-1` pushed a fresh screen on top of Alerts without clobbering the underlying screen's state.
- held: Attack 8, the render-time `setReactorsOf(null)` reset closed an open who-reacted sheet on refocus (`setMessages([])`) so reloading history did not reopen it, closed it on `4403` eviction, and emitted 0 `console.error` calls.
- held: Attack 9, under `<React.StrictMode>` double-rendering, render-time `setReactorsOf(null)` closed the who-reacted sheet on empty reactions, stayed closed on a subsequent reaction, and closed on an admin `deleted` update without render-phase `setState` warnings or infinite loops.
- cleared: Attack 10, `apps/app/app/channels/[channelId].tsx:826` (`if (reactorsOf !== null && reactors === null) setReactorsOf(null)`) can only fire once per transition because the retry render sees `reactorsOf === null`, and every hook after line 826 runs unconditionally.
- held: Attack 11, all 4 acceptance criteria and 3 invariants of `nick-vogel/phon#158`, workspace typecheck, Biome lint, `pnpm check:private` (range and full tree), GitHub noreply commit metadata on `c62f6fc` and `8e82497`, em-dash check on `apps/`, and `.claude/rules/testing.md` all passed on HEAD (`8e82497`).

## Verdict

**2 LOW breaks, 0 merge blockers** (0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW). Ready to merge; both LOW breaks (1 introduced, 1 pre-existing untouched) are follow-ups.
