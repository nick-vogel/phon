# Pre-PR review: cut the tests that hold nothing, fix the flaky ones, and make CI faster

**Branch:** `t3/kill-useless-unit-tests-phon` vs `origin/main` (merge-base `e04d7e019b033f3136724795a9faaaffd7ba1b89`)
**Reviewed at:** HEAD `074c1b5b0fb8942faf920124fafbaa6a09c80be9` (Correct the numbers, and name the test that stays for each cut), 0 uncommitted files, 0 untracked files, 38 files total, +1324 / -227
**Reviewed against:** `docs/reviews/t3/kill-useless-unit-tests-phon/brief.md` (no issue), `.claude/rules/`, the global rules. Pull request #246 is open as a draft.
**Date:** 2027-01-01
**Reviewer:** Claude Opus 5.6, 2 code-review agents + verify pass

## What was verified and how

| Check                                                     | Method                                                                                             | Result                                                                                                                                                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy checks, all suites                   | `pnpm gate --all`                                                                                  | All 7 checks passed in 30.5 s                                                                                                                                                                                             |
| CI on HEAD                                                | Run 53172425322                                                                                    | All jobs green                                                                                                                                                                                                            |
| CI runs every test                                        | Counts in that run's logs against local counts                                                     | Unit 417 + 30, router 125 + 155, Worker 518 + 476, the same as local. Scripts: 331 of the 334 local ones. CI names one skipped test in each of the two `evals/` files, and tests with `platform === 'darwin'` are in both |
| No file falls between shards                              | Jest's and Vitest's shard code read, and both shard lists compared (agent)                         | Both sort by a hash of the path. 15 + 15 router files and 24 + 24 Worker files, no overlap, none missing. The custom sequencer changes only the order                                                                     |
| CI wall time                                              | GitHub's job times, read again                                                                     | 53.5 s median of the 10 attempts, 60 s of the 8 reruns (attempts 2 to 9), 63 s of the 60 earlier runs. All match the report                                                                                               |
| The rotated token fix                                     | Product code broken, with and without the 80 ms delay                                              | Finding 1                                                                                                                                                                                                                 |
| Each deleted test and row                                 | Product code and the test that stays read for each (agents); executed breaks for the doubtful ones | Findings 2 and 3; the rest hold                                                                                                                                                                                           |
| The guard for `ci.yml`                                    | 7 edits of the workflow run through both functions                                                 | Finding 4                                                                                                                                                                                                                 |
| Worker ownership matrix                                   | Both case generators run (agent)                                                                   | 95 cases before, 81 after; the 14 are failed reads, whose twins stay                                                                                                                                                      |
| Eval task "get the tests green"                           | Each of its three planted bugs (agent)                                                             | Each still turns `test:unit` red                                                                                                                                                                                          |
| Privacy                                                   | `pnpm check:private --range origin/main..HEAD`, and `--stdin` on the pull request's text           | Pass. All 17 commits use the noreply address                                                                                                                                                                              |
| Local medians, the 729-run history, the transcript labels | Not rerun                                                                                          | They need eleven rounds of every suite, or session files outside the repository                                                                                                                                           |
| Full eval sessions                                        | Not run                                                                                            | They start live model sessions. The report says so too                                                                                                                                                                    |
| `continue-on-error` on a real GitHub job                  | Not run                                                                                            | It needs a push. GitHub's users report that the job's result then reads `success`                                                                                                                                         |

**Overall:** The CI split is sound: every test runs, the required check keeps its name and fails on any result but success, and the speed numbers are right. No product code changes. Two things should be fixed before the merge: one flake fix lets its test stop checking what it is named for, and one deleted row was the proof of an earlier review finding.

## Approach decisions

- **A registration that must stay open is held by the test, not by a timer.** Use `heldExpoAnswers`, as "a session that ends while its registration is under way leaves the next session's token alone" does in the same file.
- **A row that a named break shows to be the only guard comes back as the same row.** No new test shape.

## Confirmed Issues

### 1. The rotated-token flake fix lets the token rotate after the registration has ended — MEDIUM

