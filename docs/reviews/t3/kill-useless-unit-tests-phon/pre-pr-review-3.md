# Pre-PR review: test purge, useless and flaky tests and a faster CI (adversarial)

**Branch:** `t3/kill-useless-unit-tests-phon` vs `main` (merge-base `e04d7e019b033f3136724795a9faaaffd7ba1b89`)
**Reviewed at:** HEAD `cbfc1376b451f5d63966f6d7882968ae9db265d4` (Test purge pre-PR review 2), no uncommitted changes, 41 files total, +1773 / −224
**Reviewed against:** `docs/reviews/t3/kill-useless-unit-tests-phon/brief.md`, `AGENTS.md`, `.claude/rules/`. The branch has no issue. The prior review docs were not read.
**Date:** 2027-01-01
**Reviewer:** Opus 5.6 (low effort), adversarial pass

## What was verified and how

Every break and suite ran in throwaway trees from `scripts/scratch-tree.mjs`, never in this checkout.

| Check                                                              | Method                                                                                                               | Result                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| A change that accepts an empty message                             | Applied `repro/empty-body-accepted.patch`, ran the whole Worker suite, then `main`'s two test files on the same edit | **Broke** (finding 1): 995 of 995 pass here, `main` fails                    |
| A change that passes KLIPY's error body on from the trending route | The same, with `repro/trending-passes-klipy-body.patch`                                                              | **Broke** (finding 2): 995 of 995 pass here, `main` fails                    |
| The dev server test with `FORCE_COLOR=1`                           | Ran it on the branch and on `main`                                                                                   | **Broke** (finding 3): times out at 60 s here, passes in 2.2 s on `main`     |
| The CI guard, on workflows whose job can fail unseen               | `repro/ci-guard-gaps.mjs`                                                                                            | **Broke** (finding 4): two of three forms are missed                         |
| The shards together run every test file                            | Ran both Worker shards with the JSON reporter and compared with the folder; listed both Jest shards                  | Held: 24 + 24 of 48 Worker files, 15 + 15 of 30 router files, none twice     |
| Breaks behind three removed app tests                              | Edited the notice rule, the preview's name and "Former member", ran the app's unit tests                             | Held: each break fails at least one remaining test                           |
| Breaks behind two removed `with-env` tests                         | Dropped `apps/app` from the package list, named the env file from the folder                                         | Held: 4 tests fail                                                           |
| The rotated push token flake                                       | Held the phone's own token event back 80 ms on `main` and on the branch                                              | Held: 2 of 9 fail on `main`, 9 of 9 pass here                                |
| The eval task with three planted bugs                              | Applied the three edits of `get-the-tests-green`, ran the app's unit tests                                           | Held: 3 tests fail, one for each bug                                         |
| The public repository rule                                         | `pnpm check:private`, with and without `--range origin/main..HEAD`                                                   | Held: both exit 0                                                            |
| The suites on the branch head, and the report's count              | Worker and script suites run here, the rest read from CI run 53176216414                                             | Held: 417 + 30 + 280 + 995 + 336 = 2,058 tests, 0 failed, as the report says |
| The CI time criterion                                              | Wall time of the branch's 3 green pull request runs                                                                  | Held: 58, 53 and 46 s (n = 3, a direction only), against 63 s                |
| `pnpm lint`                                                        | Run in the checkout with the repro files present                                                                     | Exit 0, with one older warning in `docs/reviews/phon-192/`                   |

**Overall:** The sharding, the flake fixes and the numbers hold. Two of the cut cases were the only guard against a break, which the brief rules out. The new port wait in the dev server test hangs when colour is forced on, and the new CI guard misses two forms of a job that can fail unseen. Nothing reaches a user of Phon, so all four are LOW.

## Confirmed Issues

### 1. No test fails when the channel accepts an empty message — LOW

- **Location:** `apps/server/test/live-messages.test.ts:99`, where the row before it was cut. The rule is at `apps/server/src/channel.ts:1217`.
- **Attribution:** introduced. `git log -S"['an empty body'"` names `eee6453` (Cut the tests of the network stub and the rows that take one line twice). The row is on `main`.
- **Real-world trigger:** a later edit of the emptiness check that treats `''` and spaces apart, such as a regular expression with `+`. No user meets it today, since the product code is right. LOW: no user path yet.

