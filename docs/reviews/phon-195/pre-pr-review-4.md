# Pre-PR review: phon#195 Waiting for events (adversarial)

**Branch:** `phon-195-waiting` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, "Merge pull request #180 from nick-vogel/phon-10-shared-store")
**Reviewed at:** HEAD `950be2a622e0d42a9c18414c8e44a7b7d37552cf` ("phon#195 pre-PR review 3 remediation"), clean working tree, 5 files total, +335 / -0
**Delta under review:** Re-check of [pre-pr-review-3.md](pre-pr-review-3.md), finding 1. The only fix is `a79fbeb5fe03cc321d8846e0e026ca016d94dc55` ("phon#195 pre-PR review 3 finding 1: a server that never answers held the example loop forever"), `.claude/rules/waiting.md` (+3 / -2).
**Reviewed against:** [phon#195](https://github.com/nick-vogel/phon/issues/195), review 3's remediation brief and the fix's parent `a0616b7331114d7fd11117943dd225bdbb581625` ("phon#195 pre-PR review 3")
**Date:** 2026-12-29
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                  | Method                                                                                                                                | Result                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkout and scope     | Checked origin, repository instructions, starting status, commit objects and the fix log after review 3.                              | The log matches the closure table. Only the startup example and its explanation changed.                                                         |
| Project tests          | Ran `pnpm test` at HEAD.                                                                                                              | Passed. App 332 Node and 180 router tests, server 969 integration and 29 Node tests.                                                             |
| Stalled first response | Ran `node docs/reviews/phon-195/repro/health-wait.mjs` at HEAD and the same saved test with the parent rule in a temporary directory. | Held. The parent made one request and produced no output before the 35-second guard fired. HEAD made two requests, printed `ready` and exited 0. |
| Immediate success      | Ran both examples in zsh against loopback listeners serving the untagged health handler's response.                                   | Held. Both sent one GET to `/health` and printed `{"commit":null}` once.                                                                         |
| Temporary failure      | Served HTTP 503 twice, then the health response on both versions.                                                                     | Held. Both retried after each pause and printed only the successful response on attempt 3.                                                       |
| Final attempt          | Served 149 HTTP 503s before success on both versions.                                                                                 | Held. Both printed the health response on attempt 150.                                                                                           |
| Exhaustion             | Served HTTP 503 on every attempt on both versions.                                                                                    | Held. Both stopped at 150 requests with empty output and status 0. The rule still requires checking for a response.                              |

**Overall:** The [one-second transfer limit](https://curl.se/docs/manpage.html#-m) lets the loop retry when the first request stalls. All four comparison cases preserved the request counts, output and exit status. The limit applies to each transfer, so the total wait includes the transfers and the pauses.

## Prior-review closure

One of one fully fixed, zero partially fixed, zero untouched. Finding 1 (MEDIUM) passed the preserved regression test. The fix added no separate test.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: The stalled first request no longer prevents the next request from succeeding.
- held: A ready server still ends the loop on the first response.
- held: Two HTTP failures still lead to a successful third request without leaking error bodies.
- held: The last permitted attempt still returns its response.
- held: Exhaustion still produces no response body and requires the documented check.

## Verdict

No proven break. Zero CRITICAL, HIGH, MEDIUM or LOW breaks. Review 3's merge blocker is closed.
