# Pre-PR review: phon#214 Signed-in launch (adversarial)

**Branch:** `phon-214-launch-together` vs `origin/main` (merge-base `150c6ff6454e9868dd6bc325da79064189f30a48`, "Merge pull request #211 from nick-vogel/phon-208-reports-together")
**Reviewed at:** HEAD `e3ec49331e2e51543dc4b1c776903273890ffc49` ("phon#214 Merge main"), clean at start, 8 files total, +255 / -19
**Reviewed against:** phon#214, AGENTS.md and the repository rules
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The change covers `apps/app/app/{_layout,index}.tsx`, `apps/app/src/{early-channels,oversight-notice}.ts`, `apps/app/test/router/{reset.ts,slow-network.test.tsx,update-required-call.test.tsx}` and `docs/reviews/phon-214/pre-pr-review-1.md`. The earlier review counts in the diff only.

## What was verified and how

| Check                      | Method                                                                                                                                             | Result                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Checkout                   | Compared the loaded rules and target AGENTS.md, checked both origins, merge-base, HEAD and status                                                  | Both checkouts name nick-vogel/phon and the instructions match                                        |
| Project suite              | `pnpm test` at HEAD                                                                                                                                | Passed. 384 app unit tests, 250 router tests, 1,013 server integration tests and 30 server unit tests |
| Attribution                | Supplied the three changed runtime files that existed on the base to the app's Jest transformer from `git show`, with the same fixtures and probes | All three cases passed on base code and failed on HEAD. The base imports no early list module         |
| 1. Removed private channel | Tapped a message at launch, then removed the channel from the answer used to resolve the tap                                                       | Broke. The fallback showed both rows after the fresh answer returned one                              |
| 2. Changed role            | Promoted an adult member while the notice was on screen, after both an unseen answer and a failed check                                            | Broke. New channel was missing after acknowledgement in both cases                                    |
| 3. Session replacement     | Replaced the token directly while waiting, then returned the old notice and a late 401 for the old list                                            | Held. The new session waited for its own notice and showed its own list                               |
| 4. Valid message tap       | Changed the channel name between launch and resolution of the tap                                                                                  | Held. The route used the new name and the tapped message ID                                           |
| 5. Overlapping refreshes   | Delivered a push after the first focus took a pending list and answered the old request last                                                       | Held. Two reads, newest row stayed visible                                                            |
| 6. Empty list near expiry  | Answered the notice at 9,999 ms, then signalled a channel change                                                                                   | Held. One initial read of each resource, no text while waiting, empty state then the new row          |
| 7. Abandoned request       | Timed out the notice, acknowledged it, loaded fresh rows, then rejected the early list                                                             | Held. No unhandled rejection or loss of fresh rows                                                    |
| 8. Repeated member failure | Failed both the early read and first visible read, restored the member on a channel change                                                         | Held. The list remained usable and the next read restored New channel                                 |
| 9. Partial update refusal  | Returned 426 for the early channel request alone with the notice still pending                                                                     | Held. Only the update screen appeared                                                                 |
| 10. Sign-out and re-entry  | Ran the two-session case in `slow-network.test.tsx`                                                                                                | Held. No early list at interactive sign-in and no old rows after it                                   |
| 11. Delayed first focus    | Ran the Settings cases in `slow-network.test.tsx` at 10,000 ms, on push and on local change                                                        | Held. Each invalidated the early list                                                                 |
| 12. One-shot consumption   | Ran the return from a channel and failed-list pull cases in `slow-network.test.tsx`                                                                | Held. A second focus or pull read the server again                                                    |

**Overall:** The launch starts all three reads together and keeps church content off screen while the notice is pending. Two paths still display older answers. The router probes use the real layout and screens with the project's fake server and push delivery. They do not measure native splash frames or notification delivery on a phone.

## Confirmed Issues

### 1. A notification for a removed private channel leaves its row visible — MEDIUM

- **Location:** `apps/app/app/index.tsx:153`, `apps/app/src/open-tapped-push.ts:33-37,52-53`
- **Attribution:** Introduced. At the merge-base, `git show` on `apps/app/app/index.tsx:151` shows an unconditional channel request on first focus. The fallback already dismissed to the root. `git log -S'takeEarlyChannels()' -- apps/app/app/index.tsx` in the reviewed range identifies `fdd1373` ("phon#214 ask for the channel list while the oversight notice is checked"). The same probe passed with the base sources.
- **Real-world trigger:** With `release_push_taps` enabled, a member taps a message to launch Phon. An admin removes them from the private channel between the launch read and the tap's lookup. The server supports that change at `apps/server/src/church-directory.ts:714`. The flag defaults off at `apps/server/src/flags.ts:25`.

