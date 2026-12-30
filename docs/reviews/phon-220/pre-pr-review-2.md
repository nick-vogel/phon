# Pre-PR review: phon#220 Ask for trending GIFs as soon as the GIF keyboard opens (adversarial)

**Branch:** `phon-220-trending-at-once` vs `origin/main` (merge-base `8376dd32ed523bdf29b48bb7833bb94c2f143ac8`, Merge pull request #216 from nick-vogel/phon-213-icon-imports)
**Reviewed at:** HEAD `b6b24777e82905d7233c1100b11e9623399a5774` (phon#220 Merge main) + 0 files with uncommitted changes, 3 files total, +110 / −3
**Files:** `apps/app/src/gif-picker.tsx` (+6 / −2), `apps/app/test/router/channel-composer.test.tsx` (+46 / −1), `docs/reviews/phon-220/pre-pr-review-1.md` (+58 / −0, audit record only)
**Reviewed against:** [phon#220](https://github.com/nick-vogel/phon/issues/220), both acceptance criteria and the request budget, AGENTS.md and the repository rules
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                              | Method                                                                                                                                                                      | Result                                                                                     |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Checkout                           | Checked origin, instructions, merge base, HEAD and starting status.                                                                                                         | Phon, clean. Both revisions are commits.                                                   |
| Request path                       | Traced the sole picker in `apps/app/app/channels/[channelId].tsx:1068`, its stable callback at line 744, `apps/app/src/api/client.ts:384` and `apps/server/src/gifs.ts:81`. | One client GET for page one leads to one upstream fetch on the normal path.                |
| Project tests                      | Ran `pnpm test` at HEAD.                                                                                                                                                    | Passed. App had 384 Node and 243 router tests. Server had 1,013 Vitest and 30 Node tests.  |
| 1. Cancel during typing            | Closed at 299 ms, reopened, answered the new request first, then returned turned-off for the old opening.                                                                   | Held. The new sheet stayed open with its own results. No search escaped.                   |
| 2. Repeated edits                  | Spaced two letters, a clear and a padded emoji 299 ms apart. Returned an opening error after search success.                                                                | Held. Only the trimmed final query went out at 300 ms. Its GIF remained visible.           |
| 3. Channel updates                 | Accepted the channel socket before advancing time, answered page one, then dropped the socket.                                                                              | Held. One page-one request at the opening timestamp and still one after 1,000 ms.          |
| 4. Two late successes              | Reopened with both the first opening and its search outstanding. Answered the new opening first.                                                                            | Held. The field reset and neither late reply replaced the new result.                      |
| 5. Empty input                     | Answered with no GIFs, typed spaces, then typed a word and cleared to spaces after 20 ms.                                                                                   | Held. No loop or empty-search message. Exactly one further trending request after 300 ms.  |
| 6. Upstream failure                | Returned 502 on opening, waited 1,000 ms, closed and reopened with a good answer.                                                                                           | Held. Error shown, no automatic retry, new result visible on reopening.                    |
| 7. Clear with two pending requests | Cleared a submitted search. At 299 ms returned obsolete trending success and a turned-off search error.                                                                     | Held. Neither changed the empty sheet. Fresh trending arrived after the final millisecond. |
| 8. Original picker                 | Ran the two new router tests with the merge-base picker in the scratch tree.                                                                                                | Held. Both failed on zero opening requests where one was required.                         |
| 9. Small delay                     | Changed the opening timer to 1 ms in isolation.                                                                                                                             | Held. Both tests caught the missing immediate request.                                     |
| 10. Duplicate                      | Added another opening request at 300 ms.                                                                                                                                    | Held. Both tests observed two requests where one was allowed.                              |
| 11. Early search                   | Set the edit delay to 299 ms.                                                                                                                                               | Held. The timing test saw a search one millisecond too early.                              |
| 12. Late search                    | Set the edit delay to 301 ms.                                                                                                                                               | Held. The timing test saw no search at 300 ms.                                             |

**Overall:** Each normal opening asked for trending once on the first timer turn. Typing and clearing retained their 300 ms delay, including when old replies arrived during the wait. The router probes used a fake clock and held server responses, and the server suite used a fake KLIPY provider. These checks measure request dispatch and rendered results, with no measurement of device latency or live quota.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. Cancel at 299 ms discarded the pending search and isolated the reopened picker from a late refusal.
- held: 2. The last edit replaced both intermediate searches and a pending request for trending.
- held: 3. Connection changes left the original page-one request count at one.
- held: 4. The reopened sheet ignored successes from both older requests.
- held: 5. Whitespace left an empty query alone and counted as a clear after a word.
- held: 6. A current 502 surfaced once and reopening recovered.
- held: 7. Stale results and a stale refusal left the clear timer intact.
- held: 8. The opening assertions failed with the original picker.
- held: 9. The router helper did not hide a 1 ms opening delay.
- held: 10. The request counts caught a delayed duplicate.
- held: 11. The 299 ms assertion rejected an early search.
- held: 12. The 300 ms assertion rejected a late search.

## Verdict

No proven break. All 12 attacks held. No merge blocker or follow-up from this pass.
