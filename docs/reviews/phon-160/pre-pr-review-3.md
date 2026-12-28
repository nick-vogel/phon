# Pre-PR review: phon#160 give sign out a time limit (adversarial)

**Branch:** `phon-160-sign-out-limit` vs `origin/main` (merge-base `72771be1309be225fd8f170509689107723b1c51`, `Merge pull request #166 from nick-vogel/phon-159-speak-status-lines`)
**Reviewed at:** HEAD `ec757eef0896f68809f7fc252aa53e9b49ae969c` (`phon#160 pre-PR review 2`), clean working tree, 10 files total, +753 / -27
**Reviewed against:** [phon#160](https://github.com/nick-vogel/phon/issues/160), `AGENTS.md`, `testing`, `public-repository` and the review rules
**Date:** 2026-12-28
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The app changes are `apps/app/app/settings.tsx` (+9/-4), `apps/app/src/api/client.ts` (+34/-14), `apps/app/src/api/time-limit.ts` (+18), `apps/app/src/sign-out.ts` (+43), and the router tests `channel-notices.test.tsx` (+22) and `slow-network.test.tsx` (+240/-9). The other four files in the branch totals are earlier review records and repros under `docs/reviews/phon-160/` (+387). They are outside the app review.

## What was verified and how

| Check                                  | Method                                                                                                                                                  | Result                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Checkout and base                      | Checked origin, Phon instructions, branch ancestry, status and commit objects                                                                           | Correct repo, clean start, no merged project branch                                                             |
| Project tests                          | `pnpm test`                                                                                                                                             | Passed. App 360 unit and 178 router tests, server 961 worker and 16 unit tests. Jest forced one worker to exit. |
| Worker warning                         | `pnpm --dir apps/app exec jest --runInBand --detectOpenHandles --runTestsByPath test/router/slow-network.test.tsx test/router/channel-notices.test.tsx` | 38 passed, no open handle reported in these two suites                                                          |
| A1. Sign out with both waits stuck     | Held the push read and ignored abort on the POST. Checked 1,999, 2,000, 9,999 and 10,000 ms                                                             | Held. One bodyless POST at two seconds, local sign out and abort at ten                                         |
| A2. Two immediate failures             | Rejected the push read and the fallback POST                                                                                                            | Held. One attempt without a body, phone signed out                                                              |
| A3. Late success                       | Returned the device value at 1,999 ms and answered the POST at 9,999 ms                                                                                 | Held. Correct payload, signed out, no later abort                                                               |
| A4. Competing confirmations            | Ran the Settings cancellation, double-confirm and reopen cases in `slow-network.test.tsx:510-563`                                                       | Held. Busy and disabled when running, one POST                                                                  |
| A5. Sign out during a change of screen | Ran the signed-out screen and replacement sign-in cases in `slow-network.test.tsx:499-508,592-624`                                                      | Held. Timeout reached sign-in. A later sign-in could sign out independently                                     |
| A6. Body making progress               | Ran the preserved test at HEAD and with the merge-base client loaded from a temporary directory                                                         | Broke at HEAD for both callers. Passed on base                                                                  |
| A7. Body stops after one byte          | Started 25 reads together, sent one byte and held the stream open                                                                                       | Held. One request, abort and 25 rejections at ten seconds, successful second request                            |
| A8. Old timeout after invalidation     | Invalidated the read after five seconds and started another before the old timer fired                                                                  | Held. Replacement stayed shared and loaded                                                                      |
| A9. Malformed JSON                     | Returned an incomplete JSON document followed by a valid member                                                                                         | Held. Immediate rejection and fresh request                                                                     |
| A10. Unrelated slow work               | Held the image POST and channel list for 20 seconds alongside a stalled member read                                                                     | Held. Upload and list both completed                                                                            |
| A11. Readers recover                   | Ran `slow-network.test.tsx:629-675` and `channel-notices.test.tsx:280-300` with stale answers, navigation and reconnect                                 | Held. One shared read, fresh retry, no stale overwrite or automatic retry loop                                  |

**Overall:** Sign out stayed within its budget in the tested cases. The member read also stops at ten seconds when the server is actively sending data. Fix the member timer before merge. These are client and router tests with simulated timing. They do not measure a phone's network or screen reader.

## Confirmed Issues

### 1. A member response still arriving at ten seconds fails for every waiting screen — MEDIUM

- **Location:** `apps/app/src/api/client.ts:139-140,160-166` and `apps/app/src/api/time-limit.ts:24,31-47`
- **Attribution:** Introduced. `git show 72771be:apps/app/src/api/client.ts` at lines 150-158 shares the ordinary GET. `git log --reverse -S'const loading = withinLimit(MEMBER_LIMIT_MS' 72771be..HEAD -- apps/app/src/api/client.ts` identifies `a0c98d1` (`phon#160 give sign out and the member's read a time limit`). The same response fulfilled both reads with the base client.
- **Real-world trigger:** A member opens Settings while the channel list is waiting for the member. On a slow connection the first bytes arrive late and the final bytes cross ten seconds. Both screens lose the member details until another load. A channel can show a load failure and require Reconnect. This is recoverable, with no demonstrated loss of saved work.

**Evidence**

```ts
const loading = withinLimit(MEMBER_LIMIT_MS, (signal) => get<Member>('/me', signal))
```

`get` waits for the full JSON body. The single timer in `withinLimit` starts before the request and runs through body consumption.

**Failure mode**

A single successful response delivered valid member JSON in three parts at 8,500, 9,700 and 10,600 ms. Both callers rejected with `No answer within 10000 ms` even though the second part had arrived only 300 ms before expiry. The test lets the stream finish even after abort. The client discards that result. This violates #160's requirement to let a slow answer keep arriving.

**Recommended fix**

Give the shared member read a ten-second inactivity timer. Start it before the request, renew it on each nonempty body chunk and clear it on completion or error. Keep a single cancellation signal and race the whole read against expiry so a transport that ignores abort cannot hold the callers. Decode the complete bytes as JSON once. Keep the fixed sign-out and notice deadlines separate.

**Remediation brief**

- **Design intent:** The member promise belongs to all concurrent readers. A silent request or stalled body must release them and permit a fresh read. Progress must keep an active response alive. The [Expo SDK 58 fetch documentation](https://docs.expo.dev/versions/latest/sdk/expo/) shows streaming body reads. The repro uses a real response stream with a simulated clock.
- **Full surface:** In `apps/app/src/api/client.ts:139-140,155-168`, give the member GET its own body reader through the existing checked request at lines 87-110. Put the renewable timer beside the fixed one in `apps/app/src/api/time-limit.ts:20-48` and update the member limit comments. Add progress and mid-body stall coverage alongside `apps/app/test/router/slow-network.test.tsx:626-675`. The four consumers need no independent timer or retry changes. They are `apps/app/app/index.tsx:146`, `apps/app/app/settings.tsx:41`, `apps/app/app/new-channel.tsx:47` and `apps/app/app/channels/[channelId].tsx:283-291`.
- **Must preserve:** Keep status handling, headers, session invalidation, one in-flight promise, the identity check on failure and rejection on malformed JSON. If no stream is available, retain bounded JSON consumption. If reading, decoding or cancellation fails, settle once, release the timer and reader, and allow retry even when abort is ignored. Verify a stall after progress, a split multibyte name, the A8 invalidation race and the existing `slow-network` and `channel-notices` suites.
- **Do not touch:** Leave the fixed notice calls at `client.ts:401,411`, sign out at `client.ts:481-501` (A1-A5), ordinary reads and image uploads (A10) alone.
- **Proof:** `docs/reviews/phon-160/repro/deadline.test.tsx` and `deadline.config.cjs`. Run from the repository root. This fails at HEAD and must pass after remediation.

```bash
pnpm --dir apps/app exec jest --runInBand --config ../../docs/reviews/phon-160/repro/deadline.config.cjs
```

## Reviewed and Dismissed

- held: A1. The two waits shared the ten-second budget even when abort was ignored.
- held: A2. The phone signed out when both the push read and the fallback POST failed.
- held: A3. A late successful POST carried the device value and cleared its timer.
- held: A4. Reopening Settings or confirming twice left one operation running.
- held: A5. The signed-out screen appeared on timeout and a later sign-in remained independent.
- held: A7. A stalled body released 25 readers and the next request succeeded.
- held: A8. An old timeout left the replacement read intact.
- held: A9. Invalid JSON allowed an immediate retry.
- held: A10. A slow channel list and image upload completed after the member timeout.
- held: A11. The list, Settings and channel recovered on the next read or reconnect.

## Verdict

0 CRITICAL, 0 HIGH, 1 MEDIUM, 0 LOW. Finding 1 blocks merge.

## Remediation — 2026-12-28

| Finding    | Commit                                                  | Proof                                                                                                                                                                                                                                  | Comments added | Verify verdict      |
| ---------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------- |
| 1 (MEDIUM) | `3b8ead9` a member answer still arriving is not cut off | two of the three new tests red before the fix, all green after: `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx`. The preserved test in `repro/` passed too, and is gone now that these tests hold what it showed | 4              | proved by execution |

The limit now restarts on each part of the body that holds bytes, so an answer fails ten seconds after its last part. The third new test, on a read that ends after the member was forgotten, passed before the fix as well and guards what was right. Expo's `fetch` is the global one on a phone and hands its body over as it arrives (Expo SDK 58 docs and the installed `FetchResponse.ts`). This was read there and run in Jest, not on a phone.