**Evidence**

```ts
const list = await (takeEarlyChannels() ?? getChannels())
```

```ts
const channels = subject.kind === 'message' ? (await getChannels()).channels : []
return pushDestination(subject, me, channels)
```

**Failure mode**

The fresh lookup correctly chooses `/` because the channel is absent. The root is already focused, so dismissing to it leaves the launch rows in place. After the tap finished the screen had two matching buttons, Fresh and Welcome. The fresh response contained only Fresh. The probe establishes that the row remains visible. It did not test access to messages.

**Recommended fix**

When an active message tap resolves to the list, pass its successful channel answer to the list as a refresh. Invalidate any untaken launch answer and supersede a launch read already in flight. Dropping the unused promise alone cannot change an already rendered row.

**Remediation brief**

- **Design intent:** `apps/app/src/tapped-push.ts:36-50` sends a missing channel to a list that says nothing about it. Use the same answer for that decision and the fallback screen. Keep the one-use launch optimization when no tap changes the result.
- **Full surface:** Carry the message lookup result from `apps/app/src/open-tapped-push.ts:46-53` through the active completion at lines 29-38. The existing channel change notification at `apps/app/src/api/client.ts:211-231` has two subscribers, `apps/app/src/early-channels.ts:38-40` and `apps/app/app/index.tsx:172`. Let it optionally convey the fresh result. The list can apply it through its load and badge path at `apps/app/app/index.tsx:141-169`. Preserve ordinary no-argument refreshes. If the list is unmounted, invalidate the early answer so first focus reads afresh. Extend `apps/app/test/router/tapped-push.test.tsx:150` with the cold launch case.
- **Must preserve:** Keep the stopped guard, timeout, duplicate suppression, signed-out discard and flag check. A failed or late lookup must leave navigation and the current list alone. Publish only from the active completion, never inside the timed operation. A later pull, session change or push must still win over an older lookup. Preserve the badge and pull failure handling, and avoid a third request just to rediscover the successful answer. Cover these in `tapped-push.test.tsx`, `tapped-push-cold-start.test.tsx` and `slow-network.test.tsx`.
- **Do not touch:** The destination rule and valid-message route parameters worked in check 4. Leave server grants and the release flag alone.
- **Proof:** `docs/reviews/phon-214/repro/tap.test.tsx` fails with two rows instead of one. Run from the repository root.

```sh
pnpm --dir apps/app exec jest --runInBand --roots . ../../docs/reviews/phon-214/repro --modulePaths "$PWD/apps/app/node_modules" --testMatch '**/repro/tap.test.tsx'
```

### 2. The member read before an unseen or failed notice survives acknowledgement — MEDIUM

- **Location:** `apps/app/src/oversight-notice.ts:46-54`
- **Attribution:** Introduced. The merge-base version of `apps/app/src/oversight-notice.ts:30-42` read only the notice. The first member read on this route was in `apps/app/app/index.tsx:143`, after acknowledgement. `git log -S'void getMe()' -- apps/app/src/oversight-notice.ts` in the reviewed range identifies the same `fdd1373` commit. Both variants passed on base code.
- **Real-world trigger:** An admin promotes an adult member to chat admin while the member leaves the notice open, possibly after a network failure. The change takes effect without a new session at `apps/server/src/church-directory.ts:541-576`. A chat admin may create open channels under `apps/server/src/permissions.ts:27-35`.

**Evidence**

```ts
void getMe()
askForChannelsEarly()
```

```ts
function settle(seen: boolean): void {
  if (!seen) dropEarlyChannels()
  state.set({ loaded: true, seen })
}
```

**Failure mode**

The channel read is discarded but the member promise stays cached. The member acknowledges the notice and sees Welcome without New channel even though the server now permits creation. Both a 200 with `seen: false` and a 500 reproduced it. The stale permission affects the UI. No server permission bypass was demonstrated.

**Recommended fix**

Import `forgetMe` from the existing client. In the current session's `!seen` branch of `settle`, call it alongside `dropEarlyChannels()` before publishing the notice state. Let the next screen initiate the normal member read after acknowledgement.

