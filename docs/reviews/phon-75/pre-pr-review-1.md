# Pre-PR review: phon#75 Tell the sender when a message is not stored, and keep its text

**Branch:** `phon-75-lost-message-notice` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `ab9b224` (phon#75 tell the sender when a message is not stored, and keep its text) + 0 files with uncommitted changes, 13 files total, +1102 / −49
**Reviewed against:** `nick-vogel/phon#75` (acceptance criteria), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                      | Method                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                              | `pnpm check:private --range origin/main..HEAD` and `pnpm check:private`                                                                                                                             | exit 0                                                                                                                                                                                                                                                                                                                                                                                   |
| Lint                                                                       | `pnpm lint` (`biome check .`)                                                                                                                                                                       | exit 0, 336 files checked (337 with `repro/me-after-echo.test.tsx`)                                                                                                                                                                                                                                                                                                                      |
| Typecheck                                                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                              | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                    |
| App test suite                                                             | `pnpm --filter @phon/app test`                                                                                                                                                                      | 326 `node --test` unit tests and 14 Jest router suites (76 tests, including all 10 in `channel-send-delivery.test.tsx`) pass                                                                                                                                                                                                                                                             |
| Server test suite                                                          | `pnpm --filter @phon/server test`                                                                                                                                                                   | 43 Vitest files (820 tests, including all 14 in `send-delivery.test.ts`) and 15 `node --test` tests pass                                                                                                                                                                                                                                                                                 |
| Script test suite (`pnpm test:scripts`)                                    | not run                                                                                                                                                                                             | branch does not touch `scripts/`                                                                                                                                                                                                                                                                                                                                                         |
| Commit metadata and public-repo rules                                      | `git log -1 --format=fuller HEAD`, em-dash grep on added diff lines                                                                                                                                 | GitHub noreply author/committer, invented test names, no em-dashes in added lines, no secrets or home paths                                                                                                                                                                                                                                                                              |
| Cloudflare DO SQLite compatibility                                         | Cloudflare docs search (`developers.cloudflare.com`) + Miniflare `workerd` execution in `send-delivery.test.ts`                                                                                     | `ALTER TABLE ADD COLUMN`, `PRAGMA table_info`, and partial unique index (`WHERE client_id IS NOT NULL`) run synchronously in the `Channel` constructor and pass under real `workerd`                                                                                                                                                                                                     |
| Whole-surface and privacy audit                                            | `git grep` across `apps/` and `packages/` for `clientId`, `client_id`, `handleSend`, `handleReaction`, `channel.history`, `postImage`, `messageMarks`, `messageMenuActions`, and channel navigation | `clientId` stays scoped to its author's own live frames and history copies (never leaked via `messagesById`, `message()`, `broadcastUpdate()`, `markDeleted()`, or other members' sockets); Expo Router mounts a fresh screen on `navigate`/`replace`/`openLink` to another `channelId` (verified in Jest); one app-side race found when `GET /me` settles after a send echo (finding 1) |
| Executed repros (Phase 5)                                                  | Jest router repro (`docs/reviews/phon-75/repro/me-after-echo.test.tsx`), Jest cross-channel navigation check, and `node --input-type=module` check on `pending-sends.ts`                            | Confirmed findings 1 and 3 by execution; disproved cross-channel `pending` leak on `navigate`/`replace`/`openLink`                                                                                                                                                                                                                                                                       |
| Base checkout oracle (`$BASE` = `16946e8`) and tautology audit (Phase 4.5) | Full base-checkout suite run not executed (`git worktree add` is disallowed for non-Claude reviewers); read `$BASE` files via `git show 16946e8:<path>` and traced all 25 new tests across 3 files  | 0 removal tests; 1 intentional compatibility test in `send-delivery.test.ts` (`a send with no client ID`); 3 tests in `channel-send-delivery.test.tsx` pass unchanged against `$BASE` for lack of precondition assertions (finding 2)                                                                                                                                                    |

