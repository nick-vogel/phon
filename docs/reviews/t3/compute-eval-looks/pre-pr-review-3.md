# Pre-PR review: t3/compute-eval-looks Process cleanup after history evals (adversarial)

**Branch:** `t3/compute-eval-looks` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, "Merge pull request #235 from nick-vogel/t3/history-evals-harness")
**Reviewed at:** HEAD `686be5b7c3be1e4694f5400efd6e872e8831d104` ("t3/compute-eval-looks pre-PR review 2"), clean worktree, 9 files total, +505 / -14
**Reviewed against:** `docs/reviews/t3/compute-eval-looks/brief.md` (no issue), `AGENTS.md`, `.claude/rules/`, `evals/history/README.md`, `tests-can-go-red`, `test-every-fallback-path`, `whole-surface-of-a-change` and `measured-claims`.
**Date:** 2027-01-01
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                                             | Method                                                                                                                                              | Result                                                                                                                                                                                                                                                    |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                                | Verified origin, instructions, brief, merge base, caller search and clean status.                                                                   | Phon on macOS arm64. The three executable changes are `evals/history/lib/run.mjs` (+51 / -12), `evals/history-runner.test.mjs` (+78 / -1) and `evals/history.test.mjs` (+17 / -1). The other six files are the brief, two reviews and three prior probes. |
| Runner and CPU                                    | One sequential `/usr/bin/time -p pnpm test:scripts evals/history-runner.test.mjs` per revision on this Mac, base first in a temporary scratch tree. | Base 29/29, 14.65 s user + 27.53 s system, 14.39 s elapsed. HEAD 32/32, 14.08 s user + 13.51 s system, 17.23 s elapsed. Lower CPU in this sample, longer elapsed time. Test counts differ.                                                                |
| Other changed suite                               | `pnpm test:scripts evals/history.test.mjs`                                                                                                          | 71/71 passed.                                                                                                                                                                                                                                             |
| Public tree and probes                            | `pnpm check:private --range origin/main..HEAD`, `git diff --check 6d2423a..HEAD`, Biome on the four new scripts                                     | Passed.                                                                                                                                                                                                                                                   |
| 1. Grader hands off during the scan               | `handoff.mjs` schedules the handoff immediately before the real folder lookup.                                                                      | Broke on HEAD, passed on base.                                                                                                                                                                                                                            |
| 2. Loss of every age list                         | `group-fallback.mjs` records signals while the real targeted test runs. Also injected failures for every group signal in a separate run.            | Broke. The test passed in both runs. The leader died by PID and the group never received the required escalation.                                                                                                                                         |
| 3. Wall clock moves back before the worker starts | `clock-back.mjs` shifts the runner's wall clock back 120 s and launches a marked worker in another folder.                                          | Broke on HEAD, passed on base.                                                                                                                                                                                                                            |
| 4. Two copies of the same helper                  | `overlap.mjs` keeps the other copy in a different folder while running the targeted test.                                                           | Broke. The negative assertion failed while the neighbour was alive.                                                                                                                                                                                       |
| 5. Unrelated sibling                              | Runner suite, same path prefix with one extra character.                                                                                            | Held. Only the marked worker in scope ended.                                                                                                                                                                                                              |
| 6. Session vanishes or changes group              | Runner suite, detached child, exited shell, different folder and inherited pipes.                                                                   | Held. No recorded worker was left alive.                                                                                                                                                                                                                  |
| 7. New child during termination                   | Runner suite, session starts a command in its termination handler.                                                                                  | Held. Both recorded processes ended.                                                                                                                                                                                                                      |
| 8. Sleep in the middle of listing                 | Runner suite, one day added to the clock and elapsed times during the list.                                                                         | Held in the simulation. No physical suspend.                                                                                                                                                                                                              |
| 9. One list failure                               | Runner suite, first age lookup exits unsuccessfully, next lookup uses real processes.                                                               | Held. Marked worker ended.                                                                                                                                                                                                                                |
| 10. Grader on completion and interruption         | Runner suite, ordinary grader worker on completion and stop.                                                                                        | Held for the stable worker, distinct from attack 1.                                                                                                                                                                                                       |
| 11. Elapsed-time boundaries                       | Parsed 766 real elapsed times on this Mac and checked eight values from zero through 1,000 days including minute, hour and day transitions.         | Held. All real values were nonnegative integers and all eight expected totals matched.                                                                                                                                                                    |

**Overall:** The runner used less CPU in the measured run. It can still return success with a live grader child, and the test for loss of the process list can pass with the entire group fallback disabled. Fix those two before merging. All runtime probes used local stand-ins.

## Confirmed Issues

### 1. A grader can leave a new process running between the snapshot and the folder check — MEDIUM

- **Location:** `evals/history/lib/run.mjs:279-283,459-476`
- **Attribution:** Introduced. `git show 6d2423a:evals/history/lib/run.mjs` at 249-250 lists current folders and environments across the machine on macOS. `git log --oneline --reverse -S'const list = pids.join' 6d2423a..HEAD` identifies `d5b6aff` ("Look only at young processes when an eval session ends"). The identical probe passed on base.
- **Real-world trigger:** A grader returns while a background launcher in its tree is starting a server. The launcher exits as soon as it starts the server. No session environment mark is required for grader work.

