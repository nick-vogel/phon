# Pre-PR review of t3/compute-eval-looks

**Branch:** `t3/compute-eval-looks` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `d5b6aff593cb3161e22a3f750b8945f8d0b6f762` (Look only at young processes when an eval session ends), 0 uncommitted files, 0 untracked files, 3 files total, +67 / -9
**Reviewed against:** `docs/reviews/t3/compute-eval-looks/brief.md` (no issue), the repository rules and the global review rubric. Fresh review of the entire branch.
**Date:** 2027-01-01
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                  | Method                                                                                                                                                                                                                                  | Result                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and attribution  | Local merge-base, full working diff, status, commit log, `git cat-file -t` on both revisions                                                                                                                                            | One commit. Only the brief, process cleanup and the parser tests changed.                                                                                                              |
| CPU and behavior       | One timed `/usr/bin/time -p pnpm test:scripts evals/history-runner.test.mjs` per revision on this Mac, base first. Used the same temporary fixture of runner files from `git show` and installed dependencies, swapping only `run.mjs`. | Both passed 29/29. Base used 14.59 user + 27.41 system = 42.00 CPU seconds. HEAD used 13.25 + 12.15 = 25.40 CPU seconds. One pair gives a direction for this file only.                |
| Scripts                | `pnpm test:scripts` in the reviewed checkout                                                                                                                                                                                            | 314/314 across 16 files. Includes detached groups, lost parents, changed folders, work started during shutdown, interrupted graders and a sibling folder.                              |
| Test audit             | Ran the four new cases with `pnpm test:scripts evals/history.test.mjs -t 'reads the age'` in the temporary fixture                                                                                                                      | Base lacks the export. A zero-returning stub produced four assertion failures. All four passed on HEAD.                                                                                |
| Timing and scan errors | Ran the three repro commands below against HEAD and the extracted base module on macOS                                                                                                                                                  | All three failed on HEAD and passed on base. Used a delayed real process listing and a one-time failed listing. No physical sleep, system clock change or live paid session.           |
| Static checks          | `git diff --check origin/main`, Biome on the changed modules, `pnpm check:private --range origin/main..HEAD`                                                                                                                            | Passed. Biome rejected a path outside its project when checking temporary scripts. Checked the preserved repros in the project instead.                                                |
| Limits                 | Reviewed the Linux path through the shared filter and the two cleanup callers                                                                                                                                                           | No Linux execution, full base checkout, app/server typecheck, full gate or infrastructure runs. These changes are confined to script modules. No shared pure computation was replaced. |

**Overall:** The runner used less CPU in the paired run. Both cleanup paths depend on a snapshot whose age can be stale or whose rows can be missing. Fix the two MEDIUM regressions before opening the PR.

## Approach decisions

- Keep the shared process scan and the narrower folder and environment lookups. Apply the age cutoff after the snapshot returns, then use the same ownership checks as today.
- Treat a failed listing separately from a successful listing with no owned work. Keep the bounded retries in `endGroups` and `endWorkIn`, the direct group signal and the cleanup diagnostic in `remove`.

## Confirmed Issues

### 1. A pause during the scan can leave a marked process running — MEDIUM

- **Location:** `evals/history/lib/run.mjs:240-247`, `444-449`
- **Attribution:** Introduced. `git show origin/main:evals/history/lib/run.mjs` at lines 270 and 424 shows the unfiltered lists. `git log -S'secondsOf(elapsed) <= oldest' origin/main..HEAD` identifies the reviewed commit.
- **Real-world trigger:** A Mac sleeps after the runner samples its clock but before the process listing measures elapsed time. For a child started near runner startup, a pause longer than the one-minute allowance can be enough. A child started later needs a longer pause.

**Evidence**

```js
const oldest = (Date.now() - performance.timeOrigin) / 1000 + 60
return read('ps', ['-axo', 'pid=,ppid=,pgid=,etime='])
  .trim()
  .split('\n')
  .map((line) => line.trim().split(/\s+/))
  .filter(([, , , elapsed]) => secondsOf(elapsed) <= oldest)
```

**Failure mode**
The repro starts a marked child in `/` and delays the first listing by 65 seconds before executing the real `ps`. The cutoff stays near 60 seconds while the child's age reaches 65. Folder matching cannot identify this child. The environment lookup misses it and `endWorkIn` returns with the child alive. The repro kills it in teardown. A later sweep of the whole run can catch a miss in an earlier sweep, but the last sweep has no such backstop.

**Recommended fix**
Read the listing into a local variable first. Calculate the cutoff immediately after the synchronous read, then filter the returned rows. Add a fast regression that advances the clock across the read while keeping the child younger than the runner.

**Remediation brief**