**Overall:** The server implementation is solid: directory failures on sends and reactions are caught, logged without message bodies, and answered with `error` frames carrying `clientId`; idempotent replay uses a partial unique index on `(church_id, channel_id, author_id, client_id)` with an automatic `ALTER TABLE` migration for existing channels; and `clientId` is strictly restricted to its author's own copies. The app's pending-send flow, retry with the same `clientId`, discard, 15-second timeout, and reconnect history reconciliation work cleanly on the common path. Two MEDIUM issues block opening the PR: (1) if a member sends a message before `GET /me` resolves on an uncached channel open, the echo is never reconciled once `/me` arrives and the stored message stays duplicated and marked "Not sent"; and (2) three new router tests in `channel-send-delivery.test.tsx` pass green against `$BASE` because they do not assert the pending state before settlement. One LOW fallback-ordering edge case in `settleByFrame` for pre-client-ID servers was also confirmed.

## Approach decisions

- Pending-send reconciliation on late `/me` resolution reuses `settleByHistory(sends, messages, me.personId)` in a `useEffect` on `[me, messages]`, with `settleByHistory` returning the input `pending` reference unchanged when nothing settles (mirroring `apps/app/app/channels/[channelId].tsx:475-481`, which already runs post-`/me` reconciliation in a `useEffect` guarded by `if (me === null) return`).
- A settlement router test proves a transition, so it asserts the pending row (`Sending` or `Not sent`) on screen before the settling frame or history read, as `a send carries a client ID, shows as sending, and once its echo arrives shows once` already did. Proved red by stubbing the pending-send settlement to keep no sends, standing in for the base, which has none.

## Confirmed Issues

### 1. A send echoed before `GET /me` resolves is never settled once `/me` lands, leaving a stored message duplicated and marked "Not sent" — MEDIUM

- **Location:** `apps/app/app/channels/[channelId].tsx:251-258`, `apps/app/app/channels/[channelId].tsx:291`, `apps/app/app/channels/[channelId].tsx:322`, `apps/app/src/pending-sends.ts:61-72`
- **Attribution:** introduced. `git show 16946e8:apps/app/app/channels/[channelId].tsx` had no `pending` state or `meId` ref, and `git log --oneline --reverse -S'meId' 16946e8..HEAD` prints `ab9b224 phon#75 tell the sender when a message is not stored, and keep its text`.
- **Real-world trigger:** Opening a channel when `getMe()` is not yet cached (cold launch into a channel link, or right after `forgetMe()` from pull-to-refresh on `apps/app/app/index.tsx:174` or `setRole` in `apps/app/src/api/client.ts:194`) while `GET /me` fails transiently or answers slower than the WebSocket upgrade. Because `renderSend` checks only `socket?.isOpen() !== true`, the member can send before `me` resolves; the server stores and echoes the message, and once `/me` lands (or recovers on Reconnect), the stored message shows twice on screen, once stored and once marked `"Sending"` then `"Not sent"`.

**Evidence**

```ts
// apps/app/app/channels/[channelId].tsx:251-258
const member = memberReads({
  read: getMe,
  apply(found) {
    if (left) return
    meId.current = found.personId
    setMe(found)
    loadedAgain()
  },
  failed,
})
```

```ts
// apps/app/app/channels/[channelId].tsx:319-325
onFrame(frame) {
  if (left) return
  delivered = recordFrame(delivered, frame)
  setPending((sends) => settleByFrame(sends, frame, meId.current))
  if (frame.type === 'message' || frame.type === 'updated') {
    setMessages((shown) => mergeMessages(shown, [frame.message]))
```

**Failure mode** — While `me === null`, `meId.current` is `null`. When a send's live echo `{ type: 'message', message: { authorId: 'person-1', clientId } }` (or a history read containing it) arrives before `getMe()` resolves, `settleByFrame` and `settleByHistory` compare `message.authorId === meId` (`'person-1' === null`, false) and leave the entry in `pending`, while `setMessages` stores the message in `messages`. When `getMe()` then resolves (for example after tapping Reconnect, which retries `member` without re-reading an already-succeeded `history`), `member.apply` sets `meId.current` and `me` without reconciling `pending` against `messages`. The chat list renders both the stored copy and the unsettled pending copy, and after 15 seconds the pending copy flips to `"Not sent"`. Proved by running `docs/reviews/phon-75/repro/me-after-echo.test.tsx`: `expect(screen.getAllByText(BODY)).toHaveLength(1)` fails with `Received length: 2` and `"Not sent"` on screen.