**Evidence**

```js
const list = pids.join(',')
const folders = read('lsof', ['-a', '-d', 'cwd', '-Fpn', '-p', list]).matchAll(
  /^p(\d+)\nfcwd\nn(.*)$/gm,
)
const environments = read('ps', ['-Eww', '-o', 'pid=,command=', '-p', list]).split('\n')
```

**Failure mode**

The snapshot includes the launcher. By the time the folder check runs, only its child remains. Neither filtered lookup can see that child. At line 466 the first empty result ends cleanup. The probe waits for the child to record its PID before forwarding the lookup, then confirms the child is still alive a second after cleanup. The caller can now remove the very folder it needs to find that process.

**Recommended fix**

Require a fresh confirming scan before accepting an empty result in folder cleanup. Reset the confirmation on a match or a failed list. Keep the retry bound and surface inconclusive exhaustion before the caller removes the tree. Make the confirmation immediate so it adds no fixed sleep on an empty tree.

**Remediation brief**

- **Design intent:** The snapshot limits expensive lookups. A negative result for yesterday's PID set cannot establish that the tree is empty now. Grader workers can be independent of the session's process group.
- **Full surface:** `evals/history/lib/run.mjs:239-254,264-294,459-476` supplies and checks candidates. `evals/history/run.mjs:188-196,204,281-282,299` removes each tree and then the enclosing scratch folder. Add the handoff to `evals/history-runner.test.mjs:410-432`. The group path at `evals/history/lib/run.mjs:301-320,347-360` also uses snapshots. Keep its rescan after signalling.
- **Must preserve:** Use young candidates on ordinary scans, exclude the runner, match folder boundaries and environment marks, keep the Linux lookup and the existing error on failed listing. A failed confirmation cannot count as empty. Propagate failure to the existing cleanup warning without replacing the run's original error. Recheck CPU with the runner suite.
- **Do not touch:** Group escalation for the ordinary termination-handler case held in attack 7. Do not broaden the kill to the grader's entire group.
- **Proof:** `node docs/reviews/t3/compute-eval-looks/repro/handoff.mjs` on macOS must exit 0. It exits 1 on HEAD.

### 2. The missing-list test passes even when group signalling fails — MEDIUM

- **Location:** `evals/history-runner.test.mjs:87-107`, `evals/history/lib/run.mjs:279-283,463-469`
- **Attribution:** Introduced. The base runner test has no such case. `git log --oneline --reverse -S'Promise.all([' 6d2423a..HEAD -- evals/history-runner.test.mjs` identifies `fc20885` ("Wait once in the runner's test without a process list"), which made both cleanups run against the same tree at once.
- **Real-world trigger:** Run the changed test on this Mac. With no age list, the empty PID string still makes the installed folder lookup enumerate processes. Direct checks returned 505 process entries both with an empty selector and without any selector.

**Evidence**

```js
const [session] = await Promise.all([
  runSession({
    command: process.execPath,
    args: ['-e', began],
    cwd: root,
    prompt: '',
    minutes: 1,
  }),
  expect(endWorkIn([root])).rejects.toThrow('cannot list the processes'),
])
```

**Failure mode**

The concurrent folder sweep sent a direct kill to the session leader. The passing test recorded no group kill. A second run rejecting every group signal still passed, with two direct kills and ten rejected termination attempts. The helper's disappearance therefore gives false confidence in the fallback. This violates `tests-can-go-red` and `test-every-fallback-path`.

**Recommended fix**

Use disjoint scratch roots for the two checks. Have the stubborn helper acknowledge that it installed its handler before its parent exits, then check that exact helper as in finding 4. When the age list fails, avoid passing an empty selector to the platform tools. If retaining a best-effort folder scan on failure, request it explicitly and keep it isolated from the group test.

**Remediation brief**

- **Design intent:** A session knows its own group without a list. Its stream must survive the listing error, and a stubborn member of that group must die through the group fallback. Folder cleanup has a separate duty to report persistent failure.
- **Full surface:** `evals/history-runner.test.mjs:28-32,48-58,87-107,211-215,490-527` contains the scratch helpers, failing command, test and PID precedent. `evals/history/lib/run.mjs:264-283,340-366,417-420,459-476` contains both signal paths. The warning reaches `evals/history/run.mjs:194-196` for folder cleanup.
- **Must preserve:** Keep the successful stream, timeout flag, warning, rejecting folder call, bounded retries, two-second escalation and stream drain. Preserve best-effort recovery where possible. If signal delivery also fails, retain the original list error, bound the wait and clean up the recorded helper in test teardown even after an assertion failure. Confirm a disabled group fallback makes the test red in scratch.
- **Do not touch:** The one-failure retry passed in attack 9. Keep the two isolated checks concurrent if desired.
- **Proof:** `node docs/reviews/t3/compute-eval-looks/repro/group-fallback.mjs` on macOS reports `killedLeaderByPid: true` and `killedGroup: false` and exits 1. It must exit 0 with a group kill. It observes calls while forwarding them unchanged.