**Remediation brief**

- **Design intent:** A positive notice answer can reuse both launch reads. A person who has to acknowledge the notice may spend any length of time on it. Discard both speculative reads on that path so the first visible screen gets up-to-date permissions.
- **Full surface:** Change `apps/app/src/oversight-notice.ts:1,41-54` and extend the two notice variants in `apps/app/test/router/slow-network.test.tsx:175-190`. The cache and its invalidation are at `apps/app/src/api/client.ts:160-186`. The callers that depend on that cache are `apps/app/app/index.tsx:145,206`, `apps/app/app/settings.tsx:40` and `apps/app/app/new-channel.tsx:47`. No per-screen cache changes are needed.
- **Must preserve:** Keep the token checks on both notice outcomes, the positive path's one shared member read, the session reset and the delayed interactive sign-in. An old promise's rejection must never evict a newer one. If the next member read also fails, keep showing the channel list with no creation control and allow another read on refresh. Retain `slow-network.test.tsx` coverage for #98, #160 and #214.
- **Do not touch:** Keep the member timeout and retry logic that held in check 8, and the independent tap lookup that held in check 4.
- **Proof:** `docs/reviews/phon-214/repro/notice.test.tsx` fails to find New channel in both cases. Run from the repository root.

```sh
pnpm --dir apps/app exec jest --runInBand --roots . ../../docs/reviews/phon-214/repro --modulePaths "$PWD/apps/app/node_modules" --testMatch '**/repro/notice.test.tsx'
```

## Reviewed and Dismissed

- held: 3. Replaced the session during the check and delivered an obsolete success and 401. The new session stayed signed in and waited for its own notice.
- held: 4. Resolved a valid tap after a rename. The screen received the fresh name and the requested message ID.
- held: 5. Answered the early list after a push refresh. The new row survived.
- held: 6. Reused an empty response at 9,999 ms, then loaded a new row on a change.
- held: 7. Rejected an abandoned list after the notice timed out and acknowledgement succeeded. The fresh list remained.
- held: 8. Failed two successive member reads. A later successful read restored creation controls.
- held: 9. Refused only the channel request with 426. The update screen took precedence.
- held: 10. Signed out and back in behind a held notice. No rows carried over.
- held: 11. Delayed first focus until expiry, push receipt or a channel change. Each forced a new list.
- held: 12. Returned to the list and retried a failed early load. Both got fresh answers.

## Verdict

0 CRITICAL, 0 HIGH, 2 MEDIUM, 0 LOW. Findings 1 and 2 block merge. Re-run both preserved probes and the project suite after remediation.

## Remediation — 2026-12-30

| Finding    | Commit                                                           | Proof                                                                                                                                                                    | Comments added                                                                                | Verify verdict      |
| ---------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------- |
| 1 (MEDIUM) | `4bd5b11` a tap for a removed channel left its row on screen     | red→green: `repro/tap.test.tsx`, and in `tapped-push.test.tsx` the launch row drawn, the launch row still on its way, and a list opened for the first time after the tap | 1 constraint in `index.tsx` extended by two sentences, 3 one-line docs on new names in `src/` | proved by execution |
| 2 (MEDIUM) | `0b90535` the member read at the start outlived an unseen notice | red→green: both cases of `repro/notice.test.tsx`, and both notice variants in `slow-network.test.tsx`                                                                    | 0                                                                                             | proved by execution |

Two more tests for finding 1 passed before the fix and hold its limits: a list asked for after the tap wins, and a push over another screen keeps its badge. In scratch trees, removing the check for a later request failed the first, and removing the check that the list is in view failed the second. `pnpm gate` passed all 7 checks on `0b90535`. No verify agent ran, since both proofs were executed and both findings are MEDIUM.

### Known regressions, deferred

None found.

## Approach decisions

- **A tap's channel answer reaches the list through `channelsChanged(fresh)`.** It is the notification both the list and the early list already hear, so one call replaces the rows and drops an early answer no screen took.
- **An answer is handed over only while no later request for the channels was sent**, by `channelRequestCount()`. A count, not a clock, since two requests can share a millisecond.
- **A list under another screen does not take the answer.** It asks again as it comes back into view, as it did before phon#214, and a push meanwhile may have set a newer badge.
- **An unseen or failed notice drops both reads of the start**, with the client's own `forgetMe()` beside `dropEarlyChannels()`.
