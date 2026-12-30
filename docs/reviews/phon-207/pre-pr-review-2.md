# Pre-PR review: phon#207 Channel list names and mention total (adversarial)

**Branch:** `phon-207-channel-list-together` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)

**Reviewed at:** HEAD `9a3514647c73c78d09b459543490c0d10466c6da` (phon#207 pre-PR review 1), 0 files with uncommitted changes, 0 untracked files, 3 files total, +203 / −14

**Files:** `apps/server/src/read-markers.ts` (+16 / −14), `apps/server/test/badge.test.ts` (+46), `docs/reviews/phon-207/pre-pr-review-1.md` (+141, prior review excluded from the attack).

**Reviewed against:** [phon#207](https://github.com/nick-vogel/phon/issues/207), [phon#204](https://github.com/nick-vogel/phon/issues/204), `AGENTS.md`, the repository testing, waiting and public repository rules, and the global review rules.

**Date:** 2026-12-30

**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                             | Method                                                                                                                                                              | Result                                                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                | Checked origin, instructions, review source, merge base, commit objects and status                                                                                  | Phon, #207, clean starting tree                                                                                                                                           |
| Callers                           | Searched for the list route, both directory methods and app consumers                                                                                               | `worker.ts:251` awaits the list. The home screen and tapped pushes consume it through `apps/app/src/api/client.ts:208`. History has a separate lookup at `worker.ts:447`. |
| Test setup                        | Plain Node import reached the unsupported `cloudflare:` scheme. Used the server Vitest configuration with a narrowed include in a temporary scratch tree.           | Local Worker and Durable Object bindings ran the probes.                                                                                                                  |
| Project tests                     | Ran `pnpm test` at HEAD                                                                                                                                             | Passed. Server had 1,010 integration and 30 Node tests. App had 384 Node and 241 Jest tests.                                                                              |
| 1. Write failure                  | Threw inside the directory's total method with a real named post                                                                                                    | Held. Logged the error and returned 200 with Ben and one mention.                                                                                                         |
| 2. Name failure                   | Threw inside the directory's name method and recorded completion of the write and the request                                                                       | Held. The write settled first and the lookup error reached the caller.                                                                                                    |
| 3. Partial summaries              | Broke one of two summaries and observed the write boundary and the response                                                                                         | Held. Logged the failure, omitted that preview, named the other author and skipped the write.                                                                             |
| 4. No posts                       | Made any lookup fail and recorded the write on a channel without posts                                                                                              | Held. The zero count reached the directory before the answer with a null preview.                                                                                         |
| 5. Concurrent readers             | Loaded two channels together as the repeated author and the mentioned member, with a Unicode author name                                                            | Held. Both lists showed Émile in order, with separate self markers and counts and no author IDs.                                                                          |
| 6. Sequential regression          | Ran the new badge test against the merge-base module in the scratch tree, then HEAD                                                                                 | Held. The old implementation failed the names-requested assertion and HEAD passed.                                                                                        |
| 7. Early answer regression        | Discarded the write promise in the scratch module and ran the same test                                                                                             | Held. The test saw “answered” while the write was held. HEAD waited and passed.                                                                                           |
| 8. Overlap and storage            | Counted outstanding calls through forwarding wrappers around the two directory methods on one two-channel load per revision. Read the stored total after each load. | Held. Both made two calls. Peak outstanding calls went from one to two. Both corrected 7 to 1 and returned the same preview and mention counts.                           |
| 9. Names last                     | Held the name lookup past completion of the write, then released it                                                                                                 | Held. The list answered after release with the correct first name.                                                                                                        |
| 10. Unknown member                | Requested the list for an unknown person with both directory operations set to fail if reached                                                                      | Held. Returned 404 without either operation.                                                                                                                              |
| 11. Forced out-of-order rejection | A test proxy held the write before dispatch and rejected the lookup immediately on both revisions                                                                   | Held for the list and storage contract. Neither returned a list. Both propagated the original error and completed the write on release. HEAD rejected earlier.            |
| 12. Both methods fail             | Threw distinct errors inside both directory methods                                                                                                                 | Held. The write error was logged and the caller received the name error.                                                                                                  |

**Overall:** The Worker starts both calls together and waits for both before returning a list. The local comparison measures outstanding calls at the Worker, with one observation per revision. It establishes neither concurrent database execution nor a production latency saving. The parent epic asks for the measurement in the PR description, which is outside this branch review.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. A failed write still allowed the route to answer with the real preview and mention count.
- held: 2. A name failure inside the local directory reached the caller after the write settled.
- held: 3. A missing summary could not overwrite the badge with a partial total or suppress the healthy preview.
- held: 4. A list without authors still waited for the zero count and skipped the name lookup.
- held: 5. Concurrent readers saw their own counts and self markers for both posts.
- held: 6. The new test failed on the sequential implementation at `badge.test.ts:270` and passed on HEAD.
- held: 7. The same test caught a detached write at `badge.test.ts:276`. Its cleanup released the held call.
- held: 8. The two calls overlapped on HEAD and both revisions repaired the same drift in storage.
- held: 9. A slow name lookup could not produce an incomplete successful response.
- held: 10. The unknown-person path returned 404 before the new work.
- held: 11. Only the proxy that withheld dispatch of the first call produced an early rejection. That run returned no list and showed no lost write. The real binding in check 2 did not reproduce that ordering. Production uses one stub at `read-markers.ts:27,48-60` with [ordered delivery](https://developers.cloudflare.com/durable-objects/api/stub/).
- held: 12. Simultaneous failures preserved both the write diagnostic and the lookup error.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. No merge blocker or follow-up from this pass.