### 3. A backward clock correction can exclude a worker started after the correction — LOW

- **Location:** `evals/history/lib/run.mjs:244-253,463-466`
- **Attribution:** Introduced. Base lines 228 and 424-428 use all PIDs. `git log --oneline --reverse -S'const oldest =' 6d2423a..HEAD -- evals` identifies `d5b6aff` ("Look only at young processes when an eval session ends"). The probe passed on base.
- **Real-world trigger:** The Mac's clock is [set back](https://support.apple.com/en-am/guide/mac-help/mchl99096372/27/mac/27) by more than a minute early in a run. This needs an unusual correction. The probe simulated the clock change only in the runner and used a real worker and real process list.

**Evidence**

```js
const oldest = (Date.now() - performance.timeOrigin) / 1000 + 60
```

**Failure mode**

The [process start timestamp](https://nodejs.org/api/perf_hooks.html#performancetimeorigin) remains ahead of the corrected clock. A two-minute correction makes the cutoff negative. A zero-second-old marked process working elsewhere is excluded. Cleanup reports success, and the probe verifies that the PID remains live.

**Recommended fix**

Retain the post-list wall reading for sleep. Give the age limit a lower bound from monotonic elapsed runtime and use the unfiltered snapshot when clock readings cannot establish a safe limit. Never treat a negative cutoff as proof that nothing is left.

**Remediation brief**

- **Design intent:** Age is an optimization shared by both cleanup paths. A clock correction cannot make a newly started worker ineligible. The probe models a worker born after the change, so its own elapsed time starts at zero.
- **Full surface:** `evals/history/lib/run.mjs:239-254,301-319,459-466` and the clock cases in `evals/history-runner.test.mjs:34-74`. Both callers should use the same corrected candidate set.
- **Must preserve:** Keep ordinary age filtering, day parsing, the minute margin, the read after listing and retry on listing failure. If the fallback cannot obtain a list, preserve the existing warning and rejection. Test elapsed time after a backward correction as well as immediately after it.
- **Do not touch:** The elapsed parser passed attack 11. Using uptime alone would lose attack 8's sleep coverage.
- **Proof:** `node docs/reviews/t3/compute-eval-looks/repro/clock-back.mjs` exits 1 on HEAD and must exit 0 after correction.

### 4. A second copy of the helper fails an unrelated test run — LOW

- **Location:** `evals/history-runner.test.mjs:91-92,106-107`
- **Attribution:** Introduced. The base test at 412-415 embeds a per-test PID path. `git log --oneline --reverse -S'inFolder' 6d2423a..HEAD -- evals` identifies `231eec6` ("t3/compute-eval-looks pre-PR review 1 findings 1 and 2: read the clock after the list, and end a session also without one").
- **Real-world trigger:** A second targeted test in another worktree still has its helper alive when this run checks for leftovers.

**Evidence**

```js
const inFolder = spawnSync('/bin/ps', ['-axo', 'command='], { encoding: 'utf8' }).stdout
expect(inFolder).not.toContain(`-e ${stubborn}`)
```

**Failure mode**

The assertion reads every command on the machine. An identical helper in a different folder caused this assertion to fail. The unrelated helper remained alive as required.

**Recommended fix**

Record the helper PID in its unique scratch folder after installing its handler. Require that record and check liveness of that PID alone. Use the same record for failure cleanup.

**Remediation brief**

- **Design intent:** Prove that a particular session's worker ran and ended. A different test's process must neither fail this assertion nor be killed by it.
- **Full surface:** `evals/history-runner.test.mjs:87-107` and the shared helper candidates at 211-215 and 490-527. Coordinate with finding 2.
- **Must preserve:** Check the stream, warning and error. A missing readiness record must fail the test. Bound any readiness wait, and keep teardown scoped to the worker even if the test fails.
- **Do not touch:** The real sibling-folder guard held in attack 5. Do not change runtime matching to make a test-wide command search pass.
- **Proof:** `node docs/reviews/t3/compute-eval-looks/repro/overlap.mjs` exits 1 with the negative assertion and a live neighbour. It must exit 0 while the neighbour remains alive.

## Reviewed and Dismissed

- held: 5. The runner suite kept a similarly named sibling alive while ending the marked process.
- held: 6. The real runner with stand-in sessions handled independent groups, inherited output, changed folders and an exited shell.
- held: 7. The existing termination-handler fixture started a late child and both processes ended.
- held: 8. Simulating a day of sleep during the list kept the worker eligible.
- held: 9. A first unsuccessful age listing recovered on the next lookup.
- held: 10. A stable grader worker was removed on normal completion and interruption.
- held: 11. The parser handled the sampled real rows and all eight elapsed boundaries. It has no asynchronous state or independent retry path.

## Verdict

Two MEDIUM merge blockers (1 and 2), two LOW follow-ups (3 and 4), zero HIGH and zero CRITICAL. Recheck the four probes and both changed suites after remediation. The CPU comparison measures one run per revision on this Mac only.
