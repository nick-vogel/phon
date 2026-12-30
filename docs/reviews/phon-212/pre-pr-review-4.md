# Pre-PR review: phon#212 Load the photos on screen first (adversarial)

**Branch:** `phon-212-photos-in-view-first` vs `origin/main` (merge-base `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)
**Reviewed at:** HEAD `8e216e76d3980b54f4518b751b36293bd7cd211f` (phon#212 Merge main) + 0 files with uncommitted changes, 11 files total, +1,360 / −30
**Delta under review:** Re-check of [pre-pr-review-3.md](pre-pr-review-3.md), limited to the three fixes below, 4 files, +315 / −32
**Reviewed against:** [phon#212](https://github.com/nick-vogel/phon/issues/212) and the three remediation briefs in review 3
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

| Fix       | Commit subject                                                                                                        |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| `06e5efd` | phon#212 pre-PR review 3 finding 1: a channel opened again asked first for photos from the old scroll position        |
| `577bb16` | phon#212 pre-PR review 3 finding 2: a notification for a message without a photo put its opening photos last          |
| `46d7ac8` | phon#212 pre-PR review 3 finding 3: a notification photo that failed went first again on every change of the messages |

## What was verified and how

| Check                    | Method                                                                                                                                                                           | Result                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope       | Checked origin, Phon instructions, HEAD, status and the fix subjects since review 3 was added. Read each diff.                                                                   | Clean checkout. The three commits match the closure table. The later merge left all four files unchanged.                                                                                                                                                        |
| Preserved reproductions  | Ran `sh docs/reviews/phon-212/repro/priority.sh` from the root.                                                                                                                  | All three passed on HEAD.                                                                                                                                                                                                                                        |
| Regression comparison    | Kept HEAD's tests fixed in a scratch tree. Used `git show` to supply the queue and channel screen from each fix's parent in turn, then HEAD. Ran the two suites below each time. | Of 19 queue and 9 router tests, 15 passed before fix 1, 17 before fix 2, 25 before fix 3 and all 28 on HEAD. Every passing case stayed green.                                                                                                                    |
| 1. Return from Alerts    | Scrolled to the oldest rows, left, finished the four downloads, added 20 messages and returned. Also reported rows while stopped.                                                | Held. Both tests failed before fix 1. On HEAD the first batch included a drawn photo and the queue ignored the old and stopped reports.                                                                                                                          |
| 2. Notification for text | Opened message 9 without a photo. Checked cached targets, missing reports, late callbacks, target replacement and removal.                                                       | Held. Seven queue tests and the router test failed before fix 2. A drawn photo now starts in the first four. The fallback releases the queue and a cancelled callback cannot release a later wait. Newest and missing targets started promptly on both versions. |
| 3. Retry after scrolling | Failed photo 26, scrolled away, delivered a reaction and freed a slot. Also checked a download already in progress and a target still waiting.                                   | Held. Two queue tests and the router test failed before fix 3. A drawn photo now gets the slot and photo 26 gets two attempts in total. Waiting targets retained priority on both versions.                                                                      |
| Project suite            | Ran `pnpm test` in a scratch tree of HEAD.                                                                                                                                       | Passed 403 app unit, 254 router, 1,013 server integration and 30 server Node tests. Jest again warned that it forced a worker to exit.                                                                                                                           |

The comparison ran `pnpm --dir apps/app exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/photo-queue.test.ts` and `pnpm --dir apps/app exec jest --runInBand --silent --runTestsByPath test/router/channel-photos.test.tsx` from the scratch root.

**Overall:** The queue now forgets the previous opening's rows, waits for the rows around an older notification and gives its photo priority once. The router checks measure request order against rows drawn under synthetic layout. Those rows can extend beyond a phone's viewport.

## Prior-review closure

All three MEDIUM findings are fully fixed. None are partially fixed or untouched.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. Returning from Alerts no longer gives the old scroll position priority. Downloads already in progress can still finish.
- held: 2. Opening a text notification gives a nearby photo a first-batch slot. A missing row report cannot stall the queue indefinitely.
- held: 3. A failed notification photo retries behind the photos the reader scrolled to. A new destination still gets its turn.

## Verdict

No proven break. Zero CRITICAL, HIGH, MEDIUM or LOW findings. No merge blocker from this re-check.