- **Location:** `apps/app/test/router/push-registration.test.tsx:252-260`
- **Attribution:** introduced by `c8028af` (Fix three tests that failed with nothing broken), which added `firstTokenAnnounced()`. The 50 ms timer was there before.
- **Real-world trigger:** a busy CI runner or laptop delivers the fake phone's event late. That is the same condition that made the test flaky.

**Evidence**

```ts
slowExpoAnswers.add('device-1')      // the answer comes after a fixed 50 ms
...
await waitFor(() => expect(requests).toEqual(['Expo token for device-1']))
await firstTokenAnnounced()          // new, and uses up part of the 50 ms
mockNative.emit('device-2')
```

**Failure mode:** The test is "a token that rotates while the first registration is under way is registered after it, and kept". When the event is late, the first registration has already ended at the rotation. The test then repeats "a device token the push service rotates is registered", and passes.

Executed: with the event held back 80 ms, the report's own condition, `requests` held two entries at the rotation in 3 of 3 runs, so the registration had ended. With `src/push.ts` also changed to drop a token event that comes during a registration, all nine tests passed. Without the delay, my 3 runs rotated in time and caught that break. An agent saw a late rotation in 2 of 25 runs with no delay.

**Recommended fix**

```diff
 test('a token that rotates while the first registration is under way is registered after it, and kept', async () => {
-  slowExpoAnswers.add('device-1')
+  let answerFirst = () => {}
+  heldExpoAnswers.set(
+    'device-1',
+    new Promise<void>((resolve) => {
+      answerFirst = resolve
+    }),
+  )
   await saveSession('session-a')
   const push = realPush()
   startSession(push)
   await waitFor(() => expect(requests).toEqual(['Expo token for device-1']))
   await firstTokenAnnounced()
   mockNative.emit('device-2')
+  answerFirst()
   await settle(4)
```

Executed: with this fix and the 80 ms delay, all nine pass on whole code (2 of 2 runs), and this test fails on the broken code. Without the delay all nine pass.

**Remediation brief**

- **Design intent:** `keepRegisteredForPush` in `apps/app/src/push.ts` runs one registration at a time, in order. A token event that comes during one waits in the queue, so the newest token is kept last. This test is the one that holds that.
- **Full surface:** `apps/app/test/router/push-registration.test.tsx:252-260`. The other use of `firstTokenAnnounced()`, at line 341, already holds its answer and is sound. In `report.md`, "The rotated push token" bullet says that all nine tests pass after the fix; say there that the registration is now held open.
- **Must preserve:** `slowExpoAnswers` stays, since "a session the server refuses ends, and the token event already waiting sends nothing after it" (line 313) uses it. The `firstTokenAnnounced()` wait stays, since it is the flake fix. The expected list of four requests stays as it is. `beforeEach` already clears `heldExpoAnswers`.
- **Do not touch:** `answersAnnounced` and `toBe(1)`, see Reviewed and Dismissed.
- **Proof:** from the repository root, this must report a failed test after the fix. It reports 9 passed now. Then run `(cd apps/app && CI=1 pnpm exec jest push-registration)` in the checkout: 9 passed.

  ```sh
  T=$(node scripts/scratch-tree.mjs) && (cd "$T" && git apply docs/reviews/t3/kill-useless-unit-tests-phon/repro/rotation-dropped-event-late.patch && cd apps/app && CI=1 pnpm exec jest push-registration); rm -rf "$T"
  ```

### 2. A deleted scratch-tree row was the proof of an earlier finding, and nothing else holds it — MEDIUM

