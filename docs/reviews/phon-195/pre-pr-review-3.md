# Pre-PR review: phon#195 Waiting for events (adversarial)

**Branch:** `phon-195-waiting` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, "Merge pull request #180 from nick-vogel/phon-10-shared-store")
**Reviewed at:** HEAD `1fe5abd2b2efbce2d0389961eed3fde097d1d38c` ("phon#195 pre-PR review 2"), clean working tree, 3 files total, +218 / -0
**Surface:** `.claude/rules/waiting.md` (+18), `docs/reviews/phon-195/pre-pr-review-1.md` (+125) and `pre-pr-review-2.md` (+75). The two review records are excluded from the attack.
**Reviewed against:** [phon#195](https://github.com/nick-vogel/phon/issues/195), `AGENTS.md` and `.claude/rules/`
**Date:** 2026-12-29
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                    | Method                                                                                                                                                         | Result                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkout and scope       | Verified origin, repository instructions, issue, merge-base, commit objects and starting status. Searched for other copies and callers outside review records. | Phon checkout, one new rule, no other caller or implementation change.                                                                           |
| Project tests            | `pnpm test`                                                                                                                                                    | Passed. App 332 Node and 180 router tests, server 969 integration and 29 Node tests. Jest warned that it forced a worker to exit.                |
| Repro hygiene            | `pnpm exec biome check docs/reviews/phon-195/repro/health-wait.mjs`                                                                                            | Passed.                                                                                                                                          |
| Stalled first response   | Ran the documented loop in zsh against a local listener that holds request one open and answers all subsequent requests.                                       | Broke. One request and no output when the 35-second guard fired. The same fixture passed with a one-second transfer timeout in a temporary copy. |
| Ready immediately        | Served the untagged response from Phon's health handler.                                                                                                       | Held. One request, commit null.                                                                                                                  |
| Temporary failure        | Returned HTTP 503 twice before the handler answered.                                                                                                           | Held. Third request succeeded.                                                                                                                   |
| Last chance              | Returned 149 failures before the handler answered.                                                                                                             | Held. Request 150 succeeded.                                                                                                                     |
| No successful response   | Returned 150 HTTP 503s while the last-chance case ran on a separate port.                                                                                      | Held. No response body. The rule explicitly requires checking for an answer after the loop.                                                      |
| Background work          | Ran the suite while probing the rule and separately collected a background child exiting 7.                                                                    | Held. The child failure was observable as status 7.                                                                                              |
| Wake after ending a turn | Checked whether collecting the child establishes automatic wake-up.                                                                                            | Not run. Collecting a result in this turn cannot establish that another turn starts.                                                             |
| PR events                | Checked the available T3 tools for a watcher and the [GitHub CLI manual](https://cli.github.com/manual/gh_pr_checks) for the fallback.                         | Not run. No watcher in this session. The CLI documents CI checks only. No live PR wait was started.                                              |
| Screen navigation        | On an iPhone 17e simulator, opened Settings, pressed General, waited for About, scrolled, went back and waited for the General navigation bar to disappear.    | Held. Press, scroll and back each returned a settled diff. Both waits succeeded.                                                                 |
| Screen input             | Filled the search field with Keyboard, waited for the text, dismissed search and waited for its clear button to disappear.                                     | Held. Fill returned a settled diff and both waits succeeded. Shut down the simulator.                                                            |
| Rate limit periods       | Compared the application and test trees to the merge-base and traced the period helper.                                                                        | Cleared. No changes to the clock wait or its callers.                                                                                            |

**Overall:** A server that accepts a request and stalls can hold the entire startup check on its first attempt. Give each request a timeout before merging. The check for a successful response after the loop remains necessary.

## Confirmed Issues

### 1. A stalled health request defeats the startup wait limit — MEDIUM

- **Location:** `.claude/rules/waiting.md:11-13`
- **Attribution:** Introduced. `git show origin/main:.claude/rules/waiting.md` found no file. The pickaxe search for `localhost:8787/health` first finds `a6b4227` ("phon#195 wait for the event, not for a fixed time").
- **Real-world trigger:** An agent starts the local server. Its listener accepts the connection before the handler can send a response. A stuck request holds the agent even if a subsequent request could succeed.

**Evidence**

```sh
for i in {1..150}; do curl -sf localhost:8787/health && break; sleep 0.2; done
```

**Failure mode**

The counter advances only after curl returns. The fixture received one request, with no second attempt and no output by the time the harness stopped the process group at 35 seconds. The rule gives the caller no deadline for that first transfer. The harness deadline is a test guard.

**Recommended fix**

Add a [transfer timeout](https://curl.se/docs/manpage.html#-m) to the existing example. In a scratch copy this change produced two requests, output `ready` and status zero.

```diff
-  `for i in {1..150}; do curl -sf localhost:8787/health && break; sleep 0.2; done`. Then check that it did answer:
+  `for i in {1..150}; do curl -sf --max-time 1 localhost:8787/health && break; sleep 0.2; done`. Then check that it did answer:
```

**Remediation brief**

- **Design intent:** Stop as soon as the service answers. Bound each transfer and the number of attempts. The 0.2-second delay is the pause between attempts. Transfer time adds to the total.
- **Full surface:** Only `.claude/rules/waiting.md:11-13` gives this example. `apps/server/src/worker.ts:110-111` dispatches to `apps/server/src/health.ts:14-18`. Neither handler needs changing.
- **Must preserve:** Keep the local GET, quiet HTTP failure handling, response body, immediate success exit, retry pause and attempt cap. If every request times out, require evidence of a response before proceeding. The last sleep can return zero on exhaustion. See the boundary cases below and `apps/server/test/health.test.ts:16-47` for the endpoint contract.
- **Do not touch:** Leave the actual period wait alone, as covered by the rate limit dismissal below. The simulator and PR guidance are separate from this failure.
- **Proof:** From the repository root run `node docs/reviews/phon-195/repro/health-wait.mjs`. It takes the example from the rule and substitutes an ephemeral loopback address. Expect the assertion to fail at HEAD and pass with the timeout.

## Reviewed and Dismissed

- held: A ready server returned the untagged health response immediately.
- held: Two HTTP failures followed by success produced one health response on attempt three.
- held: Success on the final permitted attempt was still visible.
- held: All 150 refusals left the output empty. The explicit post-loop check at `.claude/rules/waiting.md:12-13` distinguishes this from success despite the zero exit status.
- held: The background child returned its failure status while independent work could continue.
- not run: Automatic wake after turn end requires a later turn in the host.
- not run: The PR watcher was unavailable and this host does not permit CLI watches for PR waits. The fallback's flags are documented, but waiting for a review after checks finish remains unverified.
- held: Press, scroll, back, text presence and selector absence worked across the Settings navigation change.
- held: Filling and dismissing search produced settled changes and the expected presence and absence results.
- cleared: `apps/server/test/support/callers.ts:40-43` still waits across a real rate limit boundary when needed. The branch leaves that test code untouched.

## Verdict

One MEDIUM merge blocker, finding 1. Zero CRITICAL, HIGH or LOW breaks.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                  | Proof                                                            | Comments added | Verify verdict |
| ---------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------- | -------------- |
| 1 (MEDIUM) | `a79fbeb` phon#195 pre-PR review 3 finding 1: a server that never answers held the example loop forever | red to green: `node docs/reviews/phon-195/repro/health-wait.mjs` | 0              | fixed          |
