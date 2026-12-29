# Pre-PR review of phon#192, shared package transforms

**Branch:** `phon-192-shared-packages-cache` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)

**Reviewed at:** HEAD `fdaa86ee70aeb94fa684e443c0dd9e4b1b3db3d9` (phon#192 share compiled packages between the checkouts' router tests). Clean tree, 0 uncommitted files, 0 untracked files, 4 files total, +390 / -2.

**Reviewed against:** [phon#192](https://github.com/nick-vogel/phon/issues/192), repository testing and public-repository rules, and the global review rules. Fresh pass. No ticket brief, plan or earlier ticket review.

**Date:** 2026-12-29

**Reviewer:** Codex (gpt-6.3-astra) + verify pass

## What was verified and how

| Check                            | Method                                                                                                                                                                                                                                           | Result                                                                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and attribution            | Local merge-base, working diff, status, base file reads and pickaxe history                                                                                                                                                                      | One commit. All six findings are introduced in that commit. Both header commits resolve.                                                                                                                                                     |
| Toolchain                        | Node 26.3.0, pnpm 10.13.1, Jest and babel-jest 30.5.2, jest-expo 58.0.16                                                                                                                                                                         | Installed. The workspace types package directly exports source. No prerequisite build.                                                                                                                                                       |
| Contracts                        | Rung 3, [Jest transformation](https://jestjs.io/docs/30.0/code-transformation), [Jest CLI](https://jestjs.io/docs/cli) and [Babel options](https://babeljs.io/docs/options), then installed preset, transformer, runtime and key implementations | Traced configuration, per-file instrumentation and the local cache return before transformation.                                                                                                                                             |
| Static checks                    | `pnpm lint`, `pnpm typecheck`, `git diff --check` against the merge-base and `pnpm check:private --range origin/main..HEAD`                                                                                                                      | Passed. Lint also passed after adding the three repros.                                                                                                                                                                                      |
| Workspace tests                  | `pnpm test`                                                                                                                                                                                                                                      | Failed on the 5 s timeout in unchanged `apps/server/test/email-sign-in.test.ts:873`. That file passed all 79 tests in isolation. No server changes in this diff.                                                                             |
| App rerun                        | `pnpm --filter @phon/app test`                                                                                                                                                                                                                   | 346 Node tests and 180 Jest tests in 20 suites passed. Jest reported a worker forced to exit.                                                                                                                                                |
| Server rerun                     | `pnpm --filter @phon/server test`                                                                                                                                                                                                                | All 969 Vitest tests and 29 Node tests passed.                                                                                                                                                                                               |
| Test audit                       | New test file in a temporary folder with a pass-through stub, then with deliberately broken key and bypass logic                                                                                                                                 | 14 green normally. Eleven passed with no sharing, then all eleven failed assertions against the broken helper. No removal tests. A full base checkout is excluded on this review route.                                                      |
| Configuration and plugin changes | `node docs/reviews/phon-192/repro/inputs.cjs`                                                                                                                                                                                                    | Both comparisons failed. Each compiler process used the installed Babel transformer.                                                                                                                                                         |
| Runner modes                     | `node docs/reviews/phon-192/repro/modes.cjs` with an isolated home, a cold store and separate Jest directories except for the warm verify run                                                                                                    | Observed reads during module loading only. Cold 1,020 attempts and 0 hits. Warm verify 0 attempts. Default and V8 coverage each 1,020 hits. No-cache 0 attempts.                                                                             |
| Environment isolation            | The two commands in finding 4                                                                                                                                                                                                                    | Off failed 2 of 14 and verify failed 1 of 14.                                                                                                                                                                                                |
| Native cache parity              | `node docs/reviews/phon-192/repro/keys.cjs` locally and with `CI=true`. Checked the preset-only configuration against the base file with deep equality.                                                                                          | Both local keys changed, both CI keys matched. Code matched in all four comparisons.                                                                                                                                                         |
| Limits                           | No second full checkout, hosted workflow, separate infrastructure, production build or deployment                                                                                                                                                | Cross-checkout reuse exercised with checkout fixtures. The CLI probe used the project executable. A direct Node launch lacked the package manager's module paths, and a separate cold screen run timed out. Neither was used to count reads. |

**Overall:** Hold the PR for five medium findings. A hit can skip compiler changes, coverage can read the store and verification can skip it. The two documented modes also break the default test command, and native keys change locally. The ordinary app suite passes.

## Approach decisions

- Keep the Expo preset as the source of Babel options, as in the base Jest configuration. Only the package store may normalize checkout-specific paths. Compare native cache filenames against the preset.
- Decide eligibility before opening the store, in the same place that excludes app files. Skip sharing if the compiler's inputs cannot be established.
- Keep real runner probes out of the default Node suite under the repository's testing rule. The mode probe selects a router file and filters out test bodies so it observes module loading alone.
- An entry names the installed compiler files that made it by their contents, and a checkout takes the entry only when it has the same ones (finding 1). The list comes from the modules loaded while the entry was made, so it holds a plugin that Babel loads late, and a reader need not load it. File times still keep an edited plugin from publishing.
- A checkout that configures Babel or browserslist itself shares nothing, rather than a list of what its plugins may read (finding 1).
- The preset transform goes back into the configuration text that Jest hands to the key function, and nothing else in it changes (finding 5).

## Confirmed Issues

### 1. A changed compiler can receive the previous compiler's output — MEDIUM

- **Location:** `apps/app/test/router/shared-transforms.js:27-34,57-95,175-192`
- **Attribution:** Introduced. The helper is absent at the merge-base. Pickaxe searches for `toolchainEdited` and `store.pack` both identify the single branch commit.
- **Real-world trigger:** A developer tries a Babel plugin change locally, or uses a Babel configuration with a plugin that reads a build setting outside the fixed list. A checkout with a cold Jest cache can then load output from an earlier run. The current app uses the stock preset. The proof uses a working custom Babel configuration and does not establish a wrong result in a shipped screen.

**Evidence**

```js
const ENV_NAMES = /^(EXPO_|BABEL_|BROWSERSLIST|WORKLETS_|REANIMATED_|NODE_ENV$)/
if (stored !== null && mode !== 'verify') return deserialize(store.unpack(stored))
if (stored === null && !store.toolchainEdited()) write(file, text)
```

**Failure mode**
I used the installed Babel transformer in separate processes with an unchanged package source and installed lock. A plugin read a build setting and changed a string literal. After changing only that setting, the store gave `a-first` while a fresh compile gave `b-first`. After editing only the plugin, the store gave `a-first` while the compiler gave `a-second`. The edit check guards publication only. A read can skip loading the plugin altogether.

**Recommended fix**
Share only for a compiler whose inputs are known. Bypass both reads and writes for custom configuration with untracked inputs. Validate the installed compiler and plugin dependencies before accepting hits, including plugins loaded lazily. If their identity cannot be checked, compile locally. A check of already loaded modules alone misses lazy loads.

**Remediation brief**

- **Design intent:** The pnpm lock identifies the installed graph. A plugin's code and the settings it consumes also decide the output. A hit must equal a fresh transform in the receiving checkout.
- **Full surface:** `apps/app/jest.config.js:14-22` passes the preset through. In `apps/app/test/router/shared-transforms.js` cover the options and configuration at 27-34 and 57-75, the edit check at 81-96, store creation at 152-164 and both sides of reuse at 166-193. Extend `apps/app/test/shared-transforms.test.ts:84-118,133-143` with a prepopulated hit after a change.
- **Must preserve:** The two-checkout hit, source map rebasing, lock, caller and source misses and the edited-plugin write exclusion. If a fresh transform fails, surface its error and publish nothing.
- **Do not touch:** The app-file exclusion or CI preset. See the dismissals below.
- **Proof:** `node docs/reviews/phon-192/repro/inputs.cjs` must exit zero with matching values on both rows. Keep the positive reuse test green too.

### 2. Coverage runs read the shared store — MEDIUM

- **Location:** `apps/app/test/router/shared-transforms.js:166-175` and `apps/app/test/shared-transforms.test.ts:120-131`
- **Attribution:** Introduced. The base has no store. The search for `transformOptions.instrument` identifies the branch commit.
- **Real-world trigger:** A developer runs Jest with coverage after an ordinary run populated the store, using a fresh local Jest cache.

**Evidence**

```js
if (at === -1 || !cache || transformOptions.instrument || NAMES_THE_APP.test(source)) {
  return compile()
}
```

**Failure mode**
Jest 30.5.2 decides instrumentation per file. Coverage can be on while instrumentation is off for dependencies. In the router load probe both default coverage and V8 coverage read 1,020 of 1,020 requested shared entries. The test supplies only `instrument: true`, missing both cases.

**Recommended fix**
Use the runner's collection state as a separate exclusion before any store access. Keep the per-file guard as well. Exercise both providers with a warm store and cold Jest cache.

**Remediation brief**

- **Design intent:** The whole coverage run must be independent of shared output. Jest passes runtime coverage options alongside file-specific transform flags.
- **Full surface:** `apps/app/test/router/shared-transforms.js:166-175,185-192`, any verification hook added for finding 3, and `apps/app/test/shared-transforms.test.ts:59-65,120-131`.
- **Must preserve:** Ordinary package hits, direct instrumentation, no-cache and app exclusions. Pass through compiler errors without reading or populating the store.
- **Do not touch:** The preset's selection of files to instrument or the coverage provider.
- **Proof:** `node docs/reviews/phon-192/repro/modes.cjs` must show zero attempts for both coverage rows and the fresh row. The verify row is finding 3.

### 3. Verification silently skips packages in a warm checkout — MEDIUM

- **Location:** `apps/app/test/router/shared-transforms.js:10-11,166-196` and `README.md:23`
- **Attribution:** Introduced. The base README lists only the suites. The search for `PHON_JEST_STORE` identifies the branch commit.
- **Real-world trigger:** A developer reruns the router suite in verification mode immediately after a normal run, to check the entries just shared.

**Evidence**

```js
const stored = read(file)
if (stored !== null && mode !== 'verify') return deserialize(store.unpack(stored))
const result = compile()
```

**Failure mode**
The entire check sits in `process`. Jest returns its own cached code before calling it. With the same Jest directory, verification attempted zero reads after a cold run attempted 1,020. The subsequent coverage runs proved the entries existed. An unchanged checkout therefore gives no evidence of equivalence. Using `--no-cache` also disables the store.

**Recommended fix**
Run the opt-in comparison at a point reached even on a local hit, such as the transformer's key lookup, returning the original key unchanged. Reuse the fresh result on a subsequent miss in the same transform. Keep the normal path free of verification work.

**Remediation brief**

- **Design intent:** A developer must be able to audit shared entries in place. Only verification pays for a fresh compile of each eligible file. Differences must fail the run even if Jest could supply local output.
- **Full surface:** `apps/app/test/router/shared-transforms.js:10-11,148-149,166-203` including sync and async key handling, `apps/app/test/shared-transforms.test.ts:145-155`, `apps/app/jest.config.js:14-27` and `README.md:23`.
- **Must preserve:** Findings 1 and 2's eligibility checks, off mode, CI, native keys, ordinary warm hits and the existing mismatch exception. A failed comparison or compile must leave the original entry intact.
- **Do not touch:** The default cache directory, or the no-cache bypass to force verification.
- **Proof:** `node docs/reviews/phon-192/repro/modes.cjs` must show hits on the warm verify row. Extend the mismatch test to prove a warm disagreement fails before Jest can return local output. The command also checks finding 2.

### 4. Both documented modes can stop the test command before Jest starts — MEDIUM

- **Location:** `apps/app/test/shared-transforms.test.ts:59-64,69-76,157-167`
- **Attribution:** Introduced. No helper suite exists on the base. The search for `never shares a file of the app itself` identifies the branch commit.
- **Real-world trigger:** Run the README's test command with either documented value of `PHON_JEST_STORE`.

**Evidence**

```js
const { process } = shareTransforms(babel, options ?? { root: appRoot }, { root: store, mode })
```

**Failure mode**
An omitted test mode arrives as `undefined`, activating the environment default. With `off`, the sharing and pruning cases fail. With `verify`, the sharing case fails. The app's test script chains Node and Jest with `&&`, so neither setting reaches the router tests through this command.

**Recommended fix**
Give the fixture a deterministic ordinary mode when none is specified. Exercise the environment default separately and restore it after each test.

**Remediation brief**

- **Design intent:** Each fixture models an independent checkout with a specified cache policy. The developer's shell controls the actual router run.
- **Full surface:** `apps/app/test/shared-transforms.test.ts:56-65,69-76,145-167`, the default in `apps/app/test/router/shared-transforms.js:148-149`, the test script in `apps/app/package.json:8` and `README.md:23`.
- **Must preserve:** Explicit verify behavior, mismatch detection, pruning, cleanup, and the public environment switch. Restore the previous environment even if an assertion throws.
- **Do not touch:** The script's fail-fast ordering or the positive test for a second checkout.
- **Proof:** `PHON_JEST_STORE=off pnpm --filter @phon/app exec node --test test/shared-transforms.test.ts` and `PHON_JEST_STORE=verify pnpm --filter @phon/app exec node --test test/shared-transforms.test.ts` must both pass. Then run the app suite in each mode.

### 5. Local Jest cache keys change even for app code — MEDIUM

- **Location:** `apps/app/jest.config.js:14-27` and `apps/app/test/router/shared-transforms.js:196-203`
- **Attribution:** Introduced. The base uses the preset directly. The search for `transform: transforms()` identifies the branch commit.
- **Real-world trigger:** A developer switches a warm local checkout to this branch. The old transform entries miss even for unchanged files. This violates the issue's explicit cache-key constraint.

**Evidence**

```js
return [files, ['<rootDir>/test/router/shared-transforms.js', { babelJest, options }]]
return { ...base, process }
```

**Failure mode**
Jest serializes the project configuration, including the new transform path and nested options. Babel's key function hashes that string. Delegating the function unchanged still changes its input. With a single cache directory and the installed transformer, both `fakes.ts` and React Native's entry point received different cache filenames for identical output. Both keys matched under CI.

**Recommended fix**
Keep the preset's original transform identity in the configuration used for native key calculation. If adapting key calls, restore only the wrapped transform tuple in the canonical configuration string and pass everything else through unchanged. Compare the resulting keys with the unwrapped preset.

**Remediation brief**

- **Design intent:** The shared store supplements misses. Jest must continue to identify its own cached files exactly as before for app and dependency code.
- **Full surface:** `apps/app/jest.config.js:7-27`, `apps/app/test/router/shared-transforms.js:148-149,196-203` including both key methods, off mode, and the verification entry point from finding 3.
- **Must preserve:** Source, options, paths, instrumentation and caller sensitivity of the original keys, the asset transformers and CI. If the preset shape cannot be recognized, keep the preset intact. Never substitute a constant key or normalize unrelated configuration.
- **Do not touch:** The CI workflow cache or local cache location. See the CI dismissal.
- **Proof:** `node docs/reviews/phon-192/repro/keys.cjs` and `CI=true node docs/reviews/phon-192/repro/keys.cjs` must both exit zero. Each compares native filenames and emitted code within one directory.

### 6. Comment hygiene — LOW

- `apps/app/test/router/shared-transforms.js:4-6` (introduced). The dated “16 to 24 s” has no measurement command or run scope. Keep the explanation of checkout-specific paths and remove the timing, or supply the measured command and scope under `comments-must-be-load-bearing`.

## Needs Further Investigation

None required to establish the five blockers. The router worker exit warning is unassigned. Reproduce it under the preset alone and compare open handles before attributing it to this branch.

## Reviewed and Dismissed

- App file sharing. The helper requires the pnpm package path segment. A second checkout compiled the app fixture and the real app file emitted identical bytes in the key comparison.
- Absolute paths in preset options. The package root prefix also covers the bare app root in this workspace layout. The two-root test returned the receiving path in code and source maps.
- CI transformer change. The explicit CI branch resolved to the same keys and output as the preset for both samples. The workflow files are unchanged.
- No-cache reads. The actual runner attempted none.
- Two instruction files. The base and branch both have a one-line `CLAUDE.md` that imports `AGENTS.md`, so the rules remain reachable. No conflicting instruction was found.
- Server timeout. The test is outside the diff and passed on its own. There is no evidence that the new store changed the server's result.

## Minor / nits

None beyond finding 6.

## Test quality

Fourteen new tests. The base has no helper, so an import failure would prove nothing. The pass-through stand-in left eleven ordinary compilation cases green. Those eleven each went red when the temporary helper wrongly reused outputs, including app files. The other three cover actual reuse, verification and retention. No deletion-only, prose or self-computed output assertions were found. Compiler invocation is itself a requirement here. Strengthen the suite with a populated store before the compiler changes, real coverage state, a warm local hit during verification and the two shell modes. Keep the positive reuse check alongside these negative cases.

## Before opening the PR

- Fix findings 1 to 5. Run all three repros, both environment commands, the clean workspace suite, lint and typecheck. Follow the project's independent review and adversarial checks.
- Keep the proofs with this review. No application file changed during review.
- The key comparison checks an app file and a package. Keep both samples when changing how verification runs.

## Verdict

Not ready to open a PR. Zero critical, zero high, five medium and one low. Findings 1 to 5 block opening. Finding 6 can follow separately.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                                  | Proof                                                                                                                 | Comments added | Verify verdict               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------- |
| 1 (MEDIUM) | `5c69174` phon#192 pre-PR review 1 finding 1: an entry was used without a look at the compiler that made it             | red to green: `node docs/reviews/phon-192/repro/inputs.cjs`, and 7 tests of `apps/app/test/shared-transforms.test.ts` | 3              | fixed                        |
| 2 (MEDIUM) | `f7c736d` phon#192 pre-PR review 1 finding 2: a coverage run read the shared store for the files it does not instrument | red to green: `node docs/reviews/phon-192/repro/modes.cjs`, and the coverage test                                     | 1              | fixed                        |
| 3 (MEDIUM) | `31801aa` phon#192 pre-PR review 1 finding 3: verify compared nothing in a checkout with a warm Jest cache              | red to green: `node docs/reviews/phon-192/repro/modes.cjs`, and the two tests of `verify` at the key                  | 3              | fixed                        |
| 4 (MEDIUM) | `5abe455` phon#192 pre-PR review 1 finding 4: the store's tests ran in the mode of the developer's shell                | red to green: `PHON_JEST_STORE=off` and `=verify` with `node --test test/shared-transforms.test.ts`                   | 1              | fixed                        |
| 5 (MEDIUM) | `7f1f878` phon#192 pre-PR review 1 finding 5: Jest's own cache keys changed with the store's name in its configuration  | red to green: `node docs/reviews/phon-192/repro/keys.cjs`, also with `CI=true`, and 3 tests                           | 2              | fixed                        |
| 6 (LOW)    | not fixed                                                                                                               |                                                                                                                       |                | deferred, for the end report |
