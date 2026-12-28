# Pre-PR review: phon#182 re-check of the fix for review 2

**Branch:** `phon-182-push-taps` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `2df1bc7` (phon#182 pre-PR review 2 remediation) + 0 files with uncommitted changes, 33 files total, +1588 / −147. The tree was clean at the start. An untracked `docs/reviews/phon-182/repro/` appeared during the run, from another session: see "Before opening the PR".
**Re-checked doc:** `docs/reviews/phon-182/pre-pr-review-2.md` (`--recheck`)
**Scope:** the one fix commit, `0d690d9` finding 1: open the channel at its newest when the person comes back to it. The closure table names the same commit.
**Reviewed against:** `pre-pr-review-2.md`, its finding 1 and Approach decisions
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), one reader, no agents

## What was verified and how

Tests, types and lint ran in scratch clones outside the repository, on Node 26.3.0: HEAD, `449ba94` (the parent of the fix), and `22457b0` (before review 1's fixes). The privacy check ran in the worktree itself. The probes were throwaway router tests on the chat library's own list, with made-up row heights of 800 points, so they show which way the list goes and not what a phone draws.

| Check                          | Method                                                                                                                                       | Result                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Router tests                   | Jest, all 26 files at HEAD                                                                                                                   | 215 pass                                                                              |
| App Node tests                 | `node --test 'test/*.test.ts'`                                                                                                               | 336 pass                                                                              |
| App types, lint, privacy       | `tsc` for the app and `test/router`, `biome ci .`, `pnpm check:private` on the tree and on `origin/main..HEAD`                               | Pass                                                                                  |
| Finding 1's test               | `return-to-channel.test.tsx` on both sides of the fix                                                                                        | 2 of 3 fail at `449ba94`, 3 of 3 pass at HEAD                                         |
| Taps and returns after the fix | Seven probes on both sides: leave and return, a second tap from Alerts, a second tap in the open channel, a return before the message loaded | Only the returns differ, as intended, and what follows them. One case dismissed below |
| The read marker                | The same seven probes, with what each sent as read                                                                                           | Same on both sides                                                                    |
| The list while Alerts opens    | Rows drawn behind Alerts, at once and up to 2.4 seconds later, from an older message, a near-newest one and no tap                           | Same on both sides: the list does not jump                                            |
| The fix's guard                | `if (openAt.current === null)` removed, and the 92 router tests of channels, taps and returns run                                            | All pass, so no test covers it (finding 1)                                            |
| The recommended test           | Added in scratch, with the guard and without it, plus types and lint                                                                         | Passes with it, fails without it                                                      |
| Server suite, script tests     | Not run: the fix does not touch `apps/server` or `scripts/`                                                                                  | Left to CI                                                                            |
| Node 24, which CI runs         | Not run: not installed here                                                                                                                  | Left to CI                                                                            |
| iPhone, Android, Simulator     | Not run                                                                                                                                      | Left to the device walk                                                               |

**Overall:** Finding 1 is closed, and the fix broke nothing that was found. One line of the fix has no test. That is LOW and does not block the PR.

## Prior-review closure

| Finding    | Verdict | Why                                                                                                                                                                                                         |
| ---------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | Closed  | After a tap on an older message or on the newest, leaving for Alerts and coming back shows the newest message, as a channel opened without a tap does. It holds after a second tap in the open channel too. |
| Question A | Open    | Left for the walk on real phones, before the flag is turned on, as review 2 allowed.                                                                                                                        |

## Approach decisions

- **How long a tapped message decides where the list opens:** unchanged from review 2. Until the person leaves the screen, and only if the message was reached. Someone who left before it was reached still comes back to it.

## Confirmed Issues

### 1. No test covers a return to a channel whose tapped message had not loaded yet — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:508`
- **Attribution:** introduced by `0d690d9`. The code is right. Only its test is missing.
- **Real-world trigger:** someone taps a notification on a slow connection, opens Alerts before the messages arrive, and goes back.

**Evidence**

```ts
if (openAt.current === null) setLedTo(messageId)
```

**Failure mode:** none today. If a later edit drops the condition, the list opens at its newest and then moves to the tapped message. Without it, the probe sent message 24 of 0 to 29 as read, for a tap on message 5. With it, the probe sent message 12, the same as an ordinary tap. So newer messages the person never saw would be marked read, which is the failure review 1's finding 2 fixed. The 92 router tests of channels, taps and returns all pass with the condition gone.

**Recommended fix** (tried: it passes at HEAD, and fails with the condition removed, "new" in place of "old"), in `apps/app/test/router/channel-opens-at-message.test.tsx`, before the test `a later tap on another message of the open channel moves to that one`:

```tsx
test('someone who left before the message loaded still comes back to it', async () => {
  const { router, Stack } = require('expo-router')
  const held = holdServer('GET', PATH)
  await renderRouter(
    { _layout: () => <Stack />, 'channels/[channelId]': ChannelScreen, other: () => null },
    { initialUrl: '/channels/channel-1?messageId=old' },
  )
  await waitFor(() => expect(held.count).toBeGreaterThan(0))

  await act(async () => router.push('/other'))
  answerServer('GET', PATH, history)
  await act(async () => router.back())
  await loaded()

  expect(opensAt()?._id).toBe('old')
})
```

**Remediation brief**

- **Design intent:** a tap leads to its message once. `openAt` is null once the message was reached, and `ledTo` records that it was, at the moment the person leaves. A tap that was never reached keeps its opening row.
- **Full surface:** the one test file. No app code changes.
- **Must preserve:** the `Stack` layout in the test. Without a layout the router drops the first screen on the push, and the test passes with the condition gone.
- **Do not touch:** `[channelId].tsx:502-512` and `:590-591`.
- **Proof:** `pnpm --filter @phon/app exec jest test/router/channel-opens-at-message.test.tsx`: 8 pass. Remove the condition, and the new test fails.

## Needs Further Investigation

### A. Whether coming back to a channel marks its newest message read [outside re-check]

In the probes, a channel left for Alerts and opened again showed its newest message but sent no read marker for it. This is not from the fix: a channel opened without a tap does the same at HEAD, at `449ba94` and at `22457b0`. Only one row was drawn after the return, so it may be the test's made-up layout and not the app. **To settle it:** on the device walk, open a channel, open Alerts, have someone send a message, go back, and check that the channel is no longer unread in the list.

## Reviewed and Dismissed

- A second tap naming the same message, after the person came back to the channel, leaves the list at its newest: true, and not a regression. Before the fix a second tap did not move the list either: it was still at the message because of the bug. The server sends one push per device for a message, and the app already drops a tap the phone hands over twice. From another screen, the second tap opens the message as before.
- The list jumps to its end while Alerts slides over it, since leaving clears the opening row: not seen. The rows drawn are the same on both sides.
- A tap on another message, after a return, is held back by the remembered one: no. The list moves to each tapped message in turn.

## Minor / nits

None.

## Test quality

The fix adds one file with three cases. Two fail without the fix. The third, a channel opened without a tap, passes on both sides and is the control. The gap is finding 1.

## Before opening the PR

- **CI readiness:** green here on Node 26. CI runs Node 24.
- **Commit hygiene:** commit this doc. The untracked `docs/reviews/phon-182/repro/` (four tests and a Jest config) is not this review's: it was not reviewed or changed. The session that made it decides whether it is committed.
- **Likely reviewer asks:** on the device walk, tap a notification, open Alerts, go back.

## Verdict

**Ready to open a PR.** Finding 1 is a missing test and can go in as a follow-up. Review 2's question A and question A above wait for the device walk, before the flag is turned on.

## Remediation

| Finding    | Commit    | What changed                                                     |
| ---------- | --------- | ---------------------------------------------------------------- |
| 1          | `9469873` | The recommended test is in. It fails with the condition removed. |
| Question A | none      | Left for the walk on real phones, before the flag is turned on.  |
