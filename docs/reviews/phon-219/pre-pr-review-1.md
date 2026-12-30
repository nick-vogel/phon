# Pre-PR review: phon#219 Notice a dead channel connection as soon as the app is back

**Branch:** `phon-219-check-on-wake` vs `origin/main` (merge-base `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0`, "Merge pull request #222 from nick-vogel/phon-220-trending-at-once")
**Reviewed at:** HEAD `a3c2e903656b5901bb656c606bacff30b53a20bd` ("phon#219 Merge main"; ticket commit `b26d221282b88ddd8b44f18f25125fd5e40d2611`, "phon#219 check the channel connection when the app comes back"), 6 files total, +343 / -19, 0 uncommitted and 0 untracked files
**Reviewed against:** [phon#219](https://github.com/nick-vogel/phon/issues/219), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/`, and the global review rules. Fresh review (`--fresh`). No separate brief or prior review for this ticket.
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon (High)) + verify pass

## What was verified and how

| Check                                           | Method                                                                                                                                                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and caller trace                        | Compared the working tree against local merge-base `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0`, traced every caller of `openChannelSocket`, `channelSocketEvents`, `socketHeartbeat`, `.send(`, `WebSocket`, and `AppState.addEventListener`, and read `apps/server/src/channel.ts` (`PING`/`PONG` auto-response and `clientId` echo paths).                     | Clean. `ChannelScreen` is the sole caller of `openChannelSocket`, `channel-socket.ts` is the sole caller of `channelSocketEvents`, and `channel-socket-events.ts` is the sole caller of `socketHeartbeat`.                   |
| App unit and router tests                       | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                                                                                  | Passed. 397 Node tests (79 suites, including 13 new tests in `apps/app/test/channel-socket-events.test.ts`) and 246 Jest router tests (28 suites, including 3 new tests in `apps/app/test/router/dead-connection.test.tsx`). |
| Type checks and lint                            | `pnpm typecheck` and `pnpm lint`                                                                                                                                                                                                                                                                                                                                | Passed. The single lint warning, unused `syncCalls` in `docs/reviews/phon-192/repro/process-async.cjs:34`, is pre-existing at the merge-base.                                                                                |
| Public repository check                         | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                                                                                  | Passed.                                                                                                                                                                                                                      |
| Server and script suites                        | Not run.                                                                                                                                                                                                                                                                                                                                                        | Branch touches only `apps/app` files; no server, shared-package, or script files changed.                                                                                                                                    |
| New tests vs base (tautology audit)             | In a scratch tree from `node scripts/scratch-tree.mjs`, restored the 4 changed source files from `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0` with no-op `sent`/`wake` stubs on `channelSocketEvents`, then ran `test/channel-socket-events.test.ts` and `test/router/dead-connection.test.tsx`.                                                                  | All 16 new tests (13 unit + 3 router) ran their assertions and failed red; all 10 pre-existing unit tests and 1 pre-existing router test stayed green.                                                                       |
| Differential no-scope-leak harness              | In the scratch tree, imported both `$BASE` and HEAD `channelSocketEvents` and ran 8 non-wake scenarios (open/frame/close, close-before-open, 20s+15s silent drop, 5 ping-pong cycles, frame quiet-timer reset, no-greeting server, phone sleep during regular ping, invalid JSON frame).                                                                        | Byte-identical event logs on all 8 scenarios, proving the regular ping and non-wake paths did not change.                                                                                                                    |
| Mutation sensitivity                            | In the scratch tree, applied 6 targeted mutations to `apps/app/src/api/socket-heartbeat.ts` (any pong clears wake, repeated wake resets deadline, non-pong frame clears wake, remove `sendWaits` deferral, remove `sendWaits` delete on answer, remove `lateMs` re-ask) plus 1 mutation to `apps/app/src/api/channel-socket.ts` (drop `events.sent(clientId)`). | Every mutation was caught: all 6 heartbeat mutations failed their dedicated unit tests, and removing `events.sent(clientId)` failed router test 3 (`keeps its 15 seconds`).                                                  |
| Adversarial edge-case probes and RN timer audit | Executed probes in the scratch tree (overlapping sends, answered error frame clearing one of two sends, send before wake, interleaved regular ping + wake #1 + wake #2, and sleep during wake check) and inspected `RCTTiming.mm` (iOS) and `JavaTimerManager.kt` (Android) in installed `react-native@0.88.1`.                                                 | All send/ping-order probes passed. Confirmed iOS uses wall-clock `NSDate` while Android `JavaTimerManager.createTimer` uses `System.nanoTime()` (`CLOCK_MONOTONIC`), surfacing Finding 1.                                    |
| Real device / Simulator check                   | Not run.                                                                                                                                                                                                                                                                                                                                                        | Not requested; `apps/app/test/router/dead-connection.test.tsx` already notes what Jest cannot observe and points to the Simulator walk.                                                                                      |

**Overall:** Returning to an open channel now pings the socket immediately, reconnects a silently dead connection within 6 seconds (5 seconds wait plus 1 second reconnect backoff), keeps healthy connections without re-reading history, refuses to let buffered frames or older pongs satisfy the check, and preserves a pending send's full 15-second wait. All 16 new tests fail red against the base and catch targeted mutations, and the differential harness confirms zero scope leak into the regular heartbeat. Only two low-severity items were found: a narrow Android deep-sleep-mid-check latency gap and a walked-past constant duplication (`answerMs = 15_000` beside `sendWaitMs`).

## Confirmed Issues

### 1. `wake()` ignores a wake timer whose deadline already passed during deep sleep — LOW

- **Location:** `apps/app/src/api/socket-heartbeat.ts:67-75, 110-112`
- **Attribution:** Introduced by `b26d221282b88ddd8b44f18f25125fd5e40d2611` ("phon#219 check the channel connection when the app comes back"); verified via `git show a3aa2a2217ffc16c98077d41fcd03e971ee73dc0:apps/app/src/api/socket-heartbeat.ts` (no `wake` or `waitForWakePong` existed at base).
- **Real-world trigger:** An Android user wakes back into an open channel whose connection is already silently dead (starting a 5-second `wakeTimer`, or a send-extended `wakeTimer` of up to 15 seconds), locks the phone before that timer fires, lets Android enter CPU deep sleep, and later unlocks back to the channel. On Android, React Native's `JavaTimerManager.createTimer` (`JavaTimerManager.kt:183`) schedules `setTimeout` against `System.nanoTime()` (`CLOCK_MONOTONIC`), which stops during deep sleep while `Date.now()` advances. (On iOS, `RCTTiming.mm:49` uses wall-clock `NSDate`, so overdue timers fire on the first frame after foregrounding.) Rated LOW because the trigger is narrow and the consequence is extra reconnect latency, not stuck state or data loss.

**Evidence** — `apps/app/src/api/socket-heartbeat.ts:67-80, 110-112`

```ts
  const waitForWakePong = (ms: number) => {
    const due = Date.now() + ms
    wakeTimer = setTimeout(() => {
      const sendLeft = Math.max(...sendWaits.values()) - Date.now()
      if (Date.now() - due > lateMs) askOnWake()
      else if (sendLeft > 0) waitForWakePong(sendLeft)
      else end()
    }, ms)
  }
...
    wake() {
      if (started && wakeTimer === undefined) askOnWake()
    },
```

**Failure mode** — When the app returns to the foreground after deep sleep past `due + lateMs` while Android's paused `wakeTimer` still has monotonic time remaining, `wake()` sees `wakeTimer !== undefined` and returns without pinging. The connection waits out the remaining paused timer (up to 5 s, or up to 15 s if extended by a send) before `Date.now() - due > lateMs` triggers `askOnWake()` and starts a fresh 5 s wait, delaying reconnect to ~10-11 s (or ~17-21 s) instead of ~6 s. Note that `apps/app/test/channel-socket-events.test.ts:251-260` masks this because Node's `t.mock.timers.setTime` advances the timer queue with wall-clock time; even there, `events.wake()` on line 255 sends no ping (`pings()` stays `1` until `tick(5000)` fires the old timer) and drops 10 s later instead of 5 s.

**Recommended fix** — Track the active wake timer's `wakeDue` timestamp and let `wake()` replace an already-stale (`Date.now() - wakeDue > lateMs`) wake timer immediately, while still ignoring repeated wakes before the deadline:

```diff
   let timer: ReturnType<typeof setTimeout> | undefined
   let wakeTimer: ReturnType<typeof setTimeout> | undefined
+  let wakeDue = 0
   // The server answers each ping with one pong, in order, so counting both tells whose pong came.
@@ -65,6 +66,7 @@
   }
   const waitForWakePong = (ms: number) => {
     const due = Date.now() + ms
+    wakeDue = due
     wakeTimer = setTimeout(() => {
       const sendLeft = Math.max(...sendWaits.values()) - Date.now()
       if (Date.now() - due > lateMs) askOnWake()
@@ -107,7 +109,10 @@
       sendWaits.set(clientId, Date.now() + sendWaitMs)
     },
     wake() {
-      if (started && wakeTimer === undefined) askOnWake()
+      if (!started) return
+      if (wakeTimer !== undefined && Date.now() - wakeDue <= lateMs) return
+      clearTimeout(wakeTimer)
+      askOnWake()
     },
     stop,
   }
```

**Remediation brief**

- **Design intent:** `socketHeartbeat` runs a 5-second wake check beside the regular 20s/15s heartbeat. Repeated `wake()` calls during a live check must never push the deadline out, whereas a check whose wall-clock deadline passed while the phone slept (`Date.now() - wakeDue > lateMs`) is stale and should re-ping immediately on foregrounding instead of waiting for a paused monotonic timer to expire.
- **Full surface:** `apps/app/src/api/socket-heartbeat.ts:45, 68-75, 110-112` and `apps/app/test/channel-socket-events.test.ts:251-260` (update the existing sleep test, which currently calls `events.wake()` on line 255 and then asserts `seen` is still `['open']` after `tick(5000)`, so it covers both: (a) overdue timer firing on its own without a second `wake()` re-asks once and drops 5 s later, and (b) `events.wake()` after `Date.now() - wakeDue > lateMs` pings immediately and drops 5 s later).
- **Must preserve:** Repeated `wake()` calls while `Date.now() - wakeDue <= lateMs` still send no extra ping and keep the original 5 s deadline; if the overdue timer already fired on resume (calling `askOnWake()` and setting a fresh `wakeDue`), a subsequent `wake()` sees `Date.now() - wakeDue <= lateMs` and sends no duplicate ping; `stop()` still sets `started = false` so `wake()` stays a no-op after close. Pinned by `apps/app/test/channel-socket-events.test.ts` and `apps/app/test/router/dead-connection.test.tsx`.
- **Do not touch:** The `pings`/`pongs`/`wakePing` counter logic and the `regular ping` (`timer`) schedule (both Dismissed below).
- **Proof:** `pnpm --filter @phon/app exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/channel-socket-events.test.ts` (asserting `pings() === 2` immediately after the post-sleep `events.wake()` and `dropped` at `tick(5000)` instead of `tick(10_000)`).

### 2. `answerMs` duplicates `sendWaitMs` as a literal `15_000` after importing `sendWaitMs` — LOW

- **Location:** `apps/app/src/api/socket-heartbeat.ts:1, 10-11`
- **Attribution:** Pre-existing, exposed by `b26d221282b88ddd8b44f18f25125fd5e40d2611` ("phon#219 check the channel connection when the app comes back"); `git show a3aa2a2217ffc16c98077d41fcd03e971ee73dc0:apps/app/src/api/socket-heartbeat.ts` had `const answerMs = 15_000` without importing `pending-sends.ts`, and this branch added `import { sendWaitMs } from '../pending-sends.ts'` on line 1 while walking past line 11 (`leave-the-code-better`).
- **Real-world trigger:** No current runtime impact because `sendWaitMs` is `15_000`. If `sendWaitMs` is changed later in `apps/app/src/pending-sends.ts:9`, `answerMs` would silently drift from its own invariant comment ("as long as a send waits (`sendWaitMs`)").

**Evidence** — `apps/app/src/api/socket-heartbeat.ts:1, 10-11`

```ts
import { sendWaitMs } from '../pending-sends.ts'
...
/** How long a ping waits before the connection is dead: as long as a send waits (`sendWaitMs`). */
const answerMs = 15_000
```

**Failure mode** — Duplicated constant in the same module that already imports its source of truth; future changes to `sendWaitMs` would not update `answerMs`.

**Recommended fix**

```diff
 /** How long a ping waits before the connection is dead: as long as a send waits (`sendWaitMs`). */
-const answerMs = 15_000
+const answerMs = sendWaitMs
```

**Remediation brief**

- **Design intent:** The regular ping's answer timeout is defined to equal `sendWaitMs` (`apps/app/src/pending-sends.ts:9`). Now that `socket-heartbeat.ts` imports `sendWaitMs`, referencing it directly removes the duplicate literal.
- **Full surface:** `apps/app/src/api/socket-heartbeat.ts:11`.
- **Must preserve:** Regular ping answer timeout stays `15_000` ms (`sendWaitMs`), pinned by `apps/app/test/channel-socket-events.test.ts` and `apps/app/test/router/dead-connection.test.tsx`.
- **Do not touch:** `quietMs`, `wakeAnswerMs`, and `lateMs`.
- **Proof:** `pnpm --filter @phon/app test && pnpm typecheck`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Regular ping closing the socket before a pending send's 15 s expires when the channel was already quiet for >18 s before `wake()`** — Pre-existing behaviour on `$BASE`; `phon#219` explicitly requires "The regular ping does not change", and `apps/app/test/channel-socket-events.test.ts:309-318` explicitly pins that pending sends never let a dead socket outlast the regular 35 s ping.
- **`pings` / `pongs` / `wakePing` counter accounting across overlapping regular pings and wake checks** — WebSocket frames over TCP are strictly FIFO, and the server (`apps/server/src/channel.ts:132, 240`) sends one greeting `pong` (excluded by `if (started) pongs += 1`) plus one auto-response `pong` per `ping` in order. Verified by Probe 9 that an interleaved regular ping's pong never satisfies a later wake check.
- **Substring check `data.includes(clientId)` in `apps/app/src/api/socket-heartbeat.ts:99`** — `ChannelScreen` generates UUIDv4 `clientId`s (`apps/app/app/channels/[channelId].tsx:690`), and `apps/server/src/channel.ts:914, 933, 1032` echoes `clientId` only to the author's own socket on `message`, `updated`, repeated-deleted `removed`, and `error` frames, so another user cannot forge or collide with a pending `clientId`.
- **`sendWaits` Map lifecycle and `Math.max(...sendWaits.values())` when empty** — `Math.max()` returns `-Infinity` (`-Infinity - Date.now() > 0` is `false`), so an empty map calls `end()` cleanly. The server echoes `clientId` on every answered send (commit `f08309f`, `phon#163`, dropped legacy no-`clientId` server fallbacks), and each `socketHeartbeat` instance is per-socket.
- **Reactions (`react`/`unreact`) not tracked in `sendWaits`** — Verified in `apps/app/src/unsent-reactions.ts` that reactions have no 15 s timer and settle via reconnect history (`settleReactions`); the issue scopes send-wait preservation to sent messages.
- **`retry()` followed by `current?.live.wake()` in `apps/app/app/channels/[channelId].tsx:445-446` during reconnect, eviction, or screen blur** — When `reconnect.now()` replaces a dropped or still-connecting retry socket, the new socket has `started === false` so `wake()` is a no-op; on eviction, `closed()` calls `heartbeat.stop()` (`started === false`); on blur, `useFocusEffect` cleanup removes the `AppState` listener and closes the socket.
- **`AppState` `'active'` listener firing on transient iOS inactive/active transitions** — Mirrors all other `AppState.addEventListener('change', ...)` listeners in the app (`_layout.tsx:77`, `index.tsx:173`, `use-admin-list.ts:58`); on a healthy socket, `wake()` sends one 4-byte `ping` answered by Durable Object auto-response without waking the DO or re-reading history.
- **Root `CLAUDE.md` and `AGENTS.md` coexist** — `CLAUDE.md` contains only `@AGENTS.md`, so both resolve to the same rules.

## Minor / nits

- `apps/app/app/channels/[channelId].tsx:440-446` — The two adjacent `if (state === 'active')` lines can be combined into one block, and the comment above line 442 mentions only retrying a wait rather than also checking an open socket on foreground.

## Test quality

Tests added: 16 (13 unit tests in `apps/app/test/channel-socket-events.test.ts` + 3 router tests in `apps/app/test/router/dead-connection.test.tsx`) · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests: 0. Every new test states a rule from `phon#219`, drives the real module or Expo Router screen, fails red against `$BASE` (with no-op `sent`/`wake` stubs for the unit suite), and catches targeted mutations of the production logic. Keep all 16 (with the sleep-case refinement noted in Finding 1 if Finding 1 is addressed).

## Before opening the PR

- **CI readiness:** `@phon/app` tests (397 Node + 246 Jest), `pnpm typecheck`, `pnpm lint`, and `pnpm check:private --range origin/main..HEAD` all passed.
- **Commit hygiene:** Working tree had 0 uncommitted changes before this review doc; commit the review doc separately with `phon#219 pre-PR review 1` if tracking reviews on the branch.
- **Likely reviewer asks:** None beyond the two optional LOW follow-ups above and the risk already documented in `phon#219` (slow healthy connections dropping after 5 s, including oversight reads).

## Verdict

Ready to open a PR with follow-ups. Zero critical, high, or medium findings; the two LOW findings (Android deep-sleep-mid-check wake timer staleness and `answerMs = sendWaitMs` deduplication) are non-blocking and can either be addressed before merge or tracked as follow-ups.