**Recommended fix** — Make `settleByHistory` preserve array identity when nothing settles, and reconcile `pending` against `messages` in `ChannelScreen` whenever `me` is loaded.

```diff
--- a/apps/app/src/pending-sends.ts
+++ b/apps/app/src/pending-sends.ts
@@ -63,12 +63,14 @@ export function settleByHistory(
   history: readonly Message[],
   meId: string | null,
 ): readonly PendingSend[] {
+  if (pending.length === 0) return pending
   const stored = new Set(
     history.flatMap((message) =>
       message.authorId === meId && message.clientId !== undefined ? [message.clientId] : [],
     ),
   )
-  return stored.size === 0 ? pending : pending.filter((send) => !stored.has(send.clientId))
+  if (stored.size === 0 || !pending.some((send) => stored.has(send.clientId))) return pending
+  return pending.filter((send) => !stored.has(send.clientId))
 }
```

```diff
--- a/apps/app/app/channels/[channelId].tsx
+++ b/apps/app/app/channels/[channelId].tsx
@@ -472,6 +472,11 @@ export default function ChannelScreen() {
     rereadPeople.current?.()
   }, [messages, names, me])
 
+  useEffect(() => {
+    if (me === null) return
+    setPending((sends) => settleByHistory(sends, messages, me.personId))
+  }, [me, messages])
+
   const chatMessages = useMemo(
     () =>
       me === null
```

**Remediation brief**

- **Design intent:** `pending` holds sends not yet confirmed stored, while `messages` holds every live echo and history message received on the channel. Both `settleByFrame` and `settleByHistory` intentionally require `message.authorId === meId` so another person's message carrying the same `clientId` never settles the member's send. Because `getMe()` runs concurrently with socket frames and history reads on an uncached channel open, `messages` can receive the member's echoed/stored copy before `me` loads; reconciling `pending` against `messages` once `me` is known closes that window while preserving author-ID isolation.
- **Full surface:**
  - `apps/app/src/pending-sends.ts:61-72` (`settleByHistory` identity return when empty or no pending send matches)
  - `apps/app/app/channels/[channelId].tsx:475-482` (add `useEffect` reconciling `pending` against `messages` when `me` is non-null)
  - `apps/app/test/router/channel-send-delivery.test.tsx` (promote the repro scenario into a permanent regression test)
- **Must preserve:**
  - Keep `settleByHistory` inside `history.apply` (`apps/app/app/channels/[channelId].tsx:291`) and `settleByFrame` inside `onFrame` (`apps/app/app/channels/[channelId].tsx:322`) so settlement happens in the same render commit as `setMessages` when `me` is already loaded.
  - Preserve `message.authorId === meId` isolation so another person's message with the same `clientId` never settles the member's send (`apps/app/test/router/channel-send-delivery.test.tsx:190-202`).
  - Preserve `settleByHistory` returning the exact input `pending` reference when no pending send matches, so `useEffect` on `[me, messages]` triggers zero extra re-renders on incoming messages when `pending` is empty or unaffected.
  - All 326 `node --test` tests and 14 Jest router suites in `pnpm --filter @phon/app test` stay green.
- **Do not touch:** `apps/app/app/channels/[channelId].tsx:146` (keeping `pending` across focus changes is intentional; cross-channel navigation was verified not to reuse the component — see Reviewed and Dismissed).
- **Proof:** Run the preserved repro from the repo root:
  `pnpm --filter @phon/app exec jest --roots ../../docs/reviews/phon-75/repro . --testMatch '<rootDir>/../../docs/reviews/phon-75/repro/me-after-echo.test.tsx' --runInBand`
  It fails red on HEAD (`Expected length: 1, Received length: 2`) and must pass green after the fix.

### 2. Three new router tests in `channel-send-delivery.test.tsx` pass green against `$BASE` because they do not assert the pending state before settlement — MEDIUM

