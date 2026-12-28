# Pre-PR review: phon#158 Keep an unsent message when a member leaves the channel screen and comes back

**Branch:** `phon-158-keep-unsent-message` vs `origin/main` (merge-base `0f64db7`, Merge pull request #164 from nick-vogel/phon-157-push-batches)
**Reviewed at:** HEAD `c62f6fc` (`phon#158 keep an unsent message when a member comes back to the channel`) + 0 files with uncommitted changes, 4 files total, +175 / −14
**Reviewed against:** `nick-vogel/phon#158` (acceptance criteria and invariants), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                              | Method                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                                      | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Lint                                                                               | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | exit 0, 422 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                                                                                                                                                                                                                                         |
| Typecheck                                                                          | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| App test suite                                                                     | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 80 `node --test` suites (360 tests) and 20 Jest router suites (159 tests, including all 26 in `test/router/channel-composer.test.tsx` and 6 in `test/router/channel-reactions.test.tsx`) pass                                                                                                                                                                                                                                                                                                                                |
| Server and script test suites                                                      | not run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | branch touches only `apps/app/`; `@phon/server` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Commit metadata and public-repo rules                                              | `git log --format='%H %an <%ae> \| %cn <%ce> \| %s' 0f64db7..HEAD`, em/en-dash grep on added diff lines                                                                                                                                                                                                                                                                                                                                                                                                                                                   | GitHub noreply author/committer on `c62f6fc`, invented fixture names only, zero em-dashes or en-dashes in added lines, no secrets or private paths                                                                                                                                                                                                                                                                                                                                                                           |
| Whole-surface audit (channel navigation, `useFocusEffect` screens, composer state) | `git grep` for `channels/`, `router.`, `useFocusEffect`, `phon://` across `apps/app/`; read `app/_layout.tsx`, `app/index.tsx`, `app/new-channel.tsx`, `app/channel-alerts.tsx`, `app/settings.tsx`, `app/reports.tsx`, `app/+native-intent.ts`, `src/api/client.ts`, `src/mention-completion.tsx`, `src/chat-composer.tsx`, `src/reactors-sheet.tsx`, `apps/server/src/worker.ts:390-446`, Expo Router `stack-router.js` / `StackRouter.js`, and `@kesha-antonov/react-native-chat` `useComposerState.js` / `useComposerHandlers.js` / `ComposerHost.js` | every navigation path to another channel (`index.tsx` `router.push`, `new-channel.tsx` `router.replace`, and `phon://channels/<id>` deep links) mounts a fresh `ChannelScreen` instance; `getMe()` caches `me` for the session so returning from Alerts cannot hide an active `Urgent` toggle; `worker.ts:413` confirms a removed member returning from Alerts hits HTTP 404 (`failed('not-found')`) while an active socket hits close code `4403` (`onClose` `'evicted'`)                                                   |
| Base checkout oracle (`$BASE` = `0f64db7`)                                         | Executed `pnpm exec jest` on `test/router/channel-composer.test.tsx` and `test/router/channel-reactions.test.tsx` with a temporary Jest transformer under `mktemp -d` substituting `git show 0f64db7:apps/app/app/channels/[channelId].tsx` (no `git worktree add`)                                                                                                                                                                                                                                                                                       | 2 failed, 30 passed: the 2 draft-preservation tests in `channel-composer.test.tsx` failed on `$BASE` (composer cleared on focus); the 2 eviction `test.each` cases and the 4 added lines in `channel-reactions.test.tsx` passed on `$BASE` because `$BASE` cleared the composer on every focus and closed the sheet via `useEffect`                                                                                                                                                                                          |
| Targeted mutation checks (Phase 4.5 / 5)                                           | Executed the same temporary Jest transformer under `mktemp -d` with 3 single-line mutations on `apps/app/app/channels/[channelId].tsx`: (1) drop `emptyComposer()` at `:388`, (2) drop `emptyComposer()` at `:273`, (3) drop `if (reactorsOf !== null && reactors === null) setReactorsOf(null)` at `:826`                                                                                                                                                                                                                                                | all 3 mutations failed their corresponding tests immediately: Mutation 1 failed `while the channel is open`, Mutation 2 failed `while Alerts is open`, and Mutation 3 reopened `Who reacted` on a later reaction frame                                                                                                                                                                                                                                                                                                       |
| Edge-case execution probes (Phase 5)                                               | Executed temporary Jest suite under `mktemp -d` running 5 probes against HEAD                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Probes 1–4 passed (direct `openLink` from `channel-1` to `channel-2` without Alerts opens empty `channel-2` and preserves `channel-1` draft on Back; `openLink` to same `channel-1` preserves draft; nested `channel-1 → channel-2 → openLink(channel-1)` pushes fresh empty `channel-1`; open `@mention` dropdown survives Alerts round-trip). Probe 5 confirmed pre-existing Finding 1 (`failed('not-found')` leaves `pending` visible on a subsequent Alerts round-trip during an in-flight 404 while `draft` is cleared) |
| Tautology and removal-test audit (Phase 4.5)                                       | Read `apps/app/test/router/channel-composer.test.tsx:302-435`, `apps/app/test/router/channel-reactions.test.tsx:263-271`, `apps/app/test/router/channel-socket.ts:148-158`, plus `$BASE` oracle and Mutations 1–3                                                                                                                                                                                                                                                                                                                                         | 4 new tests + 4 added assertion lines, 0 removal tests, 0 tautology shapes, 0 fixed-copy tests                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Overall:** The branch satisfies all four acceptance criteria and all three invariants of `nick-vogel/phon#158`. Returning from Alerts keeps the composer's text, picked `@mentions`, and both send options (`Team announcement` and `Urgent`), opening another channel starts with an empty composer, sending clears all four fields, eviction clears them on both the live-socket (`4403`) and `GET /messages` (`404`) paths, and the guarded render-time `setReactorsOf(null)` preserves every who-reacted sheet close invariant with zero React warnings. Typecheck, lint, private-terms checks, all 360 app node tests, all 159 app router Jest tests, the `$BASE` oracle, all 3 mutation checks, and navigation probes pass cleanly, with only one LOW pre-existing, untouched finding in `failed('not-found')`.

## Confirmed Issues

### 1. `failed('not-found')` does not run the full eviction cleanup that `onClose` (`evicted`) runs — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:271-274` (compare with `apps/app/app/channels/[channelId].tsx:375-399`)
- **Attribution:** pre-existing, untouched — `git show 0f64db7:apps/app/app/channels/[channelId].tsx` lines 261–265 already had only `reconnect.stop()` and `setAccess('unavailable')` in `failed('not-found')`, while `onClose` (`evicted`) at lines 369–388 cleared `messages`, `pending`, `reactionTries`, `people`, `listNames`, `historyAuthors`, `avatars`, stopped `history`, `marks`, and `peopleList`, and called `channelsChanged()`. Commit `c62f6fc` added `emptyComposer()` to both sites without changing the pre-existing asymmetry.
- **Real-world trigger:** A member has a `Not sent` pending message in a channel, opens Alerts, is removed from the channel while Alerts is open, and returns (`GET /channels/:id/messages` returns `404` and hits `failed('not-found')`, which shows "This channel is not available"). Because `failed('not-found')` leaves `peopleList` running and leaves `pending`, `reactionTries`, and `people` populated, `GET /channels/:id/people` keeps retrying with backoff while idle on the unavailable screen, and if the member taps Alerts a second time and comes back while `GET /messages` is in flight, their old `Not sent` pending message briefly flashes before the 404 lands again. No server data is exposed (the server rejects all reads and socket upgrades with 404).

**Evidence** — `apps/app/app/channels/[channelId].tsx:269-278`:

```tsx
      const failed = (error: unknown) => {
        if (left || evicted) return
        if (error instanceof ServerError && error.problem === 'not-found') {
          reconnect.stop()
          emptyComposer()
          setAccess('unavailable')
        } else if (error instanceof ServerError && error.problem === 'not-signed-in') {
          reconnect.stop()
          setAccess('not-signed-in')
        } else {
```

**Failure mode** — Proved by execution (Probe 5 against HEAD `c62f6fc`): after a `Not sent` pending message is present and `GET /channels/channel-1/messages` returns `404` on return from Alerts, a second Alerts round-trip with `GET /channels/channel-1/messages` held renders `Not sent` (`PROBE5_PENDING_STILL_VISIBLE=true`) while `draft` is empty (`PROBE5_DRAFT_VALUE=""`). Meanwhile `peopleList` continues retrying `GET /channels/channel-1/people` and `channelsChanged()` is never called to drop the channel from the list underneath.

**Recommended fix** — Extract a single `evictChannel` helper inside `useFocusEffect` (called from both `failed('not-found')` and `onClose` when `closed.outcome === 'evicted'`) that sets `evicted = true`, stops `reconnect`, `current?.history`, `marks`, and `peopleList`, closes `current?.live`, clears `messages`, `pending`, `reactionTries`, composer state, `people`, `listNames`, `historyAuthors`, `avatars`, `socket`, and calls `channelsChanged()`, and guard `onOpen`, `onFrame`, and `onClose` with `if (left || evicted) return` so closing `current?.live` during `failed('not-found')` cannot trigger the drop handler:

```diff
--- a/apps/app/app/channels/[channelId].tsx
+++ b/apps/app/app/channels/[channelId].tsx
@@ -267,11 +267,29 @@ export default function ChannelScreen() {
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
@@ -347,7 +365,7 @@ export default function ChannelScreen() {
         const live = openChannelSocket(channelId, {
           onOpen() {
-            if (left) return
+            if (left || evicted) return
             reconnect.opened()
             history.opened()
             connected = true
@@ -356,7 +374,7 @@ export default function ChannelScreen() {
             member.retry()
           },
           onFrame(frame) {
-            if (left) return
+            if (left || evicted) return
             delivered = recordFrame(delivered, frame)
             setPending((sends) => settleByFrame(sends, frame, meId.current))
@@ -374,26 +392,10 @@ export default function ChannelScreen() {
           },
           onClose(opened, code) {
-            if (left) return
+            if (left || evicted) return
             connected = false
             const closed = channelClosed(opened, code)
             if (closed.outcome === 'evicted') {
-              evicted = true
-              reconnect.stop()
-              history.stop()
-              marks?.stop()
-              readMarker.current = null
-              setMessages([])
-              setPending([])
-              setReactionTries([])
-              emptyComposer()
-              setPeople([])
-              setListNames(null)
-              setHistoryAuthors(new Map())
-              setAvatars(new Map())
-              peopleList.stop()
-              rereadPeople.current = null
-              setAccess('unavailable')
-              setSocket(null)
-              channelsChanged()
+              evictChannel()
               return
             }
```

**Remediation brief**

- **Design intent:** Eviction from a channel arrives on two real paths: close code `4403` (`NO_LONGER_A_MEMBER`) on a live socket, or HTTP `404` (`not-found`) from `GET /channels/:id/messages` after the member leaves and returns. Both represent the same terminal state for that channel opening: all in-flight reads, retries, read markers, socket listeners, pending sends, reaction tries, mention people, and composer state must stop and clear, and `channelsChanged()` must notify the underlying channel list.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:269-278` (`failed`), `apps/app/app/channels/[channelId].tsx:346-408` (`onOpen`, `onFrame`, `onClose`), and note the declaration order of `marks` (`:414`) and `peopleList` (`:426`) inside `useFocusEffect` (safe for async calls; if `evictChannel` could ever run before `peopleList` is assigned, initialize `marks` and `peopleList` or guard them).
- **Must preserve:** Both existing eviction paths (`apps/app/test/router/channel-composer.test.tsx`, `apps/app/test/router/channel-notices.test.tsx`, `apps/app/test/router/channel-send-delivery.test.tsx`), non-evicted drop/reconnect behaviour (`apps/app/test/router/dead-connection.test.tsx`), and composer preservation when not evicted. Setting `evicted = true` before `current?.live.close()` and checking `if (left || evicted) return` in `onClose` is mandatory so closing the socket inside `evictChannel` does not run the drop-handling branch (`notSent`, `reactionsLost`, `dropped` banner).
- **Do not touch:** `useFocusEffect` leaving `draft`, `picked`, `asTeamAnnouncement`, `asUrgent`, and `pending` intact on normal focus (dismissed below as required by `phon#158`).
- **Proof:** Add a router test in `apps/app/test/router/channel-composer.test.tsx` (or a follow-up ticket test) where the member has a `Not sent` pending send, goes to Alerts, gets `404 not-found` on return, opens Alerts again, and comes back with `GET /channels/channel-1/messages` held — assert `screen.queryByText('Not sent')` is `null` and run `pnpm --filter @phon/app test`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/app/app/channels/[channelId].tsx:228-245` (leaving `draft`, `picked`, `asTeamAnnouncement`, and `asUrgent` intact on `useFocusEffect`) — dismissed: this is the required fix for `phon#158`; all other focus work (socket reconnect, history read, people read, read marker, `messages`, `access`, `notice`, `choosingGif`, `listNames`, `historyAuthors`, `avatars`, `askedAuthors`) still resets and runs on each focus.
- `apps/app/app/channels/[channelId].tsx:176` ("Another channel opens in a screen of its own, which starts empty") and Expo Router stack reuse — dismissed: verified in `expo-router`'s `stack-router.js` (`shouldCreateSingularRoute`), `StackRouter.js` (`case 'NAVIGATE'`), `app/index.tsx:298` (`router.push`), `app/new-channel.tsx:68` (`router.replace`), and by executing Probes 1–3 (`openLink` directly from `channel-1` to `channel-2`, same-channel `openLink`, and nested `channel-1 → channel-2 → openLink(channel-1)`), confirming every different channel mounts a separate empty `ChannelScreen` instance.
- `apps/app/app/channels/[channelId].tsx:196,625,686` (`asUrgent` / `asTeamAnnouncement` surviving Alerts if permissions changed) — dismissed: `getMe()` (`apps/app/src/api/client.ts:154-164`) caches `me` for the session unless `forgetMe()` is called on pull-to-refresh in `app/index.tsx`, and `leads` is a route param fixed for the screen instance, so returning from Alerts cannot hide an active toggle; even if permissions changed server-side, the server validates every send and `onSend` resets both flags.
- `apps/app/app/channels/[channelId].tsx:826` (`if (reactorsOf !== null && reactors === null) setReactorsOf(null)` during render) — dismissed: follows React's documented render-time state adjustment pattern, terminates in a single retry render (`reactorsOf` becomes `null`), preserves hook order (runs unconditionally before the `access` early returns at `:969,977`), emits zero React warnings under React 19.3.0, and was verified by `channel-reactions.test.tsx` and Mutation 3.
- `apps/app/app/channels/[channelId].tsx:260-267` (`emptyComposer` + `@kesha-antonov/react-native-chat` `draftRef`) — dismissed: both `emptyComposer()` call sites immediately set `access` to `'unavailable'`, which unmounts `<Chat>` (`:969-974`), so a subsequent focus remounts `<Chat>` with a fresh `draftRef = ""` and `draft = ""`; verified by `channel-composer.test.tsx` and Mutations 1–2.
- `apps/app/app/channels/[channelId].tsx:173-176,195-196,260-261` (added and updated comments) — dismissed: all three are load-bearing and accurate (`:173-176` prevents a future reader from re-adding focus resets; `:195-196` corrects a stale comment to include `onPickGif`; `:260-261` explains why `emptyComposer()` is needed before `setAccess('unavailable')`).
- `apps/app/test/router/channel-composer.test.tsx:302-435`, `apps/app/test/router/channel-reactions.test.tsx:267-270`, and `apps/app/test/router/channel-socket.ts:151-157` (test quality, tautology, and removal-test audit) — dismissed: both draft-preservation tests failed on `$BASE` (`0f64db7`), both eviction `test.each` cases failed on their respective single-line mutations (Mutations 1–2), the `channel-reactions.test.tsx` `removed` check closes the previously-untested branch of AC #4 while Mutation 3 proved the render-time reset guard can go red, and zero removal tests or fixed-copy tests were added.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

None.

## Test quality

Tests added: 4 tests in `apps/app/test/router/channel-composer.test.tsx:302-435` (2 standalone + 2 `test.each` cases) plus 4 assertion lines in `apps/app/test/router/channel-reactions.test.tsx:267-270` · green against `$BASE` (assert nothing new): 0 vacuous tests — the 2 draft-preservation tests failed on `$BASE` (`0f64db7`); the 2 eviction cases passed on `$BASE` only because `$BASE` cleared the composer on every focus, and Mutations 1–2 proved each case fails when its corresponding `emptyComposer()` call is removed; the 4 added `removed` lines in `channel-reactions.test.tsx` cover an untested branch of AC #4 during the `useEffect` → render-time refactor, and Mutation 3 proved the test fails when `setReactorsOf(null)` is removed · removal tests: 0 · tautology shapes found: 0 · no changes needed.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/app test` (360 node tests + 159 Jest router tests) all pass cleanly.
- **Commit hygiene:** working tree is clean on `c62f6fc` (`phon#158 keep an unsent message when a member comes back to the channel`); author and committer use a GitHub noreply address. Commit this review doc if keeping it on the branch (`phon#158 pre-PR review 1`).
- **Likely reviewer asks:** none expected for this PR; the pre-existing `failed('not-found')` vs `onClose` (`evicted`) cleanup asymmetry (Finding 1, LOW) is suitable for a small follow-up ticket rather than expanding this PR's scope.

## Verdict

**Ready with follow-ups.** Zero CRITICAL, HIGH, or MEDIUM findings block opening the PR. Finding 1 (LOW, pre-existing and untouched) can ship as a follow-up ticket.
