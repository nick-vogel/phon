# Pre-PR review: phon#219 Check the channel on wake (adversarial)

**Branch:** `phon-219-check-on-wake` vs `origin/main` (merge-base `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)  
**Reviewed at:** HEAD `e5cac565efded283cd42f9f53d3e8dffac23295e` (phon#219 pre-PR review 1), clean worktree, 7 files total, +498 / −19  
**Reviewed against:** [phon#219](https://github.com/nick-vogel/phon/issues/219), AGENTS.md, testing, public-repository, waiting, tests-can-go-red, whole-surface-of-a-change and test-every-fallback-path  
**Date:** 2026-12-30  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                                          | Method                                                                                                                                                             | Result                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                             | Checked origin, repo instructions, issue, merge base, HEAD and status. Traced the screen through the socket to heartbeat and back to pending sends and reconnects. | Phon, clean. The seven files include the previous review record, excluded from the attack.                                                      |
| Branch tests                                   | Ran `pnpm test` in the repository's scratch tree of HEAD.                                                                                                          | Passed. App had 397 Node tests and 246 router tests. Server had 1,013 Vitest and 30 Node tests. Jest warned that a worker needed a forced exit. |
| Attribution                                    | Compared the base sources and searched the range with `git log -S`. Repeated the overlapping send on the base with the new wake ping expectation removed.          | Base also showed the early failure in #3. It had no wake check.                                                                                 |
| 1. Sleep through the wake check                | Advance the date 60 seconds, wake, deliver the old answer, then run overdue timers.                                                                                | Broke. No drop five seconds later.                                                                                                              |
| 2. Send before the first regular ping          | On the real router screen, send immediately after waking a silent socket. Inspect connections and the row at six seconds.                                          | Broke. One connection, still sending.                                                                                                           |
| 3. Send when a regular ping is already pending | Repeat 12 seconds into the regular ping's 15-second wait.                                                                                                          | Broke. Two connections, already marked not sent.                                                                                                |
| 4. Just-in-time answer                         | Answer at 4,999 ms, advance another 19,999 ms and then 1 ms.                                                                                                       | Held. The next regular ping came at 20 seconds.                                                                                                 |
| 5. Old regular answer and queued frame         | Deliver the earlier regular pong and a removal frame after wake.                                                                                                   | Held. Frame forwarded, one drop at five seconds.                                                                                                |
| 6. Reverse the order in #1                     | Run overdue timers before delivering the queued pong.                                                                                                              | Held. The new check timed out once.                                                                                                             |
| 7. Platform closure                            | Deliver close code 1006 at 4,999 ms, wake and advance a minute.                                                                                                    | Held. One platform drop and no second ping.                                                                                                     |
| 8. Repeated returns                            | Wake every 250 ms for five seconds, then deliver a late answer and close.                                                                                          | Held. One drop at the first deadline.                                                                                                           |
| 9. No greeting                                 | Send null, empty and malformed input, record a send, wake and advance a minute.                                                                                    | Held. No ping or drop.                                                                                                                          |
| 10. Regular ping just after wake               | Wake at 19,999 ms, advance 1 ms, answer both pings and wait 15 seconds.                                                                                            | Held. Two pings and no drop.                                                                                                                    |
| 11. Refused send                               | Deliver a matching error while the wake ping goes unanswered.                                                                                                      | Held. Error forwarded and drop at five seconds.                                                                                                 |
| 12. Healthy channel                            | Ran the router test at `apps/app/test/router/dead-connection.test.tsx:104` with three returns.                                                                     | Held. One connection, no extra history reads.                                                                                                   |

**Overall:** A queued answer can cancel the check after a second sleep. The two send cases show why the reconnect and message deadlines need separate ownership. The tests control clocks, event order and socket delivery. They do not measure how often a phone delivers these sequences.

## Confirmed Issues

### 1. A reply from before sleep can cancel the check after the next return — MEDIUM

- **Location:** `apps/app/src/api/socket-heartbeat.ts:74-86,89-97,110-112`
- **Attribution:** Introduced. `git show origin/main:apps/app/src/api/socket-heartbeat.ts` lines 38-44 only restart the quiet timer. `git log -S 'wakeTimer === undefined'` on this file first finds `b26d221` (phon#219 check the channel connection when the app comes back).
- **Real-world trigger:** A member opens the app briefly, locks the phone again before the reply reaches the app, then changes networks. The next foreground event and the buffered reply run before the suspended timeout.

**Evidence**

```ts
if (Date.now() - due > lateMs) askOnWake()
if (pongs >= wakePing) {
  clearTimeout(wakeTimer)
  wakeTimer = undefined
}
```

**Failure mode**  
The second wake sees a timer and sends nothing. The old pong still matches the first probe and cancels the only callback that would notice it was overdue. The test receives no drop after five seconds. The regular quiet period starts again, leaving missed messages hidden. Running the timer first passed in check 6.

**Recommended fix**  
Store the current wake deadline alongside its timer. On foreground, replace a check that is already beyond the existing lateness tolerance before the next reply can run. Cancel the old callback and advance the expected ping number. Share this transition with the late timer path. Keep the original deadline for ordinary repeated returns. Clear the deadline on success and stop.

**Remediation brief**

- **Design intent:** A suspended wait cannot establish liveness on return. Count answers in order, excluding the greeting, so an old answer cannot satisfy a replacement probe.
- **Full surface:** `apps/app/app/channels/[channelId].tsx:442-446` calls `apps/app/src/api/channel-socket.ts:100-102` and `apps/app/src/api/channel-socket-events.ts:57-60,69-72`. Change the deadline and cleanup in `apps/app/src/api/socket-heartbeat.ts:45-60,74-96,110-113`. Extend `apps/app/test/channel-socket-events.test.ts:240-261` with both event orders.
- **Must preserve:** Keep the greeting guard, the regular ping, the first deadline during repeated returns and one close only. When the replacement also gets no answer, report one drop and let `apps/app/src/channel-reconnect.ts:55-64` retry. Exercise a healthy replacement with both answers as well. Keep the channel-socket-events and dead-connection suites green.
- **Do not touch:** The server protocol or normal quiet interval. Checks 4, 5, 9 and 10 passed.
- **Proof:** `node --test docs/reviews/phon-219/repro/queued-pong.mjs` expects one drop and received none.

### 2. Sending during the check delays recovery of a silent channel — MEDIUM

- **Location:** `apps/app/src/api/socket-heartbeat.ts:74-81,107-109`
- **Attribution:** Introduced. The base heartbeat at lines 30-44 has no send-dependent timeout. `git log -S 'waitForWakePong(sendLeft)'` on the heartbeat first finds `b26d221` (phon#219 check the channel connection when the app comes back).
- **Real-world trigger:** A member returns to a channel after switching networks and sends a message right away. The app still considers the silent socket open.

**Evidence**

```ts
const sendLeft = Math.max(...sendWaits.values()) - Date.now()
if (Date.now() - due > lateMs) askOnWake()
else if (sendLeft > 0) waitForWakePong(sendLeft)
else end()
```

**Failure mode**  
At six seconds the router recorded only the original upgrade. The message still showed Sending. The branch's own event test at lines 288-298 sends two seconds after waking and explicitly waits until second 17 to drop. The reconnect then has its own one-second wait. The ticket gives the message 15 seconds and the channel about six seconds to reconnect. It specifies no extension for an unanswered send.

**Recommended fix**  
End the unanswered wake check at five seconds even with a send in flight. Implement #3 with this change so the screen can keep the delivery deadline across a reconnect. Remove the heartbeat's send-dependent rescheduling and raw frame substring matching once the screen owns the wait. Replace the test requiring a delayed socket close with one asserting timely recovery and a still-pending message together.

**Remediation brief**

- **Design intent:** The channel needs a new connection to catch up. The message can remain pending on screen until its own deadline, an explicit refusal, a stored copy in history or an echo. No automatic resend is needed.
- **Full surface:** `apps/app/src/api/socket-heartbeat.ts:1,21-22,38-40,50-51,74-81,98-109` owns the extra wait. Its only send plumbing runs through `apps/app/src/api/channel-socket.ts:83-92` and `apps/app/src/api/channel-socket-events.ts:10-13,69-70`. Coordinate those changes with #3. Update `apps/app/test/channel-socket-events.test.ts:288-318` and `apps/app/test/router/dead-connection.test.tsx:88-102,120-140`.
- **Must preserve:** Keep send acceptance, client IDs, the existing retry delay, the sleep guard from #1 and the regular heartbeat. Keep both six-second recovery and the full delivery wait visible in the router test. If the replacement upgrade or history read fails, retry as before and let the original attempt timer expire. A later stored copy must still settle it. Cover this in dead-connection and channel-send-delivery.
- **Do not touch:** Explicit server refusals or successful history reads on a healthy socket. Checks 11 and 12 passed.
- **Proof:** `sh docs/reviews/phon-219/repro/run-send-deadline.sh` runs `repro/send-deadline.test.tsx` in a disposable scratch tree. The row with the regular ping outstanding set to false expected two connections at six seconds and got one.

### 3. The regular timeout can mark a message not sent during its first six seconds — MEDIUM

- **Location:** `apps/app/src/api/socket-heartbeat.ts:62-72`, `apps/app/src/api/channel-socket-events.ts:41-46`, `apps/app/app/channels/[channelId].tsx:406-415`
- **Attribution:** Pre-existing, exposed. On the base the heartbeat already calls `dead()` at line 35 and the screen marks all sends failed at line 408. The overlapping router case also failed on the base without the new ping assertion. `git log -S 'current?.live.wake()'` first finds `b26d221` (phon#219 check the channel connection when the app comes back). The new check promises a full send wait on this path, but only its own timeout observes the send.
- **Real-world trigger:** The regular ping has gone unanswered for 12 seconds when the member returns and sends. The regular timer has about three seconds left.

**Evidence**

```ts
if (Date.now() - due > lateMs) ask()
else end()
```

```ts
setPending((sends) => notSent(sends))
```

**Failure mode**  
The regular timer wins, closes the socket and cancels the wake timer. The screen treats every pending send as failed. At six seconds the router saw two upgrades and the row already showed Not sent. Its 15-second timer had not expired.

**Recommended fix**  
Keep both socket timeouts independent of delivery. Identify attempts accepted during an active wake check and protect those attempts from the blanket failure on a heartbeat drop, whichever timer wins. Keep that protection across unsuccessful reconnects until settlement or the existing attempt timeout. Scope it by client ID and attempt so it cannot transfer to a retry. Keep normal platform drop behavior outside that path.

**Remediation brief**

- **Design intent:** A heartbeat timeout decides when to replace the socket. The screen already has a per-attempt clock and reconciles stored messages on reconnect. A protected attempt must remain eligible for both settlement and timeout.
- **Full surface:** Capture wake state before cleanup in `apps/app/src/api/socket-heartbeat.ts:56-72,83-96,107-112`. Carry the relevant state through `apps/app/src/api/channel-socket-events.ts:36-46,69-75` and `apps/app/src/api/channel-socket.ts:7-16,28-46,83-92`. The only screen consumer is `apps/app/app/channels/[channelId].tsx:329-333,359-363,380-415,626-655,691-701,713-724`. Keep settlement and attempt matching aligned with `apps/app/src/pending-sends.ts:35-65,82-104`. Test both rows in `apps/app/test/router/dead-connection.test.tsx:120-140` and keep the earlier regular close in `apps/app/test/channel-socket-events.test.ts:227-238`.
- **Must preserve:** The regular timeout still closes once on schedule. Explicit refusals, ordinary platform drops, eviction, leaving the channel, retry IDs, successful history reconciliation and stale-attempt protection still work. If the next connection fails too, the protected send still times out on its original clock. Exercise those paths in channel-send-delivery, channel-socket-events and dead-connection.
- **Do not touch:** The regular ping cadence, retry backoff or native close code handling. Checks 4, 7 and 10 passed.
- **Proof:** `sh docs/reviews/phon-219/repro/run-send-deadline.sh` runs `repro/send-deadline.test.tsx`. The row with the regular ping outstanding set to true got a failed row instead of a sending row at six seconds. Both rows must pass together.

## Reviewed and Dismissed

- held: 4. A reply at 4,999 ms kept the socket and restarted the normal quiet period.
- held: 5. A regular pong and a queued frame did not clear the later wake check.
- held: 6. When the overdue timer ran first, the old answer could not satisfy the replacement probe.
- held: 7. A platform close during the check stopped both timers and preserved its code.
- held: 8. Twenty returns in five seconds did not postpone the first deadline or duplicate the drop.
- held: 9. A server that never greeted the socket received no probe despite invalid input and a send.
- held: 10. Both answers kept the socket open when the wake ping came first.
- held: 11. A matching send refusal reached the caller and left the unanswered wake check running.
- held: 12. Three healthy returns kept the original connection without another history request.

## Verdict

Three MEDIUM merge blockers, zero CRITICAL, HIGH or LOW. Fix #1 and resolve #2 and #3 together before merge. Both preserved commands must pass. Nick owns the merge under the ticket's risk decision.

## Remediation — 2026-12-30

Fixed in the order 1, 3, 2: the check could end on time only once the screen kept each message's wait.

| Finding    | Commit                                                                               | Proof                                                                                                                                                        | Comments added                                                                | Verify verdict      |
| ---------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------- |
| 1 (MEDIUM) | `b1a98d5` an answer from before a sleep could end the check after it                 | red→green: `node --test docs/reviews/phon-219/repro/queued-pong.mjs` and `apps/app/test/channel-socket-events.test.ts`                                       | 0, one interface comment corrected                                            | proved by execution |
| 3 (MEDIUM) | `4282d44` the regular timeout could mark a message not sent in its first six seconds | red→green: `sh docs/reviews/phon-219/repro/run-send-deadline.sh`, the row with the regular ping waiting, and `apps/app/test/router/dead-connection.test.tsx` | 4: the new field, the new function, the new handler argument, one test helper | proved by execution |
| 2 (MEDIUM) | `4f46405` sending during the check held back the reconnect of a silent channel       | red→green: `sh docs/reviews/phon-219/repro/run-send-deadline.sh`, both rows, and `apps/app/test/router/dead-connection.test.tsx`                             | 0                                                                             | proved by execution |

## Approach decisions

- The deadline of the check on return is kept beside its timer, and a return that finds it passed by more than `lateMs` replaces the check. It mirrors the late timer in the same file, which already asked again.
- The heartbeat decides only when a connection is dead. The screen owns each message's wait, on the per-attempt timer that `notSent` already matched.
- On a drop during that check, whichever ping gave up, every message still waiting keeps the wait of its current attempt (`socketDropped`). This includes one sent just before the return, which the brief does not name: the wait that finding 2 removes covered it, so leaving it out would mark it not sent early. A platform close and a drop outside the check still mark every message without a kept wait as not sent.