- **Location:** `apps/app/test/router/channel-send-delivery.test.tsx:173-188`, `apps/app/test/router/channel-send-delivery.test.tsx:217-226`, `apps/app/test/router/channel-send-delivery.test.tsx:228-238`
- **Attribution:** introduced. `git show 16946e8:apps/app/test/router/channel-send-delivery.test.tsx` fails (file added in `ab9b224`), and `git log --oneline --reverse -S'never shows as not sent after the reconnect' 16946e8..HEAD` prints `ab9b224 phon#75 tell the sender when a message is not stored, and keep its text`.
- **Real-world trigger:** Test-quality finding under `tests-can-go-red` (`~/.claude/rules/tests-can-go-red.md`). Each of these three tests guards a real settlement branch on HEAD, but because none asserts that the pending row actually appeared before the settling frame or reconnect history arrived, all three pass unchanged against `$BASE`'s production code (`16946e8`) where pending sends do not exist.

**Evidence**

```tsx
// apps/app/test/router/channel-send-delivery.test.tsx:173-188
test('a send the server stored, whose echo the dropped socket lost, never shows as not sent after the reconnect', async () => {
  const socket = await openChannel()
  const frame = await send(socket)

  await socket.drop()
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages: [storedCopy({ clientId: frame.clientId })], authors: [] },
  })
  socket.restore()
  await reconnect()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
  expect(screen.queryByText('Sending')).toBeNull()
})
```

```tsx
// apps/app/test/router/channel-send-delivery.test.tsx:217-238
test('an echo from a server that sends no client ID back still settles the send', async () => {
  const socket = await openChannel()
  await send(socket)

  await socket.deliver({ type: 'message', message: storedCopy() })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Sending')).toBeNull()
})

test('a repeated send the author deleted from another phone is settled, not shown', async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
  await layOutChat()

  await socket.deliver({ type: 'removed', messageId: 'message-1', clientId: frame.clientId })
  await layOutChat()

  expect(screen.queryByText(BODY)).toBeNull()
})
```

**Failure mode** — Against `$BASE` (`16946e8`, read via `git show 16946e8:apps/app/app/channels/[channelId].tsx`), `onSend` sends `{ type: 'send', body }` with no `clientId` and renders no pending bubble. Consequently:

1. In test 6 (lines 173-188), `frame.clientId` is `undefined`, `socket.drop()` renders no `"Not sent"` row, `reconnect()` loads `storedCopy({ clientId: undefined })`, and `getAllByText(BODY)` length 1 plus `queryByText('Not sent')` null and `queryByText('Sending')` null all pass.
2. In test 9 (lines 217-226), `send(socket)` renders no `"Sending"` row, `deliver(storedCopy())` renders `BODY` once, and both post-delivery assertions pass.
3. In test 10 (lines 228-238), `BODY` is never rendered before `removed`, so `queryByText(BODY)` being null after `removed` passes.

**Recommended fix** — Assert the pending state (and `frame.clientId` in test 6) before the settling event in each of the three tests.

```diff
--- a/apps/app/test/router/channel-send-delivery.test.tsx
+++ b/apps/app/test/router/channel-send-delivery.test.tsx
@@ -174,7 +174,10 @@ test('a send the server stored, whose echo the dropped socket lost, never shows
   const socket = await openChannel()
   const frame = await send(socket)
 
   await socket.drop()
+  await layOutChat()
+  expect(frame.clientId).toBeDefined()
+  expect(screen.getByText('Not sent')).toBeOnTheScreen()
   answerServer('GET', '/channels/channel-1/messages', {
     status: 200,
     body: { messages: [storedCopy({ clientId: frame.clientId })], authors: [] },
@@ -217,6 +220,7 @@ test('a send no answer comes for shows as not sent once the wait is over', async
 test('an echo from a server that sends no client ID back still settles the send', async () => {
   const socket = await openChannel()
   await send(socket)
+  expect(screen.getByText('Sending')).toBeOnTheScreen()
 
   await socket.deliver({ type: 'message', message: storedCopy() })
   await layOutChat()
@@ -230,6 +234,8 @@ test('a repeated send the author deleted from another phone is settled, not show
   const frame = await send(socket)
   await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
   await layOutChat()
+  expect(screen.getByText(BODY)).toBeOnTheScreen()
+  expect(screen.getByText('Not sent')).toBeOnTheScreen()
 
   await socket.deliver({ type: 'removed', messageId: 'message-1', clientId: frame.clientId })
   await layOutChat()
```

**Remediation brief**

