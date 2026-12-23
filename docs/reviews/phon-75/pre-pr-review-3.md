# Pre-PR review: phon#75 Lost message notice (adversarial)

**Branch:** `phon-75-lost-message-notice` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `e028662` (phon#75 pre-PR review 2) + 0 files with uncommitted changes, 16 files total vs `origin/main`, +1636 / −49
**Reviewed against:** `nick-vogel/phon#75`, `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and `README.md` ("Sending a message")
**Date:** 2026-12-23
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                             | Method                                                                                                                                     | Result                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup: private terms                                                                              | `pnpm check:private`                                                                                                                       | exit 0                                                                                                                                                                                                        |
| Setup: lint                                                                                       | `pnpm lint` (`biome check .`)                                                                                                              | exit 0, 339 files checked                                                                                                                                                                                     |
| Setup: typecheck                                                                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                     | pass across `@phon/api-types`, `@phon/server`, `@phon/app`                                                                                                                                                    |
| Setup: app test suite on HEAD                                                                     | `pnpm --filter @phon/app test`                                                                                                             | pass (node unit suites + Expo Router Jest suites)                                                                                                                                                             |
| Setup: server test suite on HEAD                                                                  | `pnpm --filter @phon/server test`                                                                                                          | pass (43 Vitest files / 820 tests + 15 node unit/config tests)                                                                                                                                                |
| Attack 1: cross-channel pending leak on `router.navigate`                                         | Expo Router Jest probe navigating from `channel-1` (with a not-sent message) to `channel-2`                                                | held: `channel-2` mounts with empty pending state; channel 1's message never appears in `channel-2`                                                                                                           |
| Attack 2: duplicate `clientId` retry after losing channel access                                  | Server Vitest repro (`docs/reviews/phon-75/repro/server-breaks.test.ts`, Finding 4)                                                        | broke: resending a previously stored `clientId` on an unclosed socket after private-channel removal bypasses `channelAccess` and echoes live reactions and pins                                               |
| Attack 3: admin retrying a send deleted since                                                     | Server Vitest + Expo Router Jest repros (`server-breaks.test.ts` Finding 3; `admin-retry-deleted-hides-message.test.tsx`)                  | broke: server returns `{ type: 'removed', messageId, clientId }` to an admin; client records `delivered.removed` and erases the deleted message from the admin's view                                         |
| Attack 4: rapid double-tap on Send again                                                          | Expo Router Jest probe firing two synchronous presses on `Send again` and advancing timers 30 s                                            | held: only one retry frame is sent and the 15 s wait marks it `Not sent`                                                                                                                                      |
| Attack 5: synchronous `WebSocket.send` throw                                                      | Expo Router Jest repro (`socket-send-throw-strands-sending.test.tsx`) + RN `WebSocket.js:187-212` inspection                               | broke: synthetic throw leaves row stuck in `Sending` past 20 s with no timeout or notice (capped at LOW: manufactured throw, no proven RN user path)                                                          |
| Attack 6: `updated` frame (pin or admin delete) omits `clientId` and strips it before `/me` loads | Server Vitest + Expo Router Jest repros (`server-breaks.test.ts` Finding 2; `updated-frame-strips-client-id.test.tsx`)                     | broke: `broadcastUpdate` and `markDeleted` omit `clientId` on the author's socket; an `updated` frame arriving before `GET /me` loads strips `clientId` so the stored message duplicates and shows `Not sent` |
| Attack 7: pre-client-ID server echo before `GET /me` loads                                        | Expo Router Jest repro (`legacy-server-me-after-echo.test.tsx`)                                                                            | broke: echo with no `clientId` arriving before `GET /me` succeeds never settles once `/me` loads, leaving a duplicate `Not sent` bubble                                                                       |
| Attack 8: send-error banner after successful `Send again`                                         | Expo Router Jest repro (`send-error-banner-persists.test.tsx`)                                                                             | broke: `"The message was not sent. Try again."` banner remains stuck above the composer after `Send again` succeeds and the message lands                                                                     |
| Attack 9: `readClientFrame` boundary lengths, malformed `clientId`, and blank body                | Server Vitest probe sending lengths 7, 8, 64, 65, `""`, `null`, emoji, and `'   '` with valid `clientId`                                   | held: rejects 7, 65, `""`, `null`, emoji, and blank body; accepts 8 and 64 and echoes `clientId`                                                                                                              |
| Attack 10: concurrent duplicate `clientId` on two sockets of same author                          | Server Vitest probe sending identical `clientId` with `@mention` simultaneously from two sockets                                           | held: `this.sending` serializes both; 1 message stored, 1 mention counted, both sockets receive the same message ID                                                                                           |
| Attack 11: pre-client-ID channel migration with multiple NULL rows per author and double restart  | Server Vitest probe creating pre-`client_id` schema with 2 rows for `ana`, restarting `Channel` twice, and sending keyed + legacy messages | held: `ALTER TABLE` and partial unique index succeed across restarts; all 5 messages stored and returned                                                                                                      |
| Attack 12: failure-path logging, no blind retry, and `this.sending` recovery                      | Server Vitest probe throwing from `postAccess` while spying on `console.error` and sending a follow-up message                             | held: secret body omitted from logs, `postAccess` called once, error carries `clientId`, next send succeeds                                                                                                   |
| Attack 13: pending rows passed to read-marker viewability                                         | Code inspection of `apps/app/app/channels/[channelId].tsx:438-449`                                                                         | cleared: `onViewableItemsChanged` skips any row with `item.delivery !== undefined`, so `pending:<clientId>` is never sent to `PUT /channels/:id/read`                                                         |
| Attack 14: `clientId` leak in moderation reports (`messagesById`)                                 | Code inspection of `apps/server/src/channel.ts:476-486`                                                                                    | cleared: `messagesById` calls `this.history(churchId, channelId, { withDeleted })` with `readerId: undefined`, so `row.author_id === readerId` is always false                                                |
| Attack 15: image posts (`postImage`) colliding with or leaking text `clientId`                    | Code inspection of `apps/server/src/channel.ts:779-795`                                                                                    | cleared: `postImage` passes `clientId: null`, excluded by partial unique index `WHERE client_id IS NOT NULL` and omitted by `withClientId`                                                                    |

**Overall:** Six breaks were proved by execution across 12 executed attacks (2 MEDIUM, 4 LOW), while 6 executed attacks held and 3 were cleared by code inspection. Two MEDIUM breaks block merge: the `"The message was not sent. Try again."` error banner never clears after a retried message succeeds (hit on every recovery from a server send failure), and live `updated` frames (pin/unpin and admin delete) omit `clientId` on the author's socket, breaking settlement when `/me` loads after an echo. Four LOW breaks (admin retry of a deleted message hiding the deleted copy, unclosed-socket access bypass on duplicate `clientId`, pre-client-ID server echo before `/me` loads, and an unguarded synchronous `WebSocket.send` throw) are follow-ups.

## Confirmed Issues

### 1. Send-error banner stays on screen after "Send again" succeeds or the send is discarded — MEDIUM

- **Location:** `apps/app/app/channels/[channelId].tsx:321-331`, `apps/app/app/channels/[channelId].tsx:586-597`, `apps/app/app/channels/[channelId].tsx:798-803`
- **Attribution:** Pre-existing, exposed — on `$BASE` (`16946e8`), `onFrame` already wrote every error frame to `status` without clearing it (`git show 16946e8:apps/app/app/channels/[channelId].tsx | grep -n -A12 'onFrame(frame)'`, line 302: `setStatus({ state: 'notice', text: frame.reason })`). This branch (`ab9b224`, `phon#75 tell the sender when a message is not stored, and keep its text`) introduced server-failure error frames carrying `clientId` (`"The message was not sent. Try again."`) and the `Send again` / `Discard` recovery flow, exposing the stale banner on the primary happy-path recovery.
- **Real-world trigger:** A member hits the primary phon#75 failure path (church directory transiently fails while storing a send -> server answers `{ type: 'error', reason: 'The message was not sent. Try again.', clientId }` -> member holds the `Not sent` bubble and taps `Send again` -> server stores and echoes the message). The message appears as sent and `"Not sent"` disappears, yet the banner above the composer continues to say `"The message was not sent. Try again."` indefinitely until the member leaves the channel.

**Evidence** — `apps/app/app/channels/[channelId].tsx:321-331`:

```tsx
          onFrame(frame) {
            if (left) return
            delivered = recordFrame(delivered, frame)
            setPending((sends) => settleByFrame(sends, frame, meId.current))
            if (frame.type === 'message' || frame.type === 'updated') {
              setMessages((shown) => mergeMessages(shown, [frame.message]))
            } else if (frame.type === 'removed') {
              setMessages((shown) => removeMessage(shown, frame.messageId))
            } else if (frame.type === 'reactions') {
              setMessages((shown) => applyReactions(shown, frame.messageId, frame.reactions))
            } else {
              setStatus({ state: 'notice', text: frame.reason })
            }
          },
```

**Failure mode** — `error` frame `{ type: 'error', reason: 'The message was not sent. Try again.', clientId }` sets `status` to `{ state: 'notice', text: 'The message was not sent. Try again.' }` -> user taps `Send again` -> server echoes `{ type: 'message', message: { ..., clientId } }` -> `settleByFrame` removes the pending row, `mergeMessages` displays the stored message, and `status` is untouched, leaving `"The message was not sent. Try again."` visible on screen. Proved by `docs/reviews/phon-75/repro/send-error-banner-persists.test.tsx`.

**Recommended fix** — Tag send-specific notices in `Status` with optional `clientId?: string` and clear the banner only when that specific `clientId` is retried, discarded, or settled:

```diff
--- a/apps/app/app/channels/[channelId].tsx
+++ b/apps/app/app/channels/[channelId].tsx
@@ -94,7 +94,7 @@ import { HeaderIconButton } from '../../src/ui/header-icon-button'
 type Status =
   | { state: 'open' }
   | { state: 'unavailable' }
   | { state: 'not-signed-in' }
-  | { state: 'notice'; text: string }
+  | { state: 'notice'; text: string; clientId?: string }
```
In `apps/app/app/channels/[channelId].tsx`, add a helper:

```tsx
const clearNoticeFor = useCallback((clientIds: ReadonlySet<string>) => {
  setStatus((shown) =>
    shown.state === 'notice' && shown.clientId !== undefined && clientIds.has(shown.clientId)
      ? { state: 'open' }
      : shown,
  )
}, [])
```
Then:

1. In `onFrame`: for `frame.type === 'error'`, call `setStatus({ state: 'notice', text: frame.reason, clientId: frame.clientId })`; when `frame.type === 'message'` (or `'updated'`, per Finding 2) with `frame.message.authorId === meId.current && frame.message.clientId !== undefined`, call `clearNoticeFor(new Set([frame.message.clientId]))`; when `frame.type === 'removed' && frame.clientId !== undefined`, call `clearNoticeFor(new Set([frame.clientId]))`.
2. In `history.apply` (line 291) and the `[me, messages]` `useEffect` (line 483): compute the `clientId`s of `me`'s stored messages in `read.messages` / `messages` and call `clearNoticeFor(storedIds)` so a reconnect history settlement also clears a stale send-error banner for a message that landed.
3. In `sendAgain` (line 594): once `socket?.isOpen() === true`, call `clearNoticeFor(new Set([clientId]))` (leaving the disconnected branch setting `{ state: 'notice', text: 'Not connected. The message was not sent.', clientId }`).
4. In `messageActions` `discard.onPress` (line 801): call `clearNoticeFor(new Set([clientId]))`.

**Remediation brief**

- **Design intent:** `ChannelScreen` uses a single `status` banner above the composer for connection notices, failed reads, action errors, and send errors (`src/notice-banner.ts`, `src/channel-close.ts`). A notice tied to a specific failed send's `clientId` belongs only to that send's failed state; once that send is retried, settled, or discarded, that send's notice is obsolete and must clear without disturbing notices from other sends or unrelated channel/action errors.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:94-98` (`Status` type), `:291` (`history.apply`), `:321-331` (`onFrame`), `:483-486` (`[me, messages]` effect), `:520-523` (`sendOnSocket` disconnected branch), `:586-597` (`sendAgain`), `:798-803` (`discard`).
- **Must preserve:**
  - Unrelated notices (`DISCONNECTED_NOTICE`, `NOT_CONNECTED_NOTICE`, `NOT_LOADED_NOTICE`, reaction/delete/report/remove/pin/upload errors, and `error` frames with no `clientId`) have `clientId: undefined` and must never be cleared by `clearNoticeFor` (`apps/app/test/channel-close.test.ts`, `apps/app/test/router/channel-errors.test.tsx`).
  - If send A fails and then send B fails (overwriting the banner with B's `clientId`), settling/retrying/discarding A must leave B's notice in place.
  - If `Send again` is pressed while disconnected, `Not connected. The message was not sent.` must still appear; if a retry fails on the server, the new `error` frame re-sets the banner.
  - All existing tests in `apps/app/test/router/channel-send-delivery.test.tsx` and `pnpm --filter @phon/app test`.
- **Do not touch:** `apps/app/src/channel-close.ts` `clearedOnOpen` — socket reconnect must still leave unrelated send/permission notices intact unless the specific `clientId` settles in history.
- **Proof:**
  `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs send-error-banner-persists.test.tsx`
  Fails on HEAD (`e028662`: `"The message was not sent. Try again."` remains on screen after `Send again` succeeds) and must pass after the fix.

### 2. Live `updated` frames (pin/unpin and admin delete) omit `clientId` on the author's socket, stranding a send echoed before `/me` loads as `"Not sent"` — MEDIUM

- **Location:** `apps/server/src/channel.ts:449-457` (`broadcastUpdate`), `apps/server/src/channel.ts:512-549` (`markDeleted`), `apps/app/src/pending-sends.ts:34-50` (`settleByFrame`)
- **Attribution:** Introduced — `clientId`, `withClientId`, and `settleByFrame` were introduced on this branch in `ab9b224` (`git log --oneline --reverse -S'settleByFrame' 16946e8..HEAD`), and the `[me, messages]` settlement effect was added in `c9c7b24`. `$BASE` (`16946e8`) had no `clientId` field (`git show 16946e8:apps/server/src/channel.ts | grep -n -A8 'private broadcastUpdate('` and `grep -n -A8 'overseers.has('`).
- **Real-world trigger:** A member opens a channel during a transient `GET /me` 500 error (socket opens and history loads, so `me` is null while `history.failing()` is false), sends a message, and before they tap `Reconnect` to retry `/me`, a moderator pins the message (or removes/deletes it while the author is an admin). The server's `updated` frame overwrites the stored copy in `messages` without `clientId`. Once `GET /me` succeeds, `settleByHistory(sends, messages, me.personId)` finds no `clientId`, and after 15 seconds the stored pinned message appears twice on screen with the duplicate marked `"Not sent"` (violating Done-when #3 and the `README.md:97` / `packages/api-types/src/index.ts:43` contract that the author's live copies carry `clientId`).

**Evidence** — `apps/server/src/channel.ts:449-457` and `540-548`:

```ts
  private broadcastUpdate(row: MessageRow): void {
    const message = toMessage(
      row,
      this.reactionsByMessage(row.church_id, row.channel_id).get(row.id) ?? [],
      this.pinsByMessage(row.church_id, row.channel_id).get(row.id),
    )
    for (const socket of this.ctx.getWebSockets()) send(socket, { type: 'updated', message })
  }
```
```ts
for (const { socket, holder } of sockets) {
  send(
    socket,
    overseers.has(holder.personId)
      ? { type: 'updated', message: marked }
      : { type: 'removed', messageId: row.id },
  )
}
```

**Failure mode** —

1. Server: `pinMessage` (`broadcastUpdate`) and `deleteMessage` (`markDeleted` for an admin) emit `{ type: 'updated', message }` with `message.clientId === undefined` even on the author's own socket. Proved by `docs/reviews/phon-75/repro/server-breaks.test.ts` (`Finding 2`).
2. App: `GET /me` returns 500 -> user sends `BODY` -> `message` echo arrives with `clientId` -> `updated` frame arrives without `clientId` -> `mergeMessages` replaces the stored message in `messages` by `id` -> `GET /me` succeeds on Reconnect -> `settleByHistory(sends, messages, me.personId)` misses the stripped `clientId` -> after 15 s, `screen.getAllByText(BODY)` has length 2 and `Not sent` is on screen. Proved by `docs/reviews/phon-75/repro/updated-frame-strips-client-id.test.tsx`.

**Recommended fix** — Attach `withClientId(..., row.client_id)` on the author's own sockets in `broadcastUpdate` and `markDeleted` (matching `post()` at `apps/server/src/channel.ts:858-865`), and let `settleByFrame` also settle on `updated` frames that carry the author's `clientId`:

```diff
--- a/apps/server/src/channel.ts
+++ b/apps/server/src/channel.ts
@@ -453,7 +453,14 @@ export class Channel extends DurableObject<Env> {
       this.reactionsByMessage(row.church_id, row.channel_id).get(row.id) ?? [],
       this.pinsByMessage(row.church_id, row.channel_id).get(row.id),
     )
-    for (const socket of this.ctx.getWebSockets()) send(socket, { type: 'updated', message })
+    const authorsCopy = withClientId(message, row.client_id)
+    for (const socket of this.ctx.getWebSockets()) {
+      const reader = (socket.deserializeAttachment() as SocketHolder).personId
+      send(socket, {
+        type: 'updated',
+        message: reader === row.author_id ? authorsCopy : message,
+      })
+    }
   }
```
```diff
--- a/apps/server/src/channel.ts
+++ b/apps/server/src/channel.ts
@@ -537,11 +544,12 @@ export class Channel extends DurableObject<Env> {
     const overseers = new Set(overseerIds)
+    const markedForAuthor = withClientId(marked, row.client_id)
     for (const { socket, holder } of sockets) {
       send(
         socket,
         overseers.has(holder.personId)
-          ? { type: 'updated', message: marked }
+          ? { type: 'updated', message: holder.personId === row.author_id ? markedForAuthor : marked }
           : { type: 'removed', messageId: row.id },
       )
     }
```
```diff
--- a/apps/app/src/pending-sends.ts
+++ b/apps/app/src/pending-sends.ts
@@ -36,11 +36,12 @@ export function settleByFrame(
   frame: ServerFrame,
   meId: string | null,
 ): readonly PendingSend[] {
-  if (frame.type === 'message' && frame.message.authorId === meId) {
+  if ((frame.type === 'message' || frame.type === 'updated') && frame.message.authorId === meId) {
     const { clientId, body } = frame.message
     if (clientId !== undefined) return pending.filter((send) => send.clientId !== clientId)
+    if (frame.type !== 'message') return pending
     const oldest = pending.find((send) => send.body === body)
     return oldest === undefined ? pending : pending.filter((send) => send !== oldest)
   }
```

```diff
--- a/apps/app/src/channel-messages.ts
+++ b/apps/app/src/channel-messages.ts
@@ -10,7 +10,12 @@ export function mergeMessages(
 ): Message[] {
   const byId = new Map(current.map((message) => [message.id, message]))
-  for (const message of incoming) byId.set(message.id, message)
+  for (const message of incoming) {
+    const existing = byId.get(message.id)
+    byId.set(
+      message.id,
+      existing?.clientId !== undefined && message.clientId === undefined
+        ? { ...message, clientId: existing.clientId }
+        : message,
+    )
+  }
   return [...byId.values()].sort((a, b) => (a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : 0))
 }
```

**Remediation brief**

- **Design intent:** Every live and historical `Message` copy delivered to its own author carries `clientId` when the send had one, and no other member ever sees another person's `clientId` (`packages/api-types/src/index.ts:41-46`, `README.md:97`). On the client, `mergeMessages` replaces a stored message by `id` whenever an `updated` frame arrives, so the server must preserve `clientId` on the author's `updated` copies and `mergeMessages` must keep an already-known `clientId` if an update arrives without one (e.g. from an older server), while `settleByFrame` also settles on `updated` frames carrying the author's `clientId`.
- **Full surface:** `apps/server/src/channel.ts:449-457` (`broadcastUpdate`), `apps/server/src/channel.ts:537-548` (`markDeleted`), `apps/app/src/pending-sends.ts:34-50` (`settleByFrame`), `apps/app/src/channel-messages.ts:7-16` (`mergeMessages`). (Also check `apps/app/app/channels/[channelId].tsx:322` if implementing Finding 1's `clearNoticeFor` on `updated` frames.)
- **Must preserve:**
  - Other sockets (`reader !== row.author_id`) must never receive `clientId` on `updated` frames (pin, unpin, or admin delete).
  - Non-overseer sockets must still receive `{ type: 'removed', messageId: row.id }` in `markDeleted`, never `updated` (`apps/server/test/deleted-messages.test.ts`).
  - Pre-client-ID fallback matching by `body` must run ONLY on `frame.type === 'message'`, never on `frame.type === 'updated'`, so pinning or deleting an older identical-text message on an older server cannot falsely settle a newer pending send.
  - `mergeMessages` still replaces every other field (`pinned`, `deleted`, `reactions`, etc.) from `incoming` and keeps send-time sort order (`apps/app/test/channel-messages.test.ts`).
  - All existing tests in `apps/server/test/send-delivery.test.ts`, `apps/server/test/deleted-messages.test.ts`, `apps/server/test/pins.test.ts`, and `apps/app/test/router/channel-send-delivery.test.tsx`.
- **Do not touch:** `apps/server/src/channel.ts:476-486` (`messagesById` for reports, Cleared in Attack 14) and `apps/server/src/channel.ts:779-795` (`postImage`, Cleared in Attack 15).
- **Proof:**
  - Server: `pnpm --dir apps/server exec vitest run --config ../../docs/reviews/phon-75/repro/vitest.config.ts --root . -t "Finding 2"`
  - App: `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs updated-frame-strips-client-id.test.tsx`
    Both fail on HEAD (`e028662`) and must pass after the fix.

### 3. Admin retrying a send deleted since receives `removed` instead of an `updated` deleted copy, erasing it from view — LOW

- **Location:** `apps/server/src/channel.ts:734-745` (`handleSend`), `apps/app/app/channels/[channelId].tsx:321-326`
- **Attribution:** Introduced — `sentBefore` and the `{ type: 'removed', messageId: sent.id, clientId: frame.clientId }` duplicate-send response were added on this branch in `ab9b224` (`git log --oneline --reverse -S'sentBefore' 16946e8..HEAD`).
- **Real-world trigger:** An admin sends a message from Phone A; the server stores it, while Phone A loses the echo (e.g. 15 s stall or before reconnect history answers) and marks it `Not sent`. Another moderator removes the message (or the admin deletes it from Phone B). When the admin taps `Send again` on Phone A, the server returns `{ type: 'removed', messageId, clientId }` instead of the admin's `updated` deleted copy. The app records `messageId` in `delivered.removed` and removes it from `messages`, hiding the deleted message from the admin for the rest of that socket opening even if history reloads. Rated LOW because it requires a narrow multi-step race for an admin's own send and causes temporary view inconsistency on one opening with no data loss.

**Evidence** — `apps/server/src/channel.ts:734-745`:

```ts
    if (frame.clientId !== null) {
      const sent = this.sentBefore(holder, frame.clientId)
      if (sent !== null) {
        send(
          ws,
          sent.deleted_at === null
            ? { type: 'message', message: this.ownCopy(sent) }
            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
        )
        return
      }
    }
```

**Failure mode** — Admin `ana` sends with `clientId: FIRST_ID` -> moderator `cara` removes it (admin receives `updated` with `deleted`) -> `ana` retries `FIRST_ID` -> server answers `{ type: 'removed', messageId, clientId: FIRST_ID }`. On the app, `onFrame` passes `removed` to `recordFrame` and `removeMessage`, removing the `Deleted` row from the admin's screen. Proved by `docs/reviews/phon-75/repro/server-breaks.test.ts` (`Finding 3`) and `docs/reviews/phon-75/repro/admin-retry-deleted-hides-message.test.tsx`.

**Recommended fix** — When `sent.deleted_at !== null`, ask `CHURCH_DIRECTORY.overseers(holder.churchId, [holder.personId])` and send `{ type: 'updated', message: this.ownCopy(sent) }` when the holder is an overseer (which carries both `deleted` and `clientId`, settled by Finding 2's `settleByFrame`), and `{ type: 'removed', messageId: sent.id, clientId: frame.clientId }` otherwise. Catch directory errors and answer `'The message was not sent. Try again.'` with `clientId`:

```diff
--- a/apps/server/src/channel.ts
+++ b/apps/server/src/channel.ts
@@ -734,13 +734,25 @@ export class Channel extends DurableObject<Env> {
     if (frame.clientId !== null) {
       const sent = this.sentBefore(holder, frame.clientId)
       if (sent !== null) {
-        send(
-          ws,
-          sent.deleted_at === null
-            ? { type: 'message', message: this.ownCopy(sent) }
-            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
-        )
+        if (sent.deleted_at === null) {
+          send(ws, { type: 'message', message: this.ownCopy(sent) })
+          return
+        }
+        let overseerIds: string[]
+        try {
+          overseerIds = await this.env.CHURCH_DIRECTORY.getByName(holder.churchId).overseers(
+            holder.churchId,
+            [holder.personId],
+          )
+        } catch (error) {
+          console.error(`A send in ${holder.channelId} of ${holder.churchId} failed`, error)
+          answer('The message was not sent. Try again.')
+          return
+        }
+        send(
+          ws,
+          overseerIds.includes(holder.personId)
+            ? { type: 'updated', message: this.ownCopy(sent) }
+            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
+        )
         return
       }
     }
```
(Note: if `overseers` fails, returning the retryable `error` frame with `clientId` avoids silently erasing a deleted message from an admin's view and leaves the message untouched in SQLite.)

**Remediation brief**

- **Design intent:** Admins (`overseers`) always see deleted/removed messages marked `Deleted` rather than having them removed from view (`apps/server/src/channel.ts:529-548` `markDeleted`, `apps/server/src/worker.ts:382` `withDeleted: opened.seesDeleted`). Duplicate-send settlement for an already-deleted message must match that visibility split.
- **Full surface:** `apps/server/src/channel.ts:734-745` (`handleSend`), `apps/app/src/pending-sends.ts:34-50` (`settleByFrame`, shared with Finding 2), and `README.md:99` / `packages/api-types/src/index.ts:159,181` (note that an admin gets `updated` with the deleted copy and `clientId`).
- **Must preserve:**
  - Non-admin authors retrying a deleted send still receive `{ type: 'removed', messageId: sent.id, clientId: frame.clientId }` (`apps/server/test/send-delivery.test.ts:207-225`, `apps/app/test/router/channel-send-delivery.test.tsx:261-271`).
  - No `@mentions` are recounted on retry.
  - Failure of the directory call logs without `frame.body` and answers with `clientId`.
- **Do not touch:** `apps/app/app/channels/[channelId].tsx:321-326` `removed` handling for non-admins (it must still remove deleted messages from regular members' screens).
- **Proof:**
  - Server: `pnpm --dir apps/server exec vitest run --config ../../docs/reviews/phon-75/repro/vitest.config.ts --root . -t "Finding 3"`
  - App (verifies the client half when an admin receives `removed` vs `updated`): `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs admin-retry-deleted-hides-message.test.tsx` (note: once the server sends `updated` instead of `removed` to admins, the end-to-end admin retry no longer delivers `removed`; keep the client safe too only if desired, or verify via the server repro + `updated` delivery in `channel-send-delivery.test.tsx`).

### 4. Duplicate `clientId` retry in `handleSend` skips `channelAccess`, echoing live reactions and pins to a removed member whose socket close failed — LOW

- **Location:** `apps/server/src/channel.ts:734-745` (`handleSend`)
- **Attribution:** Introduced — `sentBefore` early return before directory access checks was introduced on this branch in `ab9b224` (`git log --oneline --reverse -S'sentBefore' 16946e8..HEAD`).
- **Real-world trigger:** A member sends a message with `clientId` in a private channel, is later removed from the channel while the `evict` RPC fails to close their open socket (a failure mode explicitly documented in `apps/server/src/worker.ts:593` and `roster-sync.ts`: "a failed close stays pending"), and resends the old `clientId`. While a new send is denied by `postAccess`, resending the old `clientId` bypasses access checks and returns `this.ownCopy(sent)` including reactions and pins added after removal. Rated LOW because it requires a failed `evict` close on an already-open socket that is still in `this.ctx.getWebSockets()` receiving live broadcasts anyway.

**Evidence** — `apps/server/src/channel.ts:734-745`:

```ts
    if (frame.clientId !== null) {
      const sent = this.sentBefore(holder, frame.clientId)
      if (sent !== null) {
        send(
          ws,
          sent.deleted_at === null
            ? { type: 'message', message: this.ownCopy(sent) }
            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
        )
        return
      }
    }
```

**Failure mode** — `ben` sends with `clientId: FIRST_ID` in private channel `elders` -> `ana` removes `ben` from `elders` without closing `benSocket` -> `cara` reacts and pins `ben`'s message -> `ben` sends `SECOND_ID` and receives `error` -> `ben` resends `FIRST_ID` and receives `{ type: 'message', message: { ..., reactions: [{ emoji: '🔥', personIds: ['cara'] }], pinned: { ..., by: 'cara' }, clientId: FIRST_ID } }`. Proved by `docs/reviews/phon-75/repro/server-breaks.test.ts` (`Finding 4`).

**Recommended fix** — Check read-only `channelAccess` (never `postAccess`, which mutates `mention_totals` and would reject a member still allowed to read a channel that became read-only) before echoing `sentBefore`:

```diff
--- a/apps/server/src/channel.ts
+++ b/apps/server/src/channel.ts
@@ -734,6 +734,19 @@ export class Channel extends DurableObject<Env> {
     if (frame.clientId !== null) {
       const sent = this.sentBefore(holder, frame.clientId)
       if (sent !== null) {
+        let access: Awaited<ReturnType<ChurchDirectory['channelAccess']>>
+        try {
+          access = await this.env.CHURCH_DIRECTORY.getByName(holder.churchId).channelAccess(
+            { churchId: holder.churchId, personId: holder.personId },
+            holder.channelId,
+          )
+        } catch (error) {
+          console.error(`A send in ${holder.channelId} of ${holder.churchId} failed`, error)
+          answer('The message was not sent. Try again.')
+          return
+        }
+        if (access !== 'granted') {
+          answer(POST_REFUSALS.denied)
+          return
+        }
         send(
```

**Remediation brief**

- **Design intent:** `Channel.handleSend` checks `sentBefore` before `this.post` specifically so retries do not call `ChurchDirectory.postAccess` and double-count `@mentions`. Checking read-only `channelAccess` enforces removal from the channel without counting mentions and without blocking a member who still has read access (e.g. a read-only channel) from settling a message they stored earlier.
- **Full surface:** `apps/server/src/channel.ts:734-745` (`handleSend`; import `ChurchDirectory` type only if annotating, or let TypeScript infer `const access = ...`).
- **Must preserve:**
  - Retrying a stored `clientId` with `@mentions` must still count mentions exactly once (`apps/server/test/send-delivery.test.ts:163-187`).
  - A directory error during `channelAccess` logs without `frame.body` and answers `'The message was not sent. Try again.'` with `clientId`.
  - A member who still has `channelAccess === 'granted'` (including a channel whose post rules changed after the message was stored) still gets the stored echo so their pending send settles.
- **Do not touch:** `apps/server/src/church-directory.ts:614-643` (`postAccess` mention counting).
- **Proof:**
  `pnpm --dir apps/server exec vitest run --config ../../docs/reviews/phon-75/repro/vitest.config.ts --root . -t "Finding 4"`
  Fails on HEAD (`e028662`: returns `message` instead of `error`) and must pass after the fix.

### 5. Pre-client-ID server echo arriving before `GET /me` loads never settles and shows twice as `"Not sent"` — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:322`, `apps/app/app/channels/[channelId].tsx:483-486`, `apps/app/src/pending-sends.ts:57-70`
- **Attribution:** Introduced — pre-client-ID fallback settlement in `settleByFrame` was introduced in `ab9b224` and the `[me, messages]` `useEffect` calling `settleByHistory` was added in `c9c7b24`.
- **Real-world trigger:** Only during a rolling deploy where the updated app talks to an older server that echoes no `clientId` (`README.md:101`), AND `GET /me` fails transiently on channel open so the member sends a message before `GET /me` succeeds. Rated LOW because the rolling-deploy compatibility window combined with a transient `/me` 500 is narrow.

**Evidence** — `apps/app/app/channels/[channelId].tsx:483-486` and `apps/app/src/pending-sends.ts:62-69`:

```tsx
useEffect(() => {
  if (me === null) return
  setPending((sends) => settleByHistory(sends, messages, me.personId))
}, [me, messages])
```
```ts
  const stored = new Set(
    history.flatMap((message) =>
      message.authorId === meId && message.clientId !== undefined ? [message.clientId] : [],
    ),
  )
  if (stored.size === 0 || !pending.some((send) => stored.has(send.clientId))) return pending
```

**Failure mode** — `GET /me` returns 500 -> user sends `BODY` -> pre-client-ID server echoes `{ type: 'message', message: { id: 'message-1', authorId: 'person-1', body: BODY } }` with `clientId: undefined` -> `settleByFrame(sends, frame, null)` does nothing -> `GET /me` returns 200 on Reconnect -> `settleByHistory` skips messages without `clientId` -> after 15 s, `BODY` shows twice on screen with `Not sent`. Proved by `docs/reviews/phon-75/repro/legacy-server-me-after-echo.test.tsx`.

**Recommended fix** — Buffer live `message` frames received while `meId.current === null` in a ref (cleared on `useFocusEffect` cleanup/eviction) and replay `settleByFrame` over those buffered frames once `me` loads, rather than adding body-matching to `settleByHistory`:

```diff
--- a/apps/app/app/channels/[channelId].tsx
+++ b/apps/app/app/channels/[channelId].tsx
@@ -161,6 +161,7 @@ export default function ChannelScreen() {
   const [pending, setPending] = useState<readonly PendingSend[]>([])
   const meId = useRef<string | null>(null)
+  const unseenFrames = useRef<ServerFrame[]>([])
```
In `onFrame`: when `meId.current === null && frame.type === 'message'`, push `frame` to `unseenFrames.current`. In `member.apply(found)` (after setting `meId.current = found.personId`): drain `unseenFrames.current.splice(0)` and fold `settleByFrame` over them inside `setPending`. Clear `unseenFrames.current = []` on focus start, eviction, and cleanup.

**Remediation brief**

- **Design intent:** `settleByHistory` intentionally matches by `clientId` only so a pre-client-ID history read containing an older `"Amen"` never falsely settles a new unsent `"Amen"`. Live `message` frames received during the current opening while `me` has not yet loaded represent messages echoed after the send, so replaying only those live frames through `settleByFrame` once `meId` is known preserves both invariants.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:161-164` (ref), `:227` (reset on focus), `:263-269` (`member.apply`), `:321-323` (`onFrame`), `:344` (eviction), `:400` (cleanup). Import `ServerFrame` from `@phon/api-types`.
- **Must preserve:**
  - `settleByHistory` in `apps/app/src/pending-sends.ts:57-70` must continue to match by `clientId` only (no history body-matching).
  - Existing tests in `apps/app/test/router/channel-send-delivery.test.tsx` (including `me`-after-echo and pre-client-ID echo).
- **Do not touch:** `apps/app/src/pending-sends.ts:57-70` (`settleByHistory`).
- **Proof:**
  `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs legacy-server-me-after-echo.test.tsx`
  Fails on HEAD (`e028662`: 2 bubbles, `Not sent` shown) and must pass after the fix.

### 6. Synchronous `WebSocket.send` throw strands a send in `"Sending"` forever — LOW

- **Location:** `apps/app/src/api/channel-socket.ts:62-66` (`sendFrame`), `apps/app/app/channels/[channelId].tsx:509-534, 560-580`
- **Attribution:** Pre-existing, exposed — `sendFrame` had no `try/catch` around `socket.send` on `$BASE` (`git show 16946e8:apps/app/src/api/channel-socket.ts | grep -n -A6 'const sendFrame'`, lines 59-63). This branch (`ab9b224`) added optimistic `pending` state in `onSend` before calling `sendOnSocket`, which only registers the 15 s fallback timer after `socket.send` returns.
- **Real-world trigger:** No proven React Native user path — inspecting `apps/app/node_modules/react-native/Libraries/WebSocket/WebSocket.js:187-212` shows `WebSocket.prototype.send` only throws `INVALID_STATE_ERR` when `readyState === CONNECTING` (already guarded by `socket.readyState !== WebSocket.OPEN`) or on unsupported non-string types (impossible after `JSON.stringify`), and delegates strings to void `NativeWebSocketModule.send`. Capped at LOW as a manufactured throw (`WebSocket.prototype.send` patched in the repro) unless a native bridge exception can surface synchronously.

**Evidence** — `apps/app/src/api/channel-socket.ts:62-66`:

```ts
const sendFrame = (frame: ClientFrame): boolean => {
  if (socket.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify(frame))
  return true
}
```

**Failure mode** — If `socket.send` throws synchronously while `readyState === WebSocket.OPEN`, `onSend` has already queued the row in `pending` with `state: 'sending'`, then throws before `sendOnSocket` schedules the 15 s timer and before `onSend` resets `picked`, `asTeamAnnouncement`, and `asUrgent`. The row remains stuck in `"Sending"` past 20 s with no timeout, no notice, and no long-press menu actions (`messageMenuActions` returns `[]` for `'sending'`). Proved by `docs/reviews/phon-75/repro/socket-send-throw-strands-sending.test.tsx`.

**Recommended fix** — Catch synchronous `socket.send` exceptions inside `sendFrame` and return `false`, letting `sendOnSocket` mark the send `not-sent` and show `'Not connected. The message was not sent.'`:

```diff
--- a/apps/app/src/api/channel-socket.ts
+++ b/apps/app/src/api/channel-socket.ts
@@ -60,8 +60,12 @@ export function openChannelSocket(
 
   const sendFrame = (frame: ClientFrame): boolean => {
     if (socket.readyState !== WebSocket.OPEN) return false
-    socket.send(JSON.stringify(frame))
-    return true
+    try {
+      socket.send(JSON.stringify(frame))
+      return true
+    } catch {
+      return false
+    }
   }
```

**Remediation brief**

- **Design intent:** `ChannelSocket.send` / `react` / `unreact` contract (`apps/app/src/api/channel-socket.ts:30-38`) returns `boolean` indicating whether the frame went out; callers (`sendOnSocket`, `onReactionPress`) rely on a `false` return rather than an exception to mark the send `not-sent` and display a notice.
- **Full surface:** `apps/app/src/api/channel-socket.ts:62-66` (`sendFrame`, shared by `send`, `react`, and `unreact`).
- **Must preserve:**
  - `send`, `react`, and `unreact` still return `false` without throwing when `readyState !== WebSocket.OPEN`, and `true` when `socket.send` succeeds (`apps/app/test/router/channel-send-delivery.test.tsx`, `apps/app/test/router/channel-reactions.test.tsx`).
  - On `false`, `sendOnSocket` marks the pending send `not-sent` and displays `'Not connected. The message was not sent.'`, and `onSend` still resets `picked`, `asTeamAnnouncement`, and `asUrgent`.
- **Do not touch:** `apps/app/app/channels/[channelId].tsx:509-534` (`sendOnSocket` already handles `taken === false` cleanly).
- **Proof:**
  `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs socket-send-throw-strands-sending.test.tsx`
  Fails on HEAD (`e028662`: throws and leaves `"Sending"` on screen past 20 s) and must pass after the fix.

## Reviewed and Dismissed

- held: Attack 1 — Expo Router Jest navigation from `/channels/channel-1` (with a not-sent message) to `/channels/channel-2` via `router.navigate`; `channel-2` renders without channel 1's pending send.
- held: Attack 4 — Expo Router Jest rapid double-tap on `Send again` (two synchronous presses in one `act`, followed by 30 s timer advance); only one retry frame is sent and the 15 s wait marks it `Not sent`.
- held: Attack 9 — Server Vitest boundary test on `readClientFrame` (`apps/server/src/channel.ts:967,987-1002`); lengths 7, 65, `""`, `null`, emoji, and whitespace-only body with valid `clientId` are rejected with `error`, while lengths 8 and 64 are accepted and echoed.
- held: Attack 10 — Server Vitest concurrent duplicate `clientId` from two open sockets of the same author (`phone` and `tablet`) with `@mention`; `this.sending` serializes both, storing 1 message and counting 1 mention.
- held: Attack 11 — Server Vitest pre-client-ID channel migration with 2 pre-existing rows for the same author (`client_id IS NULL`), two consecutive `Channel` constructor restarts, and mixed keyed/legacy sends; all 5 messages store and read cleanly.
- held: Attack 12 — Server Vitest failure-path check when `postAccess` throws; `console.error` omits the message body, `postAccess` is called once (no blind retry), the error carries `clientId`, and the next send succeeds on the same socket.
- cleared: Attack 13 — `apps/app/app/channels/[channelId].tsx:443-444`, `onViewableItemsChanged` checks `item.delivery === undefined`, so pending send rows (`pending:<clientId>`) are never handed to `readMarker.current?.seen(rows)`.
- cleared: Attack 14 — `apps/server/src/channel.ts:476-486`, `messagesById` invokes `this.history(churchId, channelId, { withDeleted })` with `readerId` omitted (`undefined`), so `row.author_id === readerId` is always false and reports never leak `clientId`.
- cleared: Attack 15 — `apps/server/src/channel.ts:779-795`, `postImage` passes `clientId: null`, which is excluded from the partial unique index `WHERE client_id IS NOT NULL` and omitted by `withClientId`.

## Verdict

6 proven breaks: **2 MEDIUM** (merge blockers: Findings 1 and 2) and **4 LOW** (follow-ups: Findings 3, 4, 5, and 6). Not ready to merge until Findings 1 and 2 are remediated.

## Remediation — 2026-12-23

| Finding          | Commit                                                                                                 | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Comments added                                                                                      | Verify verdict                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 2 (MEDIUM)       | `9baafdf` phon#75 pre-PR review 3 finding 2: updated frames drop the author's client ID                | red→green, each red on `d117777` and green after: server `carries the ID on the author's updated copies, pinned, unpinned or deleted by an admin, and never on anyone else's` in `apps/server/test/send-delivery.test.ts` (red: pinned copy had no `clientId`); router `a send echoed and then pinned before the member is read is settled once the read lands, not shown twice as not sent` in `apps/app/test/router/channel-send-delivery.test.tsx` (red: `Received length: 2`); unit `keeps the author's client ID when the update carries none, and takes every other field from the update` in `apps/app/test/channel-messages.test.ts` and `settles the send with its client ID` in `apps/app/test/pending-sends.test.ts` (both red). `with no client ID settles no send, even one with the same text` guards the body-fallback restriction: green on the base, red with the new `frame.type !== 'message'` guard deleted. Brief proofs `vitest ... -t "Finding 2"` and `jest ... updated-frame-strips-client-id.test.tsx` pass after the fix | 0 new; 3 existing docs (`mergeMessages`, `settleByFrame`, `broadcastUpdate`) rewritten to stay true | fixed                                                                    |
| 1 (MEDIUM)       | `aabde65` phon#75 pre-PR review 3 finding 1: a send's error banner outlives the send; rework `2a19e4f` | red→green, each red on `9baafdf` and green after, in `apps/app/test/router/channel-send-delivery.test.tsx`: `a send's not-sent notice goes once Send again stores it`, `... once the send is discarded`, `... once its stored copy arrives`, and the new last assertion of `a repeated send the author deleted from another phone is settled, not shown` (red with the `removed`-frame clear taken out). `another send stored leaves the latest send's not-sent notice in place` guards client-ID matching: green on the base, red with the match reduced to "any notice with a client ID". Brief proof `jest ... send-error-banner-persists.test.tsx` passes after the fix                                                                                                                                                                                                                                                                                                                                                                         | 0                                                                                                   | fixed; rework: fixed                                                     |
| 3, 4, 5, 6 (LOW) | — deferred                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                                                                                   | outside this round: the brief scoped the pass to the two MEDIUM findings |

Suites after the round: `pnpm --filter @phon/server test` (43 files, 821 tests), `pnpm --filter @phon/app test` (329 `node --test` tests; 14 Jest suites, 82 tests), `pnpm typecheck`, `pnpm lint`, `pnpm check:private` and `pnpm check:private --range origin/main..HEAD` all pass. `apps/app/test/router/channel-errors.test.tsx`, named in finding 1's Must preserve, does not exist; `apps/app/test/channel-close.test.ts` runs in the app suite and passes.

Not covered by a test: finding 1's clears on the history read and on the late `/me` read. A send's banner they could clear is first replaced by the drop notice, or, with `/me` failing, hides the Reconnect button that would retry it. Each calls the same `withoutSendNotice` as the tested paths.

One verify agent covered both fixes (finding 2 touches the author/non-author split on the server). It found both fixed, and one introduced defect: `withoutSendNotice` was inserted between `uploadRefusal` and its doc comment. Rework `2a19e4f` moved it back, and the scoped re-verify found it fixed.

Verifier notes left for the next round, none of them a regression:

- The server test deletes as the author (`deleteMessage`); the moderator's `removeMessage` runs the same `markDeleted` code but is not exercised there.
- A non-overseer author still receives `{ type: 'removed', messageId }` with no `clientId` from `markDeleted`. A send echoed before `/me` loaded and then deleted by an admin has nothing on screen to settle against, and shows as not sent until Send again answers `removed` with the client ID. Outside this finding's intent, which named `updated` frames only.
- No router test covers a retry the server refuses again re-setting the banner, or a notice with no client ID surviving a settle. Both were checked by reading the code.
- The new export `ownClientIds` in `apps/app/src/pending-sends.ts` carries no doc comment, unlike its neighbours. It was left out under the comment gate.

### Known regressions, deferred

None.

### Rework briefs

- Finding 1 rework: put `uploadRefusal`'s doc comment back directly above `uploadRefusal`. Preserve both functions unchanged. Proof: the doc sits above `function uploadRefusal` as on `d117777`, and `pnpm --filter @phon/app typecheck` plus `channel-send-delivery.test.tsx` (16 tests) pass.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-75/pre-pr-review-2.md`:

- Pending-send reconciliation on late `/me` resolution reuses `settleByHistory(sends, messages, me.personId)` in a `useEffect` on `[me, messages]`, with `settleByHistory` returning the input `pending` reference unchanged when nothing settles.
- Every settlement router test in `apps/app/test/router/channel-send-delivery.test.tsx` asserts the visible pending row (`Sending` or `Not sent`) before the settling frame or history read, except where `/me` has not loaded and no row can show.

Added this round:

- A per-author copy on any broadcast frame (`updated` from `broadcastUpdate` and `markDeleted`) uses `withClientId(message, row.client_id)` for the socket whose holder is `row.author_id` and the plain copy for every other socket, mirroring `post()`'s `authorsCopy` loop.
- `mergeMessages` keeps a `clientId` the screen holds when the incoming copy carries none. Every other field comes from the incoming copy.
- `settleByFrame` settles on `message` or `updated` with the author's `clientId`. The body fallback for servers before client IDs runs on `message` only.
- A banner notice about one send carries that send's `clientId` in `Status`. It is cleared through the module-level `withoutSendNotice(shown, clientIds)` inside a `setStatus` updater, mirroring the `clearedOnOpen` updater on socket open. That keeps hook dependency lists unchanged, where the brief's `useCallback` helper would have joined them. The set of the member's own stored client IDs comes from `ownClientIds` in `apps/app/src/pending-sends.ts`, shared with `settleByHistory`.