**Evidence**

```ts
if (typeof body !== 'string' || body.trim() === '') return null
```

**Failure mode**: with the condition changed to `typeof body !== 'string' || /^\s+$/.test(body)`, a `send` frame with `body: ''` is stored and sent as a message. All 995 Worker tests pass on the branch. On `main`, "answers an empty body with an error frame and stores nothing" fails: it gets `type: 'message'` where it expects `type: 'error'`.

**Recommended fix**

```diff
   it.each([
+    ['an empty body', { type: 'send', body: '' }],
     ['a body of only spaces', { type: 'send', body: '   ' }],
```

**Remediation brief**

- **Design intent:** the brief lets a duplicate go only when another test fails for every change that would fail it. An empty string and a string of spaces are two different boundary inputs of one rule, so neither row covers the other.
- **Full surface:** `apps/server/test/live-messages.test.ts:99`. In `docs/reviews/t3/kill-useless-unit-tests-phon/report.md`, the row "`live-messages`: an empty body" in the table of cut rows, the heading "Twenty-one table rows", the counts in "The short answer" (35, 2,058), and "What the review put back". Count again after all four fixes.
- **Must preserve:** the other three rows of the table, and the assertion that the history stays empty.
- **Do not touch:** `apps/server/src/channel.ts:1217`, which is right.
- **Proof:** in a tree from `node scripts/scratch-tree.mjs`, run `patch -p1 < docs/reviews/t3/kill-useless-unit-tests-phon/repro/empty-body-accepted.patch`, then `(cd apps/server && pnpm exec vitest run live-messages)`. It passes now and must fail after the fix. Without the patch it must pass. Both were run with this fix.

### 2. No test fails when the trending route hands KLIPY's error body to the app — LOW

- **Location:** the end of `describe('the trending GIFs')`, `apps/server/test/gifs.test.ts:276`. The rule is at `apps/server/src/gifs.ts:82`.
- **Attribution:** introduced. `git log -S"answer 502 with none of KLIPY"` names `f70b0af` (Cut a GIF test and two image rows that repeat another).
- **Real-world trigger:** a later edit that treats a failed trending request apart from a failed search. Such an edit has to branch on `from`, which the handler already does three times. An edit to the shared line alone is still caught by the search test at line 224. No user meets it today. LOW: no user path yet.

**Evidence**

```ts
if (response.status !== 200) return unavailable()
```

**Failure mode**: with that line answering KLIPY's own text for `trending`, `GET /gifs/trending` returns "The key phon-test-klipy-key is suspended." to the app. All 995 Worker tests pass on the branch. On `main`, "answer 502 with none of KLIPY's body when KLIPY fails" fails on that text. The module's own comment says that no string carrying the key reaches the app.

**Recommended fix**: put back the half of the test that holds the rule, as the last test of `describe('the trending GIFs')`.

```diff
     expect(trending?.customer_id).toMatch(/^[0-9a-f]{64}$/)
   })
+
+  it("answer 502 with none of KLIPY's body when KLIPY fails", async () => {
+    const churchId = await church()
+    fakeKlipy({ failWith: { status: 403, body: `The key ${KLIPY_TEST_KEY} is suspended.` } })
+
+    const refused = await asMember(churchId, 'ben', '/gifs/trending')
+
+    expect(refused.status).toBe(502)
+    expect(await refused.text()).toBe('GIF search is unavailable')
+  })
 })
```

**Remediation brief**

- **Design intent:** search and trending share `answerGifs`, which keeps the KLIPY key inside the Worker. The search test cannot see a change that applies to trending only.
- **Full surface:** `apps/server/test/gifs.test.ts:276` to the end of the file. In `docs/reviews/t3/kill-useless-unit-tests-phon/report.md`, the row "`gifs`: 502 when KLIPY fails" in the table of cut tests, the heading "Fourteen whole tests", the counts in "The short answer", and "What the review put back".
- **Must preserve:** the import line of the file. The fix needs only `fakeKlipy` and `KLIPY_TEST_KEY`, which it already names. The second half of the old test, a lost connection, is left out on purpose: the search test covers the shared `catch`, and this finding has no proof for it.
- **Do not touch:** `apps/server/src/gifs.ts`, which is right.
- **Proof:** in a tree from `node scripts/scratch-tree.mjs`, run `patch -p1 < docs/reviews/t3/kill-useless-unit-tests-phon/repro/trending-passes-klipy-body.patch`, then `(cd apps/server && pnpm exec vitest run gifs)`. It passes now and must fail after the fix. Without the patch it must pass. Both were run with this fix.