- **Design intent:** Every settlement test in `channel-send-delivery.test.tsx` proves a state transition from a visible pending row (`Sending` or `Not sent`) to settled, so the test can only pass when pending-send tracking is actually active before settlement.
- **Full surface:** `apps/app/test/router/channel-send-delivery.test.tsx:177`, `:219`, and `:232`. No production code changes.
- **Must preserve:** Keep all existing post-settlement assertions in all three tests and all other 7 tests in `apps/app/test/router/channel-send-delivery.test.tsx`.
- **Do not touch:** `apps/server/test/send-delivery.test.ts:265-279` (`a send with no client ID, as an installed app sends` intentionally pins pre-existing compatibility against the new partial unique index — see Test quality).
- **Proof:** `pnpm --filter @phon/app exec jest test/router/channel-send-delivery.test.tsx` passes with the added assertions, and each of the three tests now asserts a `Sending`/`Not sent` row that does not exist in `16946e8`.

### 3. Pre-client-ID server fallback in `settleByFrame` settles an older `not-sent` row ahead of an in-flight `sending` row with the same text — LOW

- **Location:** `apps/app/src/pending-sends.ts:44-45`
- **Attribution:** introduced. `git show 16946e8:apps/app/src/pending-sends.ts` fails (file added in `ab9b224`), and `git log --oneline --reverse -S'settleByFrame' 16946e8..HEAD` prints `ab9b224 phon#75 tell the sender when a message is not stored, and keep its text`.
- **Real-world trigger:** Only when the updated app talks to an older server deployed before `phon#75` (which echoes no `clientId`), the member already has a `not-sent` pending message with text `T`, and sends a fresh message with the exact same text `T` from the composer instead of using `Send again`. Capped at LOW because the server ships ahead of the app in normal releases and requires an existing unsent duplicate with identical text.

**Evidence**

```ts
// apps/app/src/pending-sends.ts:41-46
if (frame.type === 'message' && frame.message.authorId === meId) {
  const { clientId, body } = frame.message
  if (clientId !== undefined) return pending.filter((send) => send.clientId !== clientId)
  const oldest = pending.find((send) => send.body === body)
  return oldest === undefined ? pending : pending.filter((send) => send !== oldest)
}
```

**Failure mode** — Executed with `node --input-type=module`: when `pending` holds `[{ clientId: 'old-failed', body: 'Amen', state: 'not-sent' }, { clientId: 'new-sending', body: 'Amen', state: 'sending' }]` and an echo arrives with `clientId: undefined` and `body: 'Amen'`, `pending.find((send) => send.body === body)` removes `'old-failed'` and leaves `'new-sending'` in `'sending'` until the 15-second wait expires and marks the newly stored send `'Not sent'`.

**Recommended fix** — Prefer the oldest in-flight `'sending'` entry with matching text before falling back to an older `'not-sent'` entry (so a late echo for a timed-out send still settles when nothing is `'sending'`).

```diff
--- a/apps/app/src/pending-sends.ts
+++ b/apps/app/src/pending-sends.ts
@@ -41,7 +41,9 @@ export function settleByFrame(
   if (frame.type === 'message' && frame.message.authorId === meId) {
     const { clientId, body } = frame.message
     if (clientId !== undefined) return pending.filter((send) => send.clientId !== clientId)
-    const oldest = pending.find((send) => send.body === body)
+    const oldest =
+      pending.find((send) => send.state === 'sending' && send.body === body) ??
+      pending.find((send) => send.body === body)
     return oldest === undefined ? pending : pending.filter((send) => send !== oldest)
   }
```

**Remediation brief**

- **Design intent:** When a pre-client-ID server echoes the member's message without a `clientId`, it is answering an in-flight send in arrival order, or (only if none is in flight) a timed-out send whose echo arrived late. Matching `'sending'` rows before `'not-sent'` rows keeps a prior failed duplicate from stealing the echo of a live send.
- **Full surface:** `apps/app/src/pending-sends.ts:44` and a unit test in `apps/app/test/pending-sends.test.ts`.
- **Must preserve:**
  - Settling a timed-out `'not-sent'` row when no `'sending'` row has the same text (`?? pending.find((send) => send.body === body)`).
  - Exact `clientId` matching when `frame.message.clientId !== undefined` (`apps/app/src/pending-sends.ts:43`).
  - All tests in `apps/app/test/pending-sends.test.ts` and `apps/app/test/router/channel-send-delivery.test.tsx`.
