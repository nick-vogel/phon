# Pre-PR review: phon#194 Run every check at once with pnpm gate

**Branch:** `phon-194-gate` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, "Merge pull request #180 from nick-vogel/phon-10-shared-store")  
**Reviewed at:** HEAD `5e6f5789a154edc4f4a1917949e4069672c5a69f` ("phon#194 run every check at once with pnpm gate"), 0 uncommitted files, 0 untracked, 8 files total, +285 / -3  
**Reviewed against:** [phon#194](https://github.com/nick-vogel/phon/issues/194), the repository rules, `docs/merge-rules.md` and `.github/workflows/ci.yml`. Fresh review. No separate plan or prior review for this ticket.  
**Date:** 2026-12-29  
**Reviewer:** Codex (gpt-6.3-astra) + verify pass

## What was verified and how

| Check            | Method                                                                                                                                        | Result                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope            | Local merge-base, file list, status, commit history, `git diff --check`                                                                       | One commit, clean tree and no whitespace errors. Both commit IDs verified.                                                                   |
| Full suite       | `pnpm gate` on Node v26.3.0 with pnpm 10.13.1                                                                                                 | All seven checks passed in 78.6 s on this run. Lint, types, tree privacy, commit privacy, scripts, server and app all reported success.      |
| Coverage today   | Compared the seven commands to the five CI checks and both requested privacy invocations                                                      | All present. The build and local environment check are outside CI.                                                                           |
| Time limits      | Compared both Vitest configs to base and read the app runner settings                                                                         | Scripts get 60 s and server tests 30 s locally. Worker limits unchanged. No load benchmark or attempt to recreate the original machine load. |
| New tests        | Ran the seven tests with the gate replaced by a failing stub in a temporary copy using base workflow and helpers, then checked the real suite | All seven could fail at assertions. No gate module exists at base. No full base checkout or base suite, as required by the review route.     |
| Startup and lock | `sh docs/reviews/phon-194/repro/gate-errors.sh` plus a two-process check on a private port                                                    | Both errors timed out. A second process waited until the first was killed, then acquired the port. See 1.                                    |
| CI changes       | `sh docs/reviews/phon-194/repro/ci-drift.sh`                                                                                                  | Unchanged workflow passed. Inline build caught, named and block forms missed. See 2.                                                         |
| Documentation    | Compared the README list to the commands and actual gate output                                                                               | The list includes a local environment check the gate does not run. See 3.                                                                    |

**Overall:** The gate covers today's CI and both privacy checks. Two failures block the PR. A startup error can leave every other worktree waiting, and the test misses new CI checks written in common workflow formats.

## Approach decisions

- Keep the lock for the lifetime of the checks. Handle both ways a child can fail to start, following `scripts/lib/run-child.mjs`, and always release the acquired turn when execution ends.
- Compare workflow steps with the actual gate command list. Treat the workflow as the independent source, including named steps like those already in this repository. Keep local environment validation separate.
- The comparison reads the workflow by its lines and not with a YAML parser, which would be a new dependency for one test (finding 2). It reads every job but the two named as bookkeeping, and a form it cannot read shows up as a missing check.
- A check whose output cannot be written fails the whole gate, which stops the others and frees its turn (finding 1).

## Confirmed Issues

### 1. A startup error leaves the gate holding its turn indefinitely — MEDIUM

- **Location:** `scripts/gate.mjs:23-32`, `scripts/lib/gate.mjs:54-72,79-91`
- **Attribution:** Introduced. Neither file exists at the merge-base. Searches with `git log -S 'await done()'` and `git log -S 'const child = spawn(command, args'` over the reviewed range both identify the sole commit above.
- **Real-world trigger:** The temporary volume cannot create a log directory, or the OS rejects a command launch synchronously. The latter is a failure class already covered by `scripts/lib/run-child.test.mjs`. The repro uses a missing temporary directory and a file in the search path to exercise these paths without filling a disk.

**Evidence**

```js
const done = await takeTurn(TURN_PORT, { print })
const failed = await runChecks(CHECKS, { print, running })
await done()
```

**Failure mode**

The child error listener is attached only after the launch returns. A synchronous throw skips it and rejects the batch. Log directory creation can reject the same batch before any spawn. The outer catch prints an error and sets the exit code, but the listening server remains open. Both runs printed their error and reached the 10 s watchdog with no exit status. The launch case printed only `gate: spawn ENOTDIR`, losing the check names. In a separate run on a shared scratch port the next gate printed its wait message and advanced only after the first was killed. See the Node documentation for [process exit](https://nodejs.org/api/process.html#processexitcode) and [closing a server](https://nodejs.org/api/net.html#serverclosecallback).

**Recommended fix**

Catch synchronous launch errors at the individual check, write the same diagnostic used for an asynchronous launch failure, finish the log and return a failed result. Give the CLI a cleanup path that releases the turn after success or failure. If a batch error occurs with children still active, stop or drain them before releasing the turn.

**Remediation brief**

- **Design intent:** Each worktree holds the machine-wide turn while its checks run. Ordinary failures belong to the named check and must leave other results visible. An infrastructure failure must report the original error, exit unsuccessfully and free the turn.
- **Full surface:** `scripts/gate.mjs:14-32` owns the running set, signal handling, turn and status. `scripts/lib/gate.mjs:29-51` supplies release and group shutdown, `:54-72` owns spawn and log completion, and `:79-104` collects outcomes. Extend `scripts/lib/gate.test.mjs:47-64,93-138` with a synchronous failure alongside a good check and a bounded CLI startup failure on an isolated port. The suite itself can run inside the real gate, so avoid waiting on its production port.
- **Must preserve:** Parallel execution, quiet successes, named failure output with both streams, the tail and full file, exit 1 on any failure, and group termination on interruption. Keep the real signal and killed-holder tests. If logging or cleanup fails too, report the original failure on stderr, retain a failing exit and ensure no live listener keeps the process running.
- **Do not touch:** The port selection and retry policy, normal signal handling, or the CI check list. The healthy handoff works as covered below.
- **Proof:** `sh docs/reviews/phon-194/repro/gate-errors.sh` must exit 0. It substitutes port zero only in a scratch copy. Both invocations must exit 1 themselves and the launch failure must name the checks. Run `pnpm test:scripts` and `pnpm gate` afterward.

### 2. A named or multiline CI check can bypass the comparison — MEDIUM

- **Location:** `scripts/lib/gate.test.mjs:28-35`
- **Attribution:** Introduced. The test is absent at the merge-base and `git log -S 'ci.matchAll'` over the reviewed range finds the sole commit above.
- **Real-world trigger:** A maintainer gives a new CI check a name for the Actions log or uses a shell block. The existing workflow uses both at `.github/workflows/ci.yml:112-113`, and `.github/workflows/warm-jest-cache.yml:49-52` puts a condition before a pnpm command.

**Evidence**

```js
const steps = [...ci.matchAll(/^\s*- run: (pnpm .+)$/gm)].map(([, step]) => step)
```

**Failure mode**

The pattern requires the list marker and command on the same line. Adding `pnpm build` after lint in a scratch workflow failed the real test as an inline step. The same command under a name or in a block left it green. Both are [documented workflow forms](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsrun). The lint sentinel survives both omissions.

**Recommended fix**

Read the workflow as YAML and inspect the run steps in the check jobs independently of key order. Account for each check in a block, with explicit exclusions for setup and workflow bookkeeping. Fail with the unaccounted command or step when a new check cannot be compared. Use a direct test dependency if introducing a parser.

**Remediation brief**

- **Design intent:** The test compares CI's independent list with the local command vectors. Extra local privacy commands are intentional. A new CI check must cause a visible failure until the gate covers it.
- **Full surface:** Replace extraction in `scripts/lib/gate.test.mjs:28-35` and exercise the named and block forms. Compare against `scripts/lib/gate.mjs:9-17`. Workflow inputs are `.github/workflows/ci.yml:40-42,60-63,79-86,102-103,112-119`. If adding a dependency, update root `package.json` dev dependencies and `pnpm-lock.yaml` together.
- **Must preserve:** Keep the real workflow read, the nonempty check, both filtered package tests, installation exclusions, and the one-way comparison that permits extra local checks. Unreadable or unsupported check syntax should fail visibly. Keep the current test name for the saved command or update its selector together with the test.
- **Do not touch:** The live workflow, the worker limits, or today's gate commands. The build is only a probe.
- **Proof:** `sh docs/reviews/phon-194/repro/ci-drift.sh` must exit 0 and report all three forms caught. It runs only the comparison test against temporary workflow copies. Then run `pnpm test:scripts`.

### 3. Comment hygiene — LOW

- **Introduced** in the sole reviewed commit, verified with `git log -S 'every check below but the build'`. At `README.md:21`, replace “every check below but the build” with “the CI checks for lint, types, scripts, server and app”. The separate `pnpm env:check` at line 29 is outside the gate. Keep the rest of the sentence about privacy checks.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- A killed holder leaving a stale lock. The existing kill test passed, and the second process in the startup repro proceeded when the stuck holder was killed. Finding 1 concerns a holder that stays alive.
- Lost ordinary child failures. The suite exercises nonzero exit, signal death, a missing executable reported asynchronously, and long output with the complete file retained. Those cases passed.
- Worker count drift. The diff changes only the two Vitest deadlines. The app already uses a 60 s Jest timeout. The server's elapsed-time assertions around rate limiting measure behavior separately.
- Both root instruction files exist on the base and branch. `CLAUDE.md:1` imports `AGENTS.md` verbatim through `@AGENTS.md`. There is no competing instruction set.

## Minor / nits

None beyond item 3.

## Test quality

Seven tests added. All reached a failing assertion with stubbed behavior, and all passed on the branch. The base module is absent, so a direct base pass count is unavailable. No removal-only tests, self-derived expectations, mocked units, call-only checks or snapshots. Keep the concurrency handshake, exit and output checks, process-group test and both lock tests. Strengthen the error and workflow coverage in items 1 and 2.

## Before opening the PR

- **CI readiness:** All seven local checks passed. Rerun both saved proofs and the gate after remediation.
- **Commit hygiene:** Only the review and two scratch-based repro scripts belong in this review record. No generated logs, checkout copies or implementation edits.
- **Likely reviewer asks:** Show that another worktree can proceed after a setup failure and that new CI steps cannot disappear from the comparison.

## Verdict

**Not ready.** Fix 1 and 2 before opening the PR. Item 3 can follow separately. Zero critical, zero high, two medium and one low.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                        | Proof                                                                      | Comments added | Verify verdict               |
| ---------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------- | ---------------------------- |
| 1 (MEDIUM) | `a825bad` phon#194 pre-PR review 1 finding 1: a gate that could not start its checks kept its turn            | red to green: `sh docs/reviews/phon-194/repro/gate-errors.sh`, and 3 tests | 1              | fixed                        |
| 2 (MEDIUM) | `da3f418` phon#194 pre-PR review 1 finding 2: a named or multiline check in CI was not compared with the gate | red to green: `sh docs/reviews/phon-194/repro/ci-drift.sh`, and 5 tests    | 3              | fixed                        |
| 3 (LOW)    | not fixed                                                                                                     |                                                                            |                | deferred, for the end report |
