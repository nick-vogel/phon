# Pre-PR review of t3/compute-real-git

**Branch:** `t3/compute-real-git` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)  
**Reviewed at:** HEAD `ae4dbbded75f31ad11464c51354856a8b0554eb6` (Start git itself in the script tests, not macOS's launcher). No uncommitted or untracked files. Two files total, +34 / -0.  
**Reviewed against:** `docs/reviews/t3/compute-real-git/brief.md`, `AGENTS.md`, `CLAUDE.md`, the global review rules and `.claude/rules/`. Fresh review, brief only.  
**Date:** 2027-01-01  
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                      | Method                                                                                                                                                                                                                | Result                                                                                                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                      | Compared the merge-base with the working tree and read the gate and CI callers                                                                                                                                        | Only the brief and root Vitest config changed. The script and eval globs, isolation, worker counts and timeout are intact.                                                                                                               |
| Mac script suite           | Timed one sequential pair with `/usr/bin/time -p` on this Mac. Ran `pnpm test:scripts --config` with a temporary copy byte-identical to the merge-base config, then `pnpm test:scripts` at HEAD in the same checkout. | Both passed 310 tests in 16 files. User plus system CPU was 38.60 + 42.74 = 81.34 seconds on the first run and 32.19 + 34.70 = 66.89 seconds on the second. This pair includes order and cache effects. It cannot isolate launcher cost. |
| Normal executable lookup   | Imported the config and spawned children with its test environment, then checked a real worker                                                                                                                        | The default launcher and direct Xcode Git both reported Apple Git-157. With Command Line Tools first, both lookups reported Apple Git-155. Node, pnpm, sh, sleep and kill resolved as before.                                            |
| Inherited helper directory | Started a login shell from a Command Line Tools Git alias and ran a temporary Vitest test with each config. Repeated with the [saved probe](repro/git-version.sh).                                                    | Base passed. HEAD ran Apple Git-155 where the caller ran Apple Git-157. See finding 1.                                                                                                                                                   |
| Linux                      | Imported the config with the platform set to Linux and asserted exact equality with the incoming PATH                                                                                                                 | Passed in simulation. Native Linux CI was unavailable on this Mac.                                                                                                                                                                       |
| Static checks              | `git diff --check 6d2423a6`, `pnpm exec biome check vitest.config.mjs`, `pnpm check:private --range origin/main..HEAD`                                                                                                | Passed. No workspace builds were needed for the root suite. App and server suites, full typecheck and the aggregate gate were outside this configuration review.                                                                         |
| New test audit             | Checked the complete file list                                                                                                                                                                                        | No tests added or modified. No shared computation changed.                                                                                                                                                                               |

**Overall:** Ready to open a PR with one low-priority follow-up. CPU use was lower in the measured pair. The same-version requirement holds for the default Mac setup but fails when a shell inherits a helper directory from another Git installation.

## Approach decisions

- Keep the optimization local to the root test environment. Respect an inherited helper selection by leaving PATH alone in that case. This follows the existing early return for non-Mac systems and keeps environment selection at the caller, as in `scripts/lib/repo-root.mjs`.

## Confirmed Issues

BEGIN FINDINGS

### 1. An inherited helper directory can switch the Git version used by the tests

severity: LOW
verified: confirmed
where: vitest.config.mjs:9-12,23
evidence: The saved worker test passed with the merge-base config. At HEAD the shell selected Apple Git-157 and the worker ran Apple Git-155. See repro/git-version.sh.
END FINDINGS

**Attribution:** Introduced. `git show 6d2423a6:vitest.config.mjs` has no PATH override. `git log --reverse -S'pathOfTests' 6d2423a6..HEAD` identifies the single reviewed commit above.

**Real-world trigger:** A developer with both Xcode and Command Line Tools starts a login shell through a Git alias. Git exports its helper directory. The shell can reorder PATH and select a different Git while retaining that directory. This requires two installations and affects local test fidelity. No application failure was observed.

**Evidence**

```js
const gitFolder = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
return `${gitFolder}:${process.env.PATH}`
```

[Git's command reference](https://git-scm.com/docs/git#Documentation/git.txt---exec-pathltpathgt) documents that `GIT_EXEC_PATH` controls the reported directory. [Vitest's test environment](https://vitest.dev/config/env) passes the new PATH to workers, where [Node uses it for command lookup](https://nodejs.org/api/child_process.html). These are vendor docs, rung 3.

**Failure mode:** The login shell resolved Git 2.54.0 through `/usr/bin/git`. Its inherited helper directory contained Git 2.50.1. Moving that directory to the front changed the worker's Git to 2.50.1. The saved probe supplies the same inherited value directly, without depending on shell startup files.

**Recommended fix:** Extend the early return in `pathOfTests()` to cover an inherited `GIT_EXEC_PATH`, including an empty value.

```diff
-  if (process.platform !== 'darwin') return process.env.PATH
+  if (process.platform !== 'darwin' || process.env.GIT_EXEC_PATH !== undefined) return process.env.PATH
```

**Remediation brief**

- **Design intent:** Optimize Git startup only when the selected installation supplies its own helper location. With a caller override, preserve both the original executable search order and the caller's helper setting.
- **Full surface:** Change the guard at `vitest.config.mjs:10` and qualify the Mac description at lines 4-8. Keep the single injection at line 23. Both `scripts/lib/scratch-repo.mjs:27` and `evals/history-runner.test.mjs:40` resolve Git by name. Neither needs a separate fix.
- **Must preserve:** Keep the direct Git path for ordinary Mac runs and exact PATH on Linux. An inherited override deliberately forgoes this speedup. If the caller's Git or its helpers fail, allow the original child failure to surface. Do not catch it or redirect to a different installation.
- **Do not touch:** Keep the gate, CI workflow, script helpers, worker limits and explicit child environments unchanged. See the dismissals below.
- **Proof:** On a Mac with Xcode selected and a different Command Line Tools Git, run `sh docs/reviews/t3/compute-real-git/repro/git-version.sh`. It exits 1 at HEAD and must exit 0 after remediation. Pass a second installation's Git executable as argument 1 if needed. Exit 2 means the prerequisites are missing. Repeat `pnpm test:scripts` without an override.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The stock Xcode helper directory also contains Scalar and Git subcommands. The suite never invokes Scalar by name, and the ordinary non-Git commands checked above kept their original resolution.
- Explicit PATH fixtures in the child-process tests still control their own subprocesses. The suite passed those cases.
- The root instruction files coexist. `CLAUDE.md` contains only `@AGENTS.md` at the base and HEAD, so both point to the same rules.

## Minor / nits

None.

## Test quality

The branch changes test configuration only. The temporary worker assertion compares actual child output with the caller's version and fails on the reviewed branch in the mixed installation case.

## Before opening the PR

- **CI readiness:** The targeted suite and checks passed. Leave the native Linux run to CI.
- **Commit hygiene:** Keep the review and its probe together. No temporary config, log or dependency link belongs in the branch.
- **Likely reviewer question:** A single pair shows lower CPU on this Mac. It gives no general estimate of savings on other machines.

## Verdict

Ready with one LOW follow-up. No CRITICAL, HIGH or MEDIUM findings block the PR. Carry finding 1 into the branch end report.