- **Do not touch:** `settleByHistory` (`apps/app/src/pending-sends.ts:61-72`), which deliberately never falls back to matching by body text because historical messages can share body text with a new unsent message.
- **Proof:** `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module -e "import assert from 'node:assert/strict'; import { settleByFrame } from './apps/app/src/pending-sends.ts'; const after = settleByFrame([{ clientId: 'old', body: 'Amen', mentions: [], teamAnnouncement: false, urgent: false, sentAt: 1, state: 'not-sent', attempt: 1 }, { clientId: 'live', body: 'Amen', mentions: [], teamAnnouncement: false, urgent: false, sentAt: 2, state: 'sending', attempt: 1 }], { type: 'message', message: { id: 'm1', churchId: 'c1', channelId: 'ch1', authorId: 'p1', body: 'Amen', sentAt: '2026-12-23T00:00:00Z', mentions: [], image: null, reactions: [] } }, 'p1'); assert.deepEqual(after.map((s) => s.clientId), ['old'])"` fails on HEAD (`['live'] !== ['old']`) and passes after the fix.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Cross-channel leak of `pending` state when navigating from `/channels/channel-1` to `/channels/channel-2` (`apps/app/app/channels/[channelId].tsx:146`) — dismissed after execution in Jest: `testRouter.navigate('/channels/channel-2')`, `testRouter.replace('/channels/channel-2')`, and `openLink('phon://channels/channel-2')` all mount a fresh `ChannelScreen` instance and never carry `channel-1`'s `pending` sends into `channel-2`.
- Whitespace-only send carrying a valid `clientId` getting an `error` frame without `clientId` (`apps/server/src/channel.ts:982-986`) — dismissed: `@kesha-antonov/react-native-chat`'s `Send.js` trims input and disables the send button when `trimmedText.length === 0` (also pinned by `apps/app/test/router/channel-composer.test.tsx:66-76`), so the app cannot send a whitespace-only body.
- Concurrent `handleSend` calls with the same `clientId` racing past `sentBefore` onto the `UNIQUE` index (`apps/server/src/channel.ts:715-734`) — dismissed: `Channel.webSocketMessage` chains every `handleSend`, `handleReaction`, and `postImage` sequentially through `this.sending`, so `sentBefore` and `INSERT INTO messages` never interleave.
- `clientId` leakage across non-author readers or secondary endpoints (`apps/server/src/channel.ts:187-212`, `:436-477`, `:525-565`, `:852-858`) — dismissed: `withClientId` is applied only for `row.author_id === readerId` in `history`, `reader === message.authorId` in `post`, and `ownCopy` in `handleSend` (after filtering by `author_id = holder.personId`); `message()`, `messagesById()`, `broadcastUpdate()`, and `markDeleted()` omit `clientId`.
- `PRAGMA table_info(messages)` and partial unique index migration on Cloudflare Durable Object SQLite (`apps/server/src/channel.ts:138-149`) — dismissed: all statements execute synchronously inside the `Channel` constructor before any request runs, existing rows receive `client_id = NULL` (excluded by `WHERE client_id IS NOT NULL`), and the migration test runs against real `workerd` in Miniflare.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `apps/server/src/channel.ts:716-722`: when an **admin** (who sees deleted messages marked as `"Deleted"`) sends a message that is stored and then deleted elsewhere, and `GET /channels/:id/messages` fails on reconnect before the admin taps `Send again`, `handleSend` answers `{ type: 'removed', messageId: sent.id, clientId }` (per spec) rather than an `updated` frame, which adds `sent.id` to `delivered.removed` and hides the deleted tombstone until the admin reopens the channel. On normal reconnects `history({ withDeleted: true, readerId })` already includes the deleted row with `clientId` and settles it first.
- `apps/app/app/channels/[channelId].tsx:322-331`: a prior send-failure banner (`"The message was not sent. Try again."`) remains visible above the composer after a subsequent `"Send again"` succeeds, matching the pre-existing notice lifecycle on the screen (`clearedOnOpen` clears only connection/load notices).
- `apps/server/test/send-delivery.test.ts`: covers `clientId` on caught directory-failure `error` frames and invalid `clientId` shapes, while `posted.access !== 'granted'` echoing `clientId` (`apps/server/src/channel.ts:740`) relies on sharing the `answer()` helper with line 737 without its own server test assertion.
- `apps/server/src/channel.ts:703-707` and `:984`: an invalid `clientId` shape returns `null` from `readClientFrame`, so raw WebSocket clients receive the generic reason `'A message needs a non-empty text body.'` even when the body was non-empty.

