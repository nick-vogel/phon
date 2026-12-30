# Pre-PR review: phon#212 Load the photos on screen first (adversarial)

**Branch:** `phon-212-photos-in-view-first` vs `origin/main` (merge-base `8376dd32ed523bdf29b48bb7833bb94c2f143ac8`, Merge pull request #216 from nick-vogel/phon-213-icon-imports)
**Reviewed at:** HEAD `3c3b7a428c64f4ce5a01934acee4368bdfebd903` (phon#212 Merge main) + 0 files with uncommitted changes, 9 files total, +732 / −26
**Reviewed against:** [phon#212](https://github.com/nick-vogel/phon/issues/212), `AGENTS.md`, `.claude/rules/`, global review and test rules
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                                | Method                                                                                                                                                      | Result                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                   | Checked origin, instructions, merge-base, status and changed paths. Read the screen, image client, queue and four test diffs.                               | Clean Phon checkout. Two prior review records count in the diff and were excluded from the attack.                               |
| Branch suite                         | `pnpm test` in a scratch tree of HEAD                                                                                                                       | Passed 391 app unit, 249 router, 1,013 server integration and 30 server Node tests. Jest warned that it forced a worker to exit. |
| A. Return from Alerts                | Scroll to the oldest rows, leave, finish the four running requests, add 20 photos and return.                                                               | Broke, finding 1. No first-batch photo was in a rendered row.                                                                    |
| B. Push to text                      | Enable push taps, open message 9 without a photo amid 29 photos.                                                                                            | Broke, finding 2. All four requests were outside the rendered rows.                                                              |
| C. Retry after a scroll              | Reject the tapped photo, scroll to the top, deliver a reaction and finish one download.                                                                     | Broke, finding 3. The off-screen retry went next.                                                                                |
| D. Sign-out race                     | End the session and resolve a running file in one router action.                                                                                            | Held. Four starts total.                                                                                                         |
| E. Lost session                      | Return 401 for history after a socket drop and drain the files.                                                                                             | Held. Four starts total.                                                                                                         |
| F. Eviction on reconnect             | Drop the socket, restore it, evict the member and complete all outstanding files.                                                                           | Held. Four starts total.                                                                                                         |
| G. Second destination                | Change the open route to message 5 with four slots occupied.                                                                                                | Held. Photo 5 got the first free slot.                                                                                           |
| H. Removal and live post             | Remove waiting message 26 and deliver message 31 before a slot opens.                                                                                       | Held. Photo 31 went next and 26 was never requested.                                                                             |
| I. Warm and cold files               | Mix cached PNG and GIF files with 28 uncached JPEGs in the router. Run the cache error and session cleanup tests too.                                       | Held. Only the 28 cold files downloaded.                                                                                         |
| J. Duplicate events                  | Deliver the last five messages again in reverse and repeatedly finish the most recent start.                                                                | Held. At most four files pending and all 30 requested once.                                                                      |
| K. Viewer input and repeated failure | Feed the real queue an empty list then 100 photos, a missing target, one cache hit and two failures of the same file. Pass the results to `toChatMessages`. | Held. Two later updates retried the file. All 100 URIs reached chat in order after 101 starts.                                   |
| L. Read marker and ordinary scroll   | Run `channel-photos.test.tsx` with every download held through layout, then scroll to the top and drain.                                                    | Held. A read was sent before any file arrived and photo 1 overtook 26.                                                           |

**Overall:** The queue limits concurrent work and eventually supplies the viewer. Three priority decisions conflict with #212. The preserved router tests use the real screen and list, synthetic layout and controlled file completions. Rendered rows can include extra rows beyond the viewport, so the first two tests ask only for one match anywhere in that larger set. They measure request order, not phone timings or native viewer gestures.

## Confirmed Issues

### 1. Returning from Alerts spends the first four slots on the previous scroll position — MEDIUM

- **Location:** `apps/app/src/photo-queue.ts:51,58-60,81-83,104-110`, `apps/app/app/channels/[channelId].tsx:207-213,240-254,477-485`
- **Attribution:** Introduced. The base screen at lines 542-555 requested each image without retaining visible rows. The queue file was absent. The range searches for `let shown: ReadonlySet` and `photos.start()` both identify `1880e07` (phon#212 Load the photos on screen first, a few at a time, when a channel opens).
- **Real-world trigger:** A reader scrolls back, opens Alerts while photos are loading, then comes back. The channel reopens at its newest message. This also reproduced with just one new message during the visit.

**Evidence**

```ts
onScreen(messageIds) {
  shown = new Set(messageIds)
},
stop() {
  stopped = true
  waiting = []
},
```

**Failure mode:** The screen keeps the queue across focus changes. The previous opening's visible IDs still rank ahead of the newest when fresh history arrives. With 50 messages the returned list rendered caption 50. The first requests were 12, 11, 10 and 9.

**Recommended fix:** Clear the visible IDs when the opening stops and ignore visibility reports while stopped. Keep valid reports received after start and before history. Start each opening with no inherited row preference.

**Remediation brief**

- **Design intent:** Each focus gets fresh history and opens at the newest unless a pending notification leads elsewhere. A row sighting belongs to one opening. Completed and outstanding downloads still belong to the mounted screen.
- **Full surface:** Change the queue lifecycle and selection above. Its sole screen owner starts at line 254, stops at 286, 291, 400 and 485, and reports rows at 555-558. Pin the restart in `apps/app/test/photo-queue.test.ts:115-132` and the Alerts round trip alongside `apps/app/test/router/return-to-channel.test.tsx:33-51`.
- **Must preserve:** Keep the running count, requested IDs and completed URIs across blur. Late arrivals can populate the cache. A stopped queue can start nothing. Without a new visibility report, retain newest-first progress on an ordinary opening. Keep the notification exception in findings 2 and 3.
- **Do not touch:** Session cleanup, socket reconnect and file deduplication (D-F, J).
- **Proof:** `sh docs/reviews/phon-212/repro/priority.sh -t 'returning from Alerts'` from the root. The first batch on return must include a rendered photo.

### 2. A notification for text can put every opening photo behind unrelated downloads — MEDIUM

- **Location:** `apps/app/app/channels/[channelId].tsx:555-562,599-621`, `apps/app/src/photo-queue.ts:55-60,84-105`
- **Attribution:** Introduced. The base already selected the target row at lines 593-600 but started every photo in one pass at 542-555. The bounded fallback that now fills all four slots before a row report first appears in `1880e07` (phon#212 Load the photos on screen first, a few at a time, when a channel opens), found by searching the range for `waiting.find(({ id }) => id === first)`.
- **Real-world trigger:** With `release_push_taps` enabled, a reader taps an older text notification in a busy channel with photos around it and newer photos well below it.

**Evidence**

```ts
const photo =
  waiting.find(({ id }) => id === first) ?? waiting.find(({ id }) => shown.has(id)) ?? waiting[0]
```

**Failure mode:** Message 9 has no download. Before the list reports its opening rows the queue falls through to the newest four. The tap rendered messages 9 and 10. The rendered photo IDs spanned 1 to 21 excluding 9. Requests 30, 29, 28 and 27 occupied every slot, so even the first nearby photo had to wait for a completion.

**Recommended fix:** For an older target present in history, start its own uncached photo immediately if it has one. Hold the remaining initial selection until the list reports its opening rows, then drain visible photos first. Provide a bounded fallback to newest-first when no useful report arrives. Cancel that fallback on stop or replacement and make a late callback harmless.

**Remediation brief**

- **Design intent:** The screen knows where the list will open before it knows which adjacent rows fit. Cache hits can display immediately. A text or cached target still establishes the opening position. The queue must progress even if layout never reports.
- **Full surface:** Coordinate the queue's update, row report, drain and stop at `apps/app/src/photo-queue.ts:14-24,55-76,81-110` with the screen's target and list callbacks at `apps/app/app/channels/[channelId].tsx:519-536,555-562,599-624`. The route comes through `apps/app/src/open-tapped-push.ts:37,46-53` and `apps/app/src/tapped-push.ts:47-51`. Extend `apps/app/test/router/channel-photos.test.tsx:66-73,112-116` so a text-target test can lay out before waiting for a start. Cover missing reports and cancellation in `apps/app/test/photo-queue.test.ts`.
- **Must preserve:** Keep immediate cache display, prompt normal and missing-target starts, the actual notification photo first, at most four active requests and eventual completion. Keep the read marker independent, including its separate viewability ID and the assertions in `channel-opens-at-message.test.tsx`. If the fallback fires first, later visibility must still control the next free slot.
- **Do not touch:** Push routing, the release flag, cached file naming or the read marker (G, I, L).
- **Proof:** `sh docs/reviews/phon-212/repro/priority.sh -t 'push to text'` from the root. At least one of the first four requests must belong to the opening rows.

### 3. A failed notification photo takes priority again after the reader scrolls away — MEDIUM

- **Location:** `apps/app/src/photo-queue.ts:58-60,69-71,86`, `apps/app/app/channels/[channelId].tsx:381-382,519-527,560-562`
- **Attribution:** Introduced. The base screen at 551-554 let a failed file retry on a later message change. It gave that retry no special rank. The new selection by notification ID comes from `1880e07` (phon#212 Load the photos on screen first, a few at a time, when a channel opens), the same range search as finding 2.
- **Real-world trigger:** With push taps enabled, a photo fails on a weak connection. The reader scrolls to earlier photos, then someone reacts to a message while the queue is full.

**Evidence**

```ts
photos.update(messages, messageId === ledTo ? undefined : messageId)
```

**Failure mode:** The notification photo got the first request as promised. Its rejection made it eligible again. The reaction changed the messages while the route still named that photo, so the queue promoted it again. After scrolling, photo 1 was rendered and 26 was absent, yet the next free slot went to 26 for a second time.

**Recommended fix:** Consume the special priority when the target is served from cache, joined in flight or first dispatched. Keep it pending while the target is waiting for a slot or history. An ordinary message refresh for the same destination must not rearm it. Give a new destination its own priority and clear the old one on stop.

**Remediation brief**

- **Design intent:** The opening request wins once. A later failure makes the file eligible for normal scheduling on the next message change. A retry should compete on current visibility and recency like any other waiting file.
- **Full surface:** Keep the priority state in `apps/app/src/photo-queue.ts:50-60,63-75,81-110`. The sole caller passes the target at `apps/app/app/channels/[channelId].tsx:560-562`. The route's separate scroll and return state is at 500-536. Reactions update messages at 381-382. Combine the target, scroll and failure cases from `apps/app/test/photo-queue.test.ts:64-104` and add the router sequence next to `apps/app/test/router/channel-photos.test.tsx:112-116`.
- **Must preserve:** A still-waiting target keeps priority across unrelated changes. Later taps on another message still work. A failed retry must free its slot and remain eligible on another update. The preserved test requires two attempts in total and checks the order. Keep the cancellation rules from finding 2.
- **Do not touch:** The shared file promise, read marker or retry eligibility on message updates (G, J-L).
- **Proof:** `sh docs/reviews/phon-212/repro/priority.sh -t 'after a failed'` from the root. A rendered photo must take the next slot, with the failed photo retried later.

## Reviewed and Dismissed

- held: D. Router sign-out and a file completion in the same action started no fifth request.
- held: E. A history 401 after a drop stopped further starts.
- held: F. Eviction after a reconnect stopped further starts even as all active files arrived.
- held: G. Changing the destination with a full queue sent the new target next.
- held: H. Removing a waiting row and posting a new one dropped the old request and promoted the new one.
- held: I. Warm PNG and GIF files bypassed the download queue. The cache error, fallback failure and cleanup cases passed.
- held: J. Duplicate live deliveries and out-of-order completions kept the cap and downloaded each photo once.
- held: K. Empty input, a missing target, one warm file and a repeated failure still yielded all 100 chat image URIs after updates.
- held: L. With all four downloads held the read marker advanced. Ordinary scrolling reprioritized the waiting photos.

## Verdict

Three MEDIUM merge blockers, zero CRITICAL, HIGH or LOW findings. Run `sh docs/reviews/phon-212/repro/priority.sh` from the repository root. All three tests failed on the reviewed HEAD. Require all three to pass along with the project suite.

## Remediation — 2026-12-30

| Finding    | Commit                                                                                      | Proof                                                                                           | Comments added | Verify verdict      |
| ---------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------- | ------------------- |
| 1 (MEDIUM) | `06e5efd` a channel opened again asked first for photos from the old scroll position        | red→green: `sh docs/reviews/phon-212/repro/priority.sh -t 'returning from Alerts'`, 2 new tests | 0              | proved by execution |
| 2 (MEDIUM) | `577bb16` a notification for a message without a photo put its opening photos last          | red→green: `sh docs/reviews/phon-212/repro/priority.sh -t 'push to text'`, 9 new tests          | 3              | proved by execution |
| 3 (MEDIUM) | `46d7ac8` a notification photo that failed went first again on every change of the messages | red→green: `sh docs/reviews/phon-212/repro/priority.sh -t 'after a failed'`, 4 new tests        | 1              | proved by execution |

`pnpm gate` passed all 7 checks at `46d7ac8`. No agent verified the fixes: each is MEDIUM, with a proof that ran.
Of the new tests, one for finding 2 (nothing is held for the newest or a missing message) and one for finding 3 (a
waiting photo keeps its place) passed before their fix too. They pin behaviour the briefs say to preserve.

## Approach decisions

- **`photoQueue.stop()` forgets the rows on screen**, and reports are not taken while stopped. This overturns the
  decision in `pre-pr-review-1.md` to keep them: each focus empties the list and reads the history again, so the
  channel opens at its newest and the list reports its rows again.
- **An older notification message holds the other photos until a row report names that message.** A report without it
  can come from the list before it has moved there, so it does not count.
- **The hold ends after 2 s without such a report**, through the injected `Schedule` that `channel-reconnect.ts` and
  `channel-messages.ts` use. The 2 s is a chosen limit, not a measurement on a phone. In the router tests the report
  comes at about 1.1 s of fake time, since `layOutChat` runs 1 s of frames after each layout pass, so a limit of 1 s
  would end the hold before it.
- **A notification's photo gets one turn at the front per destination.** The queue compares the destination with the
  last one, so the screen passes it on every update as before.