### 3. The dev server test hangs for 60 seconds when colour is forced on — LOW

- **Location:** `scripts/dev-server.test.mjs:69`, with the environment at line 43.
- **Attribution:** introduced. `git log -S"Ready on (http"` names `c8028af` (Fix three tests that failed with nothing broken). `main` waits for the words `Ready on` alone and passes with the same setting in 2.2 s.
- **Real-world trigger:** a person or a tool that runs `pnpm test:scripts` or `pnpm gate` with `FORCE_COLOR=1` set. Nothing in this repository sets it, and CI is green without it. LOW: no one is known to run it that way.

**Evidence**

```js
origin = output.match(/Ready on (http:\/\/localhost:\d+)/)?.[1]
```

**Failure mode**: the test passes its own environment on, so wrangler prints `Ready on ^[[32mhttp://localhost:60942^[[39m`. The colour code sits between "on " and "http", so the pattern never matches. The server is up, and the hook still fails with "Hook timed out in 60000ms", which does not name the cause.

**Recommended fix**

```diff
           CI: '1',
+          FORCE_COLOR: '0',
           HOME: home,
```

**Remediation brief**

- **Design intent:** wrangler picks the port itself, so the test must read it from the output. The output it parses should not depend on the caller's terminal settings.
- **Full surface:** `scripts/dev-server.test.mjs:43` (the environment) and `:69` (the pattern). Nothing else parses this output.
- **Must preserve:** `--port 0`, since a port picked by the test was the flake. The throw when the server stops early, and the 60 s limit of the hook.
- **Do not touch:** the 100 ms poll.
- **Proof:** `FORCE_COLOR=1 pnpm exec vitest run scripts/dev-server.test.mjs` from the repo root. It fails after 60 s now and must pass after the fix. It passed in 1.7 s with this fix.

### 4. The CI guard misses a job that can fail unseen, in two forms — LOW