- **Location:** `scripts/lib/scratch-tree.test.mjs:139-142`
- **Attribution:** introduced by this branch. `8de4694` (phon#193 pre-PR review 1, open item: a package folder that leads out of the tree let pnpm install behind it) added the row `['packages/types', true]`.
- **Real-world trigger:** a later change to `makeScratchTree` checks package links only where packages are borrowed. Today's code is right.

**Evidence**

```js
it.each([
  ['packages/types', false],
  ['packages', true],
])('refuses a checkout whose %s leads out of it, with install %s', ...
```

**Failure mode:** `workspaceFolders` checks the group folder and each package folder in two separate calls. The rows that stay cover a package without an install, and a group with one. The dangerous case, a linked package with an install, is not covered: `pnpm install` would write into the folder behind the link.

Executed: with the package check skipped for an install, this branch's file passes 26 of 26. `main`'s file fails in exactly the deleted row. The report names the two rows that stay as its replacement, and they are not.

**Recommended fix**

```diff
   it.each([
     ['packages/types', false],
+    ['packages/types', true],
     ['packages', true],
```

**Remediation brief**

- **Design intent:** a scratch tree never installs through a link that leads out of it. `workspaceFolders` in `scripts/lib/scratch-tree.mjs` refuses such a link at both levels, before any install.
- **Full surface:** the row above. In `report.md`: the `scratch-tree (2)` table row, the counts of rows and tests (24 rows, 38 tests, 2,055), and the same counts in pull request #246's text.
- **Must preserve:** the two rows that stay.
- **Do not touch:** the deleted `['packages', false]` row, see Reviewed and Dismissed.
- **Proof:** from the repository root, this must report 1 failed test after the fix. It reports 26 passed now. Then run `pnpm exec vitest run scripts/lib/scratch-tree` in the checkout: all pass.

  ```sh
  T=$(node scripts/scratch-tree.mjs) && (cd "$T" && git apply docs/reviews/t3/kill-useless-unit-tests-phon/repro/install-skips-package-link-check.patch && pnpm exec vitest run scripts/lib/scratch-tree); rm -rf "$T"
  ```

### 3. Two more rows and one assertion were not duplicates — LOW

- **Location:** `apps/app/test/channel-messages.test.ts:542-556`, `scripts/smoke-check.test.mjs:126-129`, `apps/server/test/images.test.ts:121`
- **Attribution:** introduced by this branch.
- **Real-world trigger:** none today, so LOW. All three guard against a later change only.

**Evidence and failure mode:** each was the only thing that failed for one break:

- **`assert.deepEqual(failures, [])`**, which the report says could not fail. With the history read changed to report a failure when it answers after `stop()`, `main`'s test fails and this branch's 66 tests pass. Executed.
- **"an object with no list"** in the smoke check. With the check changed to accept any JSON object, only that row fails on `main`, and nothing fails here. Executed. A 200 with an error object is a likely wrong answer.
- **`application/octet-stream`** in the image types. With the check changed to read the bytes for that generic type, an agent's run failed on `main` and passed here.

**Recommended fix**

```diff
-    const { controller, reads, applied } = harness()
+    const { controller, reads, applied, failures } = harness()
     ...
     assert.deepEqual(failing.failures, [])
+    assert.deepEqual(failures, [])
```

```diff
   it.each([
+    ['an object with no list', { problem: 'none' }],
     ['a list that is not under churches', [{ churchId: 'c1', name: 'Riverside Chapel' }]],
```

```diff
-  it.each(['image/heic', 'image/svg+xml', 'constructor', '__proto__'])(
+  it.each(['image/heic', 'image/svg+xml', 'application/octet-stream', 'constructor', '__proto__'])(
```

**Remediation brief**

- **Design intent:** a stopped history read passes on neither an answer nor a failure. The smoke check accepts only a list under `churches`. An image type is accepted only when it is on the list.
- **Full surface:** the three places above. In `report.md`: "Three assertions that could not fail", the `images (2)` and `smoke-check` table rows, and the counts, in the pull request's text too.
- **Must preserve:** the second half of the `stop()` test, which covers a late failure. The `text/plain` row stays deleted. Run `pnpm format` for the line breaks.
- **Do not touch:** the removed `applied` assertion in the people list test. No read there is ever answered with a list.
- **Proof:** in a scratch tree, change `if (stopped || order < applied) return` in the success callback of `historyReads` (`apps/app/src/channel-messages.ts:142`) to report a failure when `stopped`, and `Array.isArray(answer.body?.churches)` in `scripts/smoke-check.mjs:61` to accept any object that is not an array. Each must fail its restored test.

### 4. The guard misses edits that let failed tests through the required check — LOW

- **Location:** `scripts/lib/gate.test.mjs:86-107`
- **Attribution:** mostly pre-existing, untouched: `main` did not check these either. Introduced: the comment says it names "a step that can be skipped or can fail unseen", and it does not look at the same key on a job.
- **Real-world trigger:** someone edits `ci.yml` this way later and review misses it. Today's workflow is right, so LOW. Upgrade it if `ci.yml` ever holds one of these forms.

**Evidence**

```js
const unseen = workflow.match(/^ {6,}(- )?(if|continue-on-error):.*$/gm) ?? []
```

**Failure mode:** job keys sit at four spaces, and the pattern needs six. Executed: each of these edits gives `[]` from both `missingFromCi` and `missingFromGate`:

- `continue-on-error: true` on the `test-app` job
- `always() && ` removed from the `check` job
- `!= "success"` changed to `= "failure"`
- `exit 1` removed
- the `pnpm typecheck` step deleted

GitHub's docs say that a skipped required check counts as passed, so the second edit would let a red pull request merge. That a job's result reads `success` under `continue-on-error` comes from reports on GitHub, and was not run.

**Recommended fix**

```diff
+const STRICT = 'a required check that fails on any result but success'
+
 const SHARD = / --shard=\$\{\{ matrix\.shard \}\}$/
```

```diff
-  const unseen = workflow.match(/^ {6,}(- )?(if|continue-on-error):.*$/gm) ?? []
+  const unseen = workflow.match(/^ {4,}(- )?continue-on-error:.*$|^ {6,}(- )?if:.*$/gm) ?? []
```

```diff
+  const check = workflow.slice(workflow.search(/^ {2}check:/m))
+  const strict =
+    /^ {4}if: \$\{\{ always\(\) && /m.test(check) &&
+    /if \[ "\$result" != "success" \]; then\n.*\n +exit 1\n/.test(check)
+  const required = [...PARTS, CHECKS.types.join(' '), CHECKS.scripts.join(' ')]
   return [
-    ...[...PARTS, CHECKS.scripts.join(' ')].filter((command) => !commands.includes(command)),
+    ...(strict ? [] : [STRICT]),
+    ...required.filter((command) => !commands.includes(command)),
```

```diff
+    ['the types', '      - run: pnpm typecheck\n', '', 'pnpm typecheck'],
+    [
+      'a job that can fail unseen',
+      '  test-app:\n',
+      '  test-app:\n    continue-on-error: true\n',
+      'continue-on-error: true',
+    ],
+    ['a required check that a failed job skips', 'always() && ', '', STRICT],
+    ['a required check that lets a cancelled job pass', '!= "success"', '= "failure"', STRICT],
+    ['a required check that only warns', /^ +exit 1\n/m, '', STRICT],
-  ])('miss %s of the tests that CI leaves out', (_, from, to, missing) => {
+  ])('name %s when CI has it or leaves it out', (_, from, to, missing) => {
```

Executed in a scratch tree: all 48 tests of the file pass with this fix, and Biome is clean.

**Remediation brief**

- **Design intent:** `missingFromCi` reads `ci.yml` as text and answers `[]` only when every test runs and every failure reaches the required check.
- **Full surface:** `scripts/lib/gate.test.mjs:61`, `86-107` and `123-127`, and the function's comment at `71-75`, which should then name a job too and the required check's own condition. The count of new rows in `report.md`.
- **Must preserve:** an `if` on a job stays allowed, since each test job has one and a skipped job fails the required check. The ten rows that are there stay.
- **Do not touch:** `.github/workflows/ci.yml`, which is right.
- **Proof:** `pnpm exec vitest run scripts/lib/gate`. Each new row fails when its part of the function is left out.

### 5. Comment hygiene — LOW (aggregated)

- `.claude/rules/testing.md:35-36`: says that only `vitest.config.mjs` goes to 4 workers in CI → "in `vitest.config.mjs` and in `apps/app/jest.config.js` (both override to 4 in CI via `process.env.CI`)"
- `.github/workflows/ci.yml:21`: "A test job installs only its own package and what that package depends on." → "The app and server test jobs install only their own package and what it depends on." (`tooling` and `test-scripts` run tests after a full install)
- `report.md`, "What nothing checks now": says that nothing checks the package list. With `apps/app` removed from `PACKAGE_DIRS`, two `strayEnvFiles` tests fail (an agent's run). → say that only an added folder goes unseen.
- `apps/server/test/push.test.ts:342`: "answers 405 for a method but POST" → "answers 405 for any method but POST"

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Both shards save the Jest cache under one key:** true, and only the first save is kept. The branch's caches are about 17 MB, as large as `main`'s full ones, so little is lost.
- **A file could fall between two shards:** both tools sort by a hash of the path, so the cache and the sequencer change nothing.
- **`toBe(1)` in `firstTokenAnnounced` could overshoot:** each test asks the phone once before the wait, and `beforeEach` resets the count.
- **The 14 ownership rows cover push notifications:** the failed call only reads, or is refused and stores nothing. Each one leaves the same state as its twin that fails before it ran, and the twin stays. The brief allows this.
- **The trending GIF failure test:** trending and search share one handler, with no branch between them after the request. The exact text is still checked for search.
- **`['packages', false]` in scratch-tree:** "refuses a folder of packages that leads out of it and is still empty" holds it.
- **The `.pnpmfile.cjs` assertion:** nothing has written that file since `678fe61`.
- **`allArrive` in channel-photos ends downloads together:** the order and the limit of four are covered in `photo-queue.test.ts`.
- **The 10 s push limit:** every use waits for something to arrive, and none expects the limit to pass.
- **Fewer script tests in CI than on a Mac:** `evals/history.test.mjs` and `evals/history-runner.test.mjs` hold tests for macOS only. This branch did not add them.

## Minor / nits

- `apps/server/test/support/klipy.ts:17`: `KLIPY_TRENDING` no longer needs its `export`.
- `apps/app/test/read-marker.test.ts:153`: would pass if `PHOTO_VIEWABILITY` lost its `id`.
- `apps/app/test/router/channel-composer.test.tsx:257-270`: the two José cases follow each other and expect one answer, so a list that did not update between them would pass. Another order avoids that.
- `scripts/dev-server.test.mjs:69`: if wrangler ever prints another host than `localhost`, the test ends at its 60 s limit without showing the output.

## Test quality

Ten rows added, in `gate.test.mjs`. Each one breaks the workflow and expects the break by name, so each can go red. They were not run at the merge-base, where the function and the jobs they test do not exist. No removal test, no test that computes its own expectation, and no mocked unit was found. Two changed assertions got stronger (`registry-load`, `read-marker`). Finding 1 is the one changed test that can pass without checking its rule.

## Before opening the PR

- **CI readiness:** green on HEAD, and `pnpm gate --all` passes.
- **Commit hygiene:** commit this document and its `repro/` folder.
- **Likely reviewer asks:** the corrected counts in `report.md` and in the pull request's text after findings 2 and 3.

## Verdict

**Not ready to merge; close.** Pull request #246 is already open as a draft. Fix findings 1 and 2 before it leaves draft. Findings 3, 4 and 5 can follow, but 3 and 5 are small and change the same report, so they fit in the same round.

Against the brief: criterion 1 (each deleted test names a true reason) fails for finding 2, and in part for finding 3. Criterion 3 (each flaky test fails before the fix and passes after) holds to the letter, but the rotated token's test passes there without checking its rule. The other three criteria hold.

## Remediation — 2027-01-01

| Finding    | Commit                                            | Proof                                                                                    | Comments added | Verify verdict      |
| ---------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------- | ------------------- |
| 1 (MEDIUM) | `5dcbfd4` hold the first registration open        | red→green: with the break and the late event, 9 passed before, 1 failed after            | 0              | proved by execution |
| 2 (MEDIUM) | `6d297f3` put the `packages/types` row back       | red→green: with the check skipped for an install, all passed before, the row fails after | 0              | proved by execution |
| 3 (LOW)    | `9c33445` put the two rows and the assertion back | red→green: each of the three breaks passed before and fails its case after               | 0              | proved by execution |
| 4 (LOW)    | — deferred                                        | —                                                                                        | —              | not fixed           |
| 5 (LOW)    | — deferred, but for the report's package list     | —                                                                                        | —              | not fixed           |

Finding 3 only puts back lines that `main` has, since the brief asks for a proof for each deleted test.
