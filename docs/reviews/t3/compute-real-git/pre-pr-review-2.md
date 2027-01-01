# Pre-PR review: Phon script tests on macOS (adversarial)

**Branch:** `t3/compute-real-git` vs `origin/main` at merge base `6d2423a6abcd9cad2b44107d77924a34e7b4877d` (Merge pull request #235 from nick-vogel/t3/history-evals-harness)

**Reviewed at:** HEAD `642a842f1929a9d8dfe795a54e6a65d06d4ef97a` (t3/compute-real-git pre-PR review 1), clean checkout. Four files, +162 / -0. The branch adds 13 lines to `vitest.config.mjs`. Under `docs/reviews/t3/compute-real-git/` it adds `brief.md` (+21), `pre-pr-review-1.md` (+95) and `repro/git-version.sh` (+33). The previous review and its proof were outside the attack.

**Reviewed against:** [Branch brief](brief.md), `AGENTS.md`, `.claude/rules/` and the global review rules. No issue.

**Date:** 2027-01-01

**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                              | Method                                                                                                                                                        | Result                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Checkout and base                  | Verified both checkouts name the Phon origin, compared instructions, checked the branch and merge base, verified the cited commits and ran review-source      | Correct repo, brief only, no starting changes                                                                                 |
| Attribution                        | Read the base config and searched the range for the new lookup and PATH setting                                                                               | Both first appear in `ae4dbbd` (Start git itself in the script tests, not macOS's launcher)                                   |
| Two installed Git versions         | Used the Command Line Tools helper setting with Xcode selected. Compared the repo helper's answer before and after applying the real config on each revision  | Broke, #1                                                                                                                     |
| A helper with its own Node runtime | Ran a custom Git command, then the script test helper with the same environment on both revisions                                                             | Broke, #2                                                                                                                     |
| Git unavailable during collection  | Ran just the JSONC tests with an absolute Node path and an empty search directory on both revisions                                                           | Broke, #3                                                                                                                     |
| Mac CPU and test results           | Ran `/usr/bin/time -p pnpm test:scripts` once per revision in separate scratch trees, base first                                                              | Held. Both passed 310 tests in 16 files. Base used 42.05 s user and 51.22 s system. HEAD used 32.83 s user and 34.87 s system |
| Normal Mac tools                   | Compared Git versions and shell lookup for node, pnpm, sleep, kill, grep, sh, bash, zsh and sops before and after applying the test environment               | Held. Xcode Git 2.54.0 ran directly. Other lookups matched                                                                    |
| Concurrent selections              | Loaded HEAD in two processes simultaneously with different developer directories                                                                              | Held. Command Line Tools ran 2.50.1 and Xcode ran 2.54.0. Neither import changed its parent environment                       |
| Duplicate prefix                   | Started with the Xcode helper directory already first                                                                                                         | Held. Same Git and other tool choices                                                                                         |
| Missing helper directory           | Set the Git helper path to a nonexistent directory with a space                                                                                               | Held for version lookup. The launcher still supplied 2.54.0                                                                   |
| Linux condition                    | Preloaded Vitest on macOS, then set the process platform to Linux, enabled CI and supplied a PATH with duplicates, spaces, Unicode, an empty entry and no Git | Held. PATH matched byte for byte and the worker limit was four. This covers the config branch only                            |
| Gate, CI and script scope          | Compared the file list to the merge base and traced the test command                                                                                          | Cleared. The only changed executable configuration is the root Vitest config                                                  |

**Overall:** On this Mac the ordinary run passed and used 67.70 CPU seconds against 93.27 on the base. One pair of runs cannot predict the saving on other machines. The version promise fails when Git's helper setting points at another installation. Keep the caller's search path whenever the shortcut cannot preserve the selected tools.

## Confirmed Issues

### 1. The script tests can run a different installed Git — MEDIUM

- **Location:** `vitest.config.mjs:9-12,23`
- **Attribution:** Introduced. `git show 6d2423a:vitest.config.mjs` leaves the worker search path inherited. `git log -S'pathOfTests' 6d2423a..HEAD -- vitest.config.mjs` identifies `ae4dbbd`.
- **Real-world trigger:** A Mac has Xcode and Command Line Tools at different versions. A shell or parent tool exports the latter's Git helper directory while the launcher selects Xcode. A developer runs the script suite and silently checks a different Git than the scripts use outside the suite. This directly violates the brief's version requirement.

**Evidence**

```js
const gitFolder = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
return `${gitFolder}:${process.env.PATH}`
```

**Failure mode**

[Git documents the helper directory override](https://git-scm.com/docs/git#Documentation/git.txt---exec-pathltpathgt). The base and the calling shell both returned Apple Git 2.54.0. Applying HEAD's environment changed the real `gitIn` result to Apple Git 2.50.1. Both installations were present on the test Mac. The probe uses the actual config and helper in one process.

**Recommended fix**

Skip the shortcut when `GIT_EXEC_PATH` is defined. Limit the optimization to the Apple launcher and an unambiguous absolute helper directory containing its matching executable. If the caller already picked another Git, or discovery or version verification fails, retain the original search path. Leave the override itself intact.

**Remediation brief**

- **Design intent:** [Vitest supplies the test environment to workers](https://vitest.dev/config/env). This shortcut should remove launcher overhead while keeping the caller's selected tools. The helper directory can be chosen independently of the executable.
- **Full surface:** Change only `vitest.config.mjs:1,9-13,23`. The shared entry is `package.json:15`, reached by `scripts/lib/gate.mjs:15` and `.github/workflows/ci.yml:63`. Consumers include `scripts/lib/scratch-repo.mjs:19-29`, `scripts/lib/scratch-tree.mjs:25`, `scripts/check-private-terms.mjs:36,61`, `scripts/check-release-tag.mjs:81`, `scripts/check-rollback-target.mjs:116`, `evals/history-runner.test.mjs:23,40`, `evals/history.test.mjs:169,172,184,248`, `evals/history/lib/checks.mjs:21` and `evals/history/lib/run.mjs:24,68`. No caller needs a separate fix.
- **Must preserve:** Direct launch for stock Xcode and Command Line Tools, original PATH elsewhere, both test globs, shared isolation setting, timeout and two local or four CI workers. Run `pnpm test:scripts` including the privacy, tag, rollback, scratch tree and history suites. Verify the normal Mac still bypasses the launcher. If a later Git operation on the original PATH fails, that real error must remain visible.
- **Do not touch:** The scripts, gate or CI. See the scope check below. Keep the distinct developer directory choices from the concurrent run.
- **Proof:** On a Mac with Xcode selected and the separate Command Line Tools Git at a different version, run `node docs/reviews/t3/compute-real-git/repro/selection.mjs`. The version equality assertion passes on the base and fails on HEAD. Matching installations cannot demonstrate the mismatch.

### 2. A Git helper directory can change the Node runtime used by scripts — LOW

- **Location:** `vitest.config.mjs:11-12,23`
- **Attribution:** Introduced. The base config at lines 7-15 sets no test environment. The range search for `env: { PATH: pathOfTests() }` identifies `ae4dbbd`.
- **Real-world trigger:** A custom Git command shares its helper directory with a separate Node runtime. The fixture creates that arrangement. No repo command was found that installs it, so this is capped at LOW.

**Evidence**

```js
env: { PATH: pathOfTests() },
```

**Failure mode**

The custom Git command ran Node v24.16.0 on both revisions. The repo's `runIn` launched v26.3.0 before and after loading the base config. HEAD changed that child from v26.3.0 to v24.16.0 even though the helper directory contained no Git executable.

**Recommended fix**

Use the override guard in #1 before any lookup. A version comparison by itself would miss this case because the original Git still resolves. Keep custom helper directories out of the worker PATH.

**Remediation brief**

- **Design intent:** Git should still find its custom command through its own setting. Other children should keep the same runtime that the developer selected.
- **Full surface:** The shared fix belongs in `vitest.config.mjs:9-12,23`. The probe exercises `scripts/lib/scratch-repo.mjs:33-39`, used at `scripts/check-private-terms.test.mjs:53`, `scripts/check-release-tag.test.mjs:47` and `scripts/check-rollback-target.test.mjs:110`. Bare Node also appears at `scripts/lib/gate.test.mjs:180,250`, `scripts/smoke-check.test.mjs:58` and `evals/history/tasks/write-the-missing-tests/grade.mjs:65`.
- **Must preserve:** Keep the custom Git command working, including if its own runtime fails. Leave the original PATH intact in that case and let the command report its error. Rerun the suites above and the ordinary Mac tool lookup.
- **Do not touch:** Child command names, launch helpers or runtime versions. The normal Mac lookup below held.
- **Proof:** With Homebrew Node 24 installed under `/opt/homebrew/opt/node@24` and Node 26 selected, run `sh docs/reviews/t3/compute-real-git/repro/helper-tools.sh`. It checks the runtime through the real helper on both sides of the environment change.

### 3. A missing Git stops tests that never call it — LOW

- **Location:** `vitest.config.mjs:11,23`
- **Attribution:** Introduced. The base config imports only Vitest. The range search for `execFileSync('git', ['--exec-path']` in that file identifies `ae4dbbd`.
- **Real-world trigger:** An editor launches one parser suite on a Mac using an absolute Node executable and a restricted search path. The whole script suite already requires Git, so the added failure is limited to focused runs.

**Evidence**

```js
const gitFolder = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
```

**Failure mode**

All six JSONC tests passed on the base. HEAD exited 1 with `spawnSync git ENOENT` during config loading before collecting a test.

**Recommended fix**

Treat discovery as optional. Use a bounded probe and return the inherited PATH on a spawn error, nonzero exit, signal, timeout or unusable result. Limit that handling to the optimization. Keep failures from actual test commands visible.

**Remediation brief**

- **Design intent:** Configuration runs before the test filter can isolate work. A failed optimization must leave unrelated suites runnable.
- **Full surface:** Handle the import and lookup at `vitest.config.mjs:1,9-13,23`. The root command at `package.json:15` collects `scripts/lib/jsonc.test.mjs:5-43` alongside Git-dependent suites.
- **Must preserve:** Keep successful discovery and the Linux condition. Run the JSONC proof and `pnpm test:scripts`. Also check that a Git-dependent test still surfaces its original failure when Git is unavailable after the fallback. No subprocess failure should trigger a second toolchain selection.
- **Do not touch:** JSONC tests, their filter, worker counts or gate wiring. See the Linux and scope checks below.
- **Proof:** On macOS run `sh docs/reviews/t3/compute-real-git/repro/without-git.sh`. It invokes the installed runner on the single parser suite. All six must pass.

## Reviewed and Dismissed

- held: Both timed Mac runs passed 310 tests. HEAD used less total user plus system CPU in this pair.
- held: Stock Xcode ran the same Git directly. The nine other shell lookups matched.
- held: Simultaneous Xcode and Command Line Tools processes each kept their own version and left the importing environment alone.
- held: An already leading Git directory did not change the selected tools.
- held: A nonexistent helper directory still allowed the original Git version query.
- held: The simulated Linux condition preserved every PATH entry without calling Git and selected four CI workers. No native Linux run was made.
- cleared: `package.json:15`, `scripts/lib/gate.mjs:15` and `.github/workflows/ci.yml:63` still use the same suite. The diff contains no changes to these callers, the scripts or the evals.

## Verdict

One MEDIUM, two LOW, zero HIGH and zero CRITICAL. Block merge on #1. Track #2 and #3 as follow-ups. The same early return can close #1 and #2 together.
