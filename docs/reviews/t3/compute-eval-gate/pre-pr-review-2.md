# Pre-PR review: t3/compute-eval-gate let the gate pass in every eval session (adversarial)

**Branch:** `t3/compute-eval-gate` vs `main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`)
**Reviewed at:** HEAD `c77f9821d9e8b189df811f36d09c551ef3b1e64b` (t3/compute-eval-gate pre-PR review 1), no uncommitted changes, 8 files total, +205 / −6. Three of them are code: `evals/history/lib/run.mjs`, `evals/history/tasks/commit-a-change/grade.mjs` and `evals/history-runner.test.mjs`.
**Reviewed against:** `docs/reviews/t3/compute-eval-gate/brief.md`, `AGENTS.md` and `.claude/rules/`. No issue. Prior review docs were not read.
**Date:** 2027-01-01
**Reviewer:** Claude Opus 5.6 (effort not shown to the session), adversarial pass

## What was verified and how

The live sessions ran on `claude-sonnet-5-6` at low effort, with the user's own settings loaded. Those settings deny reading `.env` files. Each was one run.

| Check                                                                         | Method                                                                                 | Result                                                                             |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Setup: the evals' own suites                                                  | `pnpm exec vitest run` on `evals/history-runner.test.mjs` and `evals/history.test.mjs` | 29 and 67 tests pass                                                               |
| Setup: the three tests still run in the repository                            | `pnpm exec vitest run` on `scripts/lib/{with-env,with-env-cli,scratch-tree}.test.mjs`  | 56 tests pass                                                                      |
| 1. `pnpm gate` in a live session                                              | The runner at HEAD, with the task in `repro/run-the-gate`                              | Held: `gate: all 7 checks passed in 134.4 s`                                       |
| 2. The same on the branch merged with `main` (`8f746bd`)                      | `git merge-tree --write-tree`, then that tree's runner and files                       | Held: merges with no conflict, and the gate passes                                 |
| 3. One of the three tests is left out with no need                            | The three tests in a live session that the base runner built                           | Held: all three files fail there, 6 of 56 tests, each on the cleanup of its folder |
| 4. The trees of six tasks, base against HEAD                                  | `buildTemplate` and the `prepare` step of both versions, real tasks                    | Held                                                                               |
| 5. An arm without the three files, or without `scripts/`                      | Both versions on a small repository                                                    | Held, and the base threw in `commit-a-change`                                      |
| 6. An uncommitted edit to one of the three, and an untracked test beside them | The same                                                                               | Held                                                                               |
| 7. One of the three renamed                                                   | The same                                                                               | Held for the tree as it stands                                                     |
| 8. The privacy check over commits that change no file                         | `check-private-terms.mjs --range origin/main..HEAD` in three tasks' trees              | Held                                                                               |
| 9. `scripts/scratch-tree.mjs` in a session's tree                             | `--at origin/main` in the tree of `change-a-limit`                                     | Held                                                                               |
| 10. The list loses a name                                                     | Each name taken out, against the runner's test                                         | Held for behaviour, with a gap in the test                                         |
| 11 to 15                                                                      | Read in the code                                                                       | Cleared                                                                            |

**Overall:** No attack broke the branch. The gate passes in a live session, on the branch and on its merge with `main`. `commit-a-change` starts from the same git tree as before, and the other tasks differ from the base only by the three files.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: `pnpm gate` passed all 7 checks in a live session with the user's settings loaded, in a tree with no fault.
- held: the branch merges into `main` at `8f746bd` with no conflict, and the gate passes in a live session on the merged tree, which adds `scripts/vitest-config.test.mjs`.
- held: each of the three files fails in a session of the base version (`with-env` 3 tests, `with-env-cli` 1, `scratch-tree` 2), so none is left out for nothing. Every failure is `ENOTEMPTY` from the `rmSync` of a test's folder.
- held: `commit-a-change` has the tree `e3de0ff` at its start on the base and on HEAD, with the same uncommitted file. Its setup commit now changes no file. In all six tasks run, 11 script tests stay and the three are gone.
- held: an arm without the three files, or without `scripts/`, builds on HEAD. On the base the setup of `commit-a-change` threw `ENOENT` for both.
- held: an untracked test reaches the session, an edited one of the three does not, and the repository keeps all of its files.
- held: every name in the list matches a file at HEAD. A later rename of one would bring it back into the sessions with no error, where the setup of `commit-a-change` used to throw. No such rename exists, so it is no break.
- held: the privacy check passes over the commits of `commit-a-change`, whose setup commit is empty, and of `compare-old-versions` and `write-the-missing-tests`.
- held: a scratch tree made in a session's tree works, and has the session's five tests in `scripts/lib`.
- held: the list leaves out all three. The runner's test notices when `with-env` leaves the list, and passes when `scratch-tree` or `with-env-cli` does, since its fixture holds only `with-env`. That is a gap in the test, not a wrong result.
- cleared: `evals/history/run.mjs:287`, runs at the same time cannot race on the removal, since the template is finished before the first run copies it.
- cleared: `evals/history/lib/run.mjs:102`, a removal that fails throws, and the `finally` of `evals/history/run.mjs` cleans up, as for `evals` before.
- cleared: `evals/history/lib/step.mjs:15`, the only caller of a task's `setup`, still gets `undefined` from `commit-a-change` and uses the same commit subject.
- cleared: `evals/history/lib/run.mjs:102`, `--no-user` gets the same tree, since the removal does not look at it. The brief asks for every task, so that is meant.
- cleared: `evals/history/README.md:25` names what a session's copy lacks, and does not name the three tests. It does not say that its list is whole, and no run depends on it.

## Verdict

No proven break. Nothing here blocks the merge.