- **Location:** `scripts/lib/gate.test.mjs:86` and `:87`.
- **Attribution:** introduced, as a gap in a new guard. `missingFromCi` came with `5dab26d` (Fail when CI skips the script tests, a shard, a step or a job's result). `main` has no such guard, so nothing got worse.
- **Real-world trigger:** someone adds `continue-on-error: true` to a job to quiet a flaky suite. The second form, a job with a quoted name, is unlikely, but the sibling guard `missingFromGate` is tested for it. LOW: `ci.yml` holds neither today.

**Evidence**

```js
const unseen = workflow.match(/^ {6,}(- )?(if|continue-on-error):.*$/gm) ?? []
const jobs = [...workflow.slice(workflow.search(/^jobs:/m)).matchAll(/^ {2}([\w-]+):/gm)]
```

**Failure mode**: a job's own keys sit at four spaces, so `continue-on-error: true` on `test-app` is not seen, and the guard answers `[]`. A new job `"test-unit":` that holds the server's unit tests and that the required check does not read gives `[]` too, while `test-unit:` is named. The guard's own comment promises the second case. That GitHub then reports such a failed job's result as `success` comes from reports in its issue trackers ([actions/toolkit#581](https://github.com/actions/toolkit/issues/581), [actions/toolkit#1739](https://github.com/actions/toolkit/issues/1739)). It was not run here.

**Recommended fix**

```diff
-  const unseen = workflow.match(/^ {6,}(- )?(if|continue-on-error):.*$/gm) ?? []
-  const jobs = [...workflow.slice(workflow.search(/^jobs:/m)).matchAll(/^ {2}([\w-]+):/gm)]
+  const unseen = workflow.match(/^(?: {6,}(- )?if| {4,}(- )?continue-on-error):.*$/gm) ?? []
+  const jobs = [...workflow.slice(workflow.search(/^jobs:/m)).matchAll(/^ {2}['"]?([\w-]+)['"]?\s*:/gm)]
```

Add a row for each form to the table "miss %s of the tests that CI leaves out", and see each fail before the change.

**Remediation brief**

- **Design intent:** the brief asks that a test fails when CI leaves tests out, and that the required check fails when any job does not succeed. The guard holds both against later edits of `ci.yml`.
- **Full surface:** `scripts/lib/gate.test.mjs:86`, `:87`, and the table of `missingFromCi` cases at the `it.each` below them. The comment above `missingFromCi` says "a step that can be skipped or can fail unseen": add the job. In `report.md`, "Ten new rows" and the total count.
- **Must preserve:** an `if:` at four spaces stays allowed, since every job of `ci.yml` has one, and a skipped job already fails the required check. All 43 tests of the file passed with this fix.
- **Do not touch:** `commandsIn`, which reads quoted job names already.
- **Proof:** `node docs/reviews/t3/kill-useless-unit-tests-phon/repro/ci-guard-gaps.mjs` from the repo root. It prints two `MISSED` lines and exits 1 now, and must exit 0 after the fix. It did with this fix.

## Reviewed and Dismissed

- held: a shard leaves out a test file. Both Worker shards ran 48 of 48 files, and the two Jest lists join to all 30.
- held: breaks behind the removed tests of `notice-banner`, `channel-preview` and `channel-messages`. The app's unit tests caught all three edits.
- held: breaks behind the removed `with-env` tests of the env file's folder and of a folder dropped from the package list. Four tests failed.
- held: the rotated push token still flakes when the phone's event comes late. With 80 ms of delay, 9 of 9 pass here and 2 fail on `main`.
- held: a planted bug of the eval task `get-the-tests-green` goes unnoticed. Each of the three turned a test red. Full eval sessions were not run.
- held: the 943 new lines of `good-tests.md` or a repro carry private material. `pnpm check:private` passes on the tree and on the range.
- held: a suite is red on the head, or the report's count is wrong. 2,058 tests, 0 failed.
- held: CI is not faster on a pull request. Its three green runs took 58, 53 and 46 s.
- cleared: `apps/server/src/church-directory.ts:821` and `:3164`, a cut `fail-after` row of a read leaves another state than `fail-before`. `knows` and a refused `registerDevice` only run `SELECT`, and the route has no `catch` around them.
- cleared: `apps/server/vitest.config.ts:11`, the new sequencer drops or repeats a file. `sort` splits one sorted list in two by one test, and sharding is a separate method it does not override.
- cleared: `.github/workflows/ci.yml:142`, a skipped or cancelled matrix job passes the required check. The loop takes only `success`, and it reads all four results.
- cleared: `.github/workflows/warm-jest-cache.yml:41`, the cache key no longer matches `ci.yml`. The path and the key are unchanged in both, and the workflow runs the whole Jest suite.
- cleared: `apps/server/test/support/expo-push.ts:20`, the 10 s limit slows a test that proves nothing was pushed. Every use ends when the push arrives and throws at the limit, so none waits it out.
- cleared: `apps/app/test/router/channel-photos.test.tsx:77`, ending all downloads at once hides a wrong order. The next four are chosen by the same call, so an order that ignores the screen still asks for `p26` before `p1`.
- cleared: `apps/app/test/router/channel-composer.test.tsx:257`, one test for several texts lets one hide another. Every old text is there, each has its own assertion, and the closing test opens the list again before each.
- cleared: `scripts/dev-server.test.mjs:69`, the port is read from half a line. Wrangler prints the address and the newline after it in one short write, so the digits do not arrive apart.
- cleared: `apps/app/test/release-config.test.ts`, the `theme` wallpaper test and the `dev:app` arguments are unguarded. True, but each repeated a fixed value, which the brief allows, and the report says so.
- not run: the 101 pushes past 2 s and the held port on `main`. The budget of 12 attacks was spent, and both fixes remove the cause by reading.
- not run: a real CI run of a job with `continue-on-error`. It needs a pushed workflow, and this pass only reads git.

## Verdict

**Four LOW breaks, no merge blocker.** None reaches a user of Phon, and no CRITICAL, HIGH or MEDIUM break was proved. Findings 1 and 2 go against the brief's own rule for a duplicate, and each fix is a few lines, so they fit this branch well. Findings 3 and 4 can follow.

## After the pass

Findings 1 and 2 are closed: `gifs.test.ts` and `live-messages.test.ts` are again the same files as on `main`. With each break applied, the test that came back fails. Findings 3 and 4 stay open as LOW.