- **Design intent:** Age limits the cost of the scan. A child must remain eligible even when the machine suspends during the scan. The wall-clock origin is documented in [Node's timing API](https://nodejs.org/api/perf_hooks.html#performancetimeorigin) and Apple's [elapsed-time formatter](https://github.com/apple-oss-distributions/adv_cmds/blob/main/ps/print.c) samples the clock when formatting the row.
- **Full surface:** Change the shared read at `evals/history/lib/run.mjs:240-247`. Verify both consumers at `293-311` and `444-458`, including the final call through `evals/history/run.mjs:188-204` and `298-300`. Add coverage beside `evals/history-runner.test.mjs:303-319`.
- **Must preserve:** The clock allowance, day/hour parsing in `evals/history.test.mjs:370-378`, PID narrowing on a normal scan, the runner's own group exclusion, and the runner tests for detached children and sibling paths. If the read fails, use finding 2's path.
- **Do not touch:** Keep the folder and marker boundaries described under Reviewed and Dismissed. Do not make age proof of ownership.
- **Proof:** From the repository root on macOS, `node docs/reviews/t3/compute-eval-looks/repro/scan.mjs` takes about 65 seconds. HEAD reports `null !== 'SIGKILL'`. Require exit 0 and rerun the timed runner suite.

### 2. An empty process listing aborts cleanup — MEDIUM

- **Location:** `evals/history/lib/run.mjs:225-230`, `242-246`
- **Attribution:** Introduced. The base reader also returned an empty string on failure, but neither base caller invoked the elapsed-time parser. `git log -S'function secondsOf' origin/main..HEAD` identifies the reviewed commit.
- **Real-world trigger:** The system cannot start the listing command or the command fails to read the process table during shutdown. Apple's [process listing implementation](https://github.com/apple-oss-distributions/adv_cmds/blob/main/ps/ps.c) includes a failed system query that returns without rows. The repro injects a single failed command, without exhausting machine resources.

**Evidence**

```js
spawnSync(command, args, { encoding: 'utf8', maxBuffer: Number.POSITIVE_INFINITY }).stdout ?? ''
```

```js
const [clock, days = 0] = elapsed.split('-').reverse()
```

**Failure mode**
An empty string becomes one row with no fourth field. Both repros throw a TypeError reading `split` on undefined. A successful stand-in session that printed 42 exits the runner with status 1. Direct folder cleanup also rejects before signaling its marked child. In the CLI, `remove` catches this rejection and skips the directory removals in the same try block.

**Recommended fix**
Have the process-list reader check the command result and row completeness before parsing. Retry a missing snapshot within a bound. If no usable snapshot arrives, still signal the known session group, retain the first scan error for a cleanup diagnostic and avoid signaling unknown PIDs or treating the scan as clean. Test transient and persistent failure separately.

**Remediation brief**

- **Design intent:** Session shutdown knows the detached leader even before discovery. Other groups and grader children need positive ownership evidence. A discovery failure must leave the original session result or billing error available.
- **Full surface:** Handle listing failure at `evals/history/lib/run.mjs:225-247`, carry the outcome through `293-311`, `326-352` and `444-458`. Check the exit and timeout handlers at `402-415` and the warning and final sweep at `evals/history/run.mjs:188-204`. Add coverage at `evals/history-runner.test.mjs:303-319` and beside the shutdown cases at `380-456`.
- **Must preserve:** The existing group exclusion, normal TERM then KILL escalation, bounded cleanup, stream draining and sibling protection. If all retries fail, report the original scan failure once, keep the direct group shutdown available and leave the enclosing cleanup able to try again. Do not retry indefinitely or silently substitute an empty PID set.
- **Do not touch:** Leave ordinary folder matching and the platform-specific marker checks intact. A missing age is not a reason to manufacture a PID.
- **Proof:** Run `node docs/reviews/t3/compute-eval-looks/repro/empty-session.mjs` and `node docs/reviews/t3/compute-eval-looks/repro/scan.mjs --empty` on macOS. Both must exit 0 after one failed listing. Add a persistent failure test that checks the diagnostic and direct group shutdown, then run `pnpm test:scripts`.

### 3. Comment hygiene — LOW, aggregated

- `evals/history/lib/run.mjs:236-237` (introduced) claims a tenfold cost without a source or date. Remove that sentence or cite a dated comparison of folder lookups. The runner timings above measure the whole test file and cannot establish that ratio.

## Needs Further Investigation

None beyond the execution limits above.

## Reviewed and Dismissed

- Sleep completed before the scan starts. The wall-clock calculation includes elapsed time up to that sample. Finding 1 concerns a pause across two samples.
- Overmatching a sibling folder. The existing path boundary and the live sibling-process assertion both held. Filtering by age alone never grants ownership.
- Root instruction files. Both exist on base and HEAD. `CLAUDE.md` contains only `@AGENTS.md` and introduces no competing rules.

## Minor / nits

None.

## Test quality

One new table with four cases, zero green against the stub, zero removal or tautology shapes. Fixed expected values exercise the real parser. The table cannot detect when the caller samples the clock or how it handles a failed listing. Cover those at the cleanup boundary.

## Before opening the PR

- **CI readiness:** The ordinary scripts and focused lint checks passed. Require the repros to pass and repeat the CPU comparison after remediation.
- **Commit hygiene:** Keep the review and proofs together. No application files changed during review.
- **Likely reviewer ask:** Demonstrate both transient recovery and bounded behavior when the listing stays unavailable.

## Verdict

Not ready to open a PR. Findings 1 and 2 block it. Finding 3 can follow separately. Counts are 0 CRITICAL, 0 HIGH, 2 MEDIUM and 1 LOW.