## Test quality

Tests added: 25 across 3 files (1 in `apps/app/test/pending-sends.test.ts`, 10 in `apps/app/test/router/channel-send-delivery.test.tsx`, 14 in `apps/server/test/send-delivery.test.ts`) · green against `$BASE` (assert nothing new): 3 tests in `apps/app/test/router/channel-send-delivery.test.tsx` (lines 173-188, 217-226, 228-238 — finding 2; strengthen by asserting the pending row before settlement), plus 1 intentional backwards-compatibility guard in `apps/server/test/send-delivery.test.ts:265-279` (`a send with no client ID, as an installed app sends`, kept to guard the new partial unique index against `NULL` collisions) · removal tests: 0 · tautology shapes found: 0 · full base-checkout execution was not run (`git worktree add` is disallowed for non-Claude reviewers; verified by inspecting `git show 16946e8:<path>`).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/app test`, and `pnpm --filter @phon/server test` all pass cleanly on HEAD.
- **Commit hygiene:** working tree had 0 uncommitted changes on `ab9b224` (`phon#75 tell the sender when a message is not stored, and keep its text`) with a GitHub noreply author/committer. This review added only `docs/reviews/phon-75/pre-pr-review-1.md` and `docs/reviews/phon-75/repro/me-after-echo.test.tsx`.
- **Likely reviewer asks:** fix the late-`/me` pending settlement race (finding 1) and strengthen the three precondition-less settlement tests (finding 2); remove or archive `docs/reviews/phon-75/repro/me-after-echo.test.tsx` once promoted into `apps/app/test/router/channel-send-delivery.test.tsx`.

## Verdict

**Not ready to open a PR.** Gate: fix **Finding 1 (MEDIUM)** and **Finding 2 (MEDIUM)** before opening the PR; **Finding 3 (LOW)** can be fixed in the same pass or deferred as a follow-up ticket.

## Remediation — 2026-12-23

| Finding    | Commit                                                                                             | Proof                                                                                                                                                                                                                                                                                                                                                    | Comments added | Verify verdict                                                           |
| ---------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------ |
| 1 (MEDIUM) | `c9c7b24` phon#75 pre-PR review 1 finding 1: a send echoed before the member is read stays pending | red→green: the repro failed on HEAD (`Received length: 2`); promoted as `a send echoed before the member is read is settled once the read lands, not shown twice as not sent` in `apps/app/test/router/channel-send-delivery.test.tsx`, red before the fix, green after (`pnpm --filter @phon/app exec jest test/router/channel-send-delivery.test.tsx`) | 0              | proved by execution                                                      |
| 2 (MEDIUM) | `75b561b` phon#75 pre-PR review 1 finding 2: three settlement tests pass without a pending send    | red→green: with every `return pending` in `apps/app/src/pending-sends.ts` stubbed to `return []` (no pending sends, as on `16946e8`), all three strengthened tests fail; with the real code the suite's 11 tests pass                                                                                                                                    | 0              | proved by execution                                                      |
| 3 (LOW)    | — deferred                                                                                         | —                                                                                                                                                                                                                                                                                                                                                        | —              | outside this round: the brief scoped the pass to the two MEDIUM findings |

Suites after the round: `pnpm --filter @phon/app test` (326 `node --test` tests, 14 Jest suites with 77 tests), `pnpm typecheck` and `pnpm lint` all pass. No verify agents ran: both fixes are MEDIUM, both proofs were executed red then green, and neither touched a shared computation core (finding 1 changes `settleByHistory` only to return its input when nothing settles).

`docs/reviews/phon-75/repro/me-after-echo.test.tsx` is kept for the next round; its scenario now lives in the suite.

### Known regressions, deferred

None.

### Rework briefs

None.
