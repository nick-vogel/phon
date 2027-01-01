# Pre-PR review: Phon script tests on macOS (adversarial)

**Branch:** `t3/compute-real-git` vs `origin/main` at merge base `6d2423a` (Merge pull request #235 from nick-vogel/t3/history-evals-harness)

**Reviewed at:** HEAD `b6d10a8089ae7913650c9bff81fee0362e15d670` (t3/compute-real-git pre-PR review 2: run the new test from its own checkout), clean checkout. Nine files on the branch, +387 / -0.

**Delta under review:** Recheck of [review 2](pre-pr-review-2.md), added at `bb0fd24` (t3/compute-real-git adversarial pass 1). The review has no closure table. The only matching fix is `11a1021` (t3/compute-real-git pre-PR review 2 findings 1 to 3: leave the PATH alone where the developer chose git's helpers, or has no git). It changed `vitest.config.mjs` (+12 / -5) and added `scripts/vitest-config.test.mjs` (+39). HEAD adjusted only how the test locates its checkout. I ran the test as it stands at HEAD on both configurations.

**Reviewed against:** Findings 1 to 3, their preserved proofs and the [branch brief](brief.md).

**Date:** 2027-01-01

**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                     | Method                                                                                                                                                                                                    | Result                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope        | Checked both origins, compared the repository instructions, verified the commits and read the matching diff. Ran the comparisons in separate scratch trees for the fix's parent and HEAD on the same Mac. | Both checkouts belong to Phon. One fix covers all three findings.                                                                        |
| #1 Git selection          | Ran `node docs/reviews/t3/compute-real-git/repro/selection.mjs` and `sh docs/reviews/t3/compute-real-git/repro/git-version.sh` on both revisions.                                                         | Held. The parent switched from Apple Git 2.54.0 to 2.50.1. HEAD kept 2.54.0 in both the repository helper and a Vitest worker.           |
| #2 Node selection         | Ran `sh docs/reviews/t3/compute-real-git/repro/helper-tools.sh` on both revisions.                                                                                                                        | Held. The custom Git command used Node v24.16.0 on both. The parent's script switched to that version. HEAD kept v26.3.0.                |
| #3 Collection without Git | Ran `sh docs/reviews/t3/compute-real-git/repro/without-git.sh` on both revisions.                                                                                                                         | Held. The parent stopped at config load with `ENOENT`. HEAD passed all six JSONC tests.                                                  |
| Git-dependent failure     | With the same empty search path on HEAD, ran the release tag suite filtered to the server tag on main.                                                                                                    | Held. The suite loaded and failed at its own `git init` call in `scripts/lib/scratch-repo.mjs:28`.                                       |
| Regression tests          | Put HEAD's test file in the parent scratch tree and ran `pnpm test:scripts scripts/vitest-config.test.mjs` in both trees.                                                                                 | Held. The override and missing Git assertions failed on the parent. The ordinary version check passed on both. All three passed on HEAD. |
| Direct launch on macOS    | Selected Xcode and Command Line Tools in turn without a helper override on both revisions. Compared the executable path, version and nine other shell lookups.                                            | Held. Each ran Git directly from its own folder, respectively 2.54.0 and 2.50.1. The other tools matched.                                |
| Linux condition           | Loaded Vitest on macOS and simulated Linux with CI enabled and the same PATH containing spaces, Unicode and an empty entry on both revisions.                                                             | Held. Both kept PATH unchanged and selected four workers. No native Linux run.                                                           |
| Existing callers          | Removed the copied test from the parent scratch tree and ran `pnpm test:scripts` on each revision.                                                                                                        | Held. All 310 tests in 16 files passed on the parent and all 313 in 17 files passed on HEAD.                                             |

**Overall:** All three failures reproduced on the parent and cleared on HEAD. The ordinary Mac shortcut still ran the selected Git directly. No regression surfaced in the comparisons.

## Prior-review closure

Three fully fixed, none partial and none untouched. Findings 1 and 2 share the early return when the caller sets `GIT_EXEC_PATH`. Finding 3 closes because an absent Git leaves the inherited PATH available to the tests.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Both version probes kept the caller's Git when the helper directory belonged to another installation.
- held: The custom command and the repository script kept their separate Node runtimes.
- held: All six parser tests ran without Git.
- held: A suite that needs Git still failed at its own Git command.
- held: The two regression assertions that failed on the parent passed on HEAD alongside the ordinary version check.
- held: Both Apple toolchains retained direct launch without changing the other nine lookups.
- held: The simulated Linux configuration preserved PATH and the CI worker count.
- held: The complete script suite passed on both revisions.

## Verdict

No proven break. Zero CRITICAL, zero HIGH, zero MEDIUM and zero LOW. No merge blocker remains from review 2.
