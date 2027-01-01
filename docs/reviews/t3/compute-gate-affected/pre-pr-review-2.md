# Pre-PR review: t3/compute-gate-affected re-check of review 1

**Branch:** `t3/compute-gate-affected` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `45a930d138fc64eedae1be3316188339a7a2e9a5` (t3/compute-gate-affected pre-PR review 1 finding 1: run the gate's command to the end in a test) + 0 files with uncommitted changes, 0 untracked
**Delta under review:** a re-check of `pre-pr-review-1.md`. Its one fix commit is `45a930d`, 1 file, +39 / -4
**Reviewed against:** `docs/reviews/t3/compute-gate-affected/pre-pr-review-1.md` and `docs/reviews/t3/compute-gate-affected/brief.md`. No issue.
**Date:** 2027-01-01
**Reviewer:** 1 reader, no agents (re-check)

## What was verified and how

| Check                                    | Method                                                                                                      | Result                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Which fixes there are                    | `git log` after `5badb80`, for the subject `pre-PR review 1 finding`                                        | One commit, `45a930d`, for finding 1. Review 1 has no closure table to compare it with                                         |
| The fix is the recommended one           | Compared the commit's diff with `repro/finding-1.patch`                                                     | The same, line for line                                                                                                        |
| The preserved repro at HEAD              | `node docs/reviews/t3/compute-gate-affected/repro/gate-mutants.mjs`                                         | The four "finding 1" lines say `noticed`. The four "finding 4" lines say `UNNOTICED`, so it exits 1, as review 1 said it would |
| The new test is what notices             | The four breaks of finding 1 in scratch trees of `45a930d^` and of HEAD, with the names of the failed tests | On the parent, all 33 tests pass under each break. At HEAD, only the new test fails, under each of the four                    |
| The tests of the changed file            | `pnpm exec vitest run scripts/lib/gate.test.mjs` in a scratch tree                                          | 34 passed, where the parent has 33                                                                                             |
| The moved setup still holds              | Read the `beforeEach`, and ran the older test of the command with no break                                  | The older test passes, and the check that the copy's port changed runs before both tests                                       |
| Steady beside other work                 | Seven runs of the file at once, one of them with `GIT_DIR` and `GIT_INDEX_FILE` set as in a git hook        | All passed, in 3.6 to 4.2 s each                                                                                               |
| Whole script suite at HEAD               | `pnpm exec vitest run` in two shards                                                                        | 16 files, 322 tests passed                                                                                                     |
| Lint, type check and both privacy checks | `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, and with `--range origin/main..HEAD`                   | All exit 0. Lint's one warning is the one review 1 names                                                                       |
| Merge with `origin/main` at `8f746bd`    | `git merge-tree --write-tree HEAD origin/main`                                                              | No conflict                                                                                                                    |
| The app and server suites                | Not run: the fix changes only a test of the scripts                                                         | Not run                                                                                                                        |
| `pnpm gate` itself                       | Not run: it holds a lock for the whole machine                                                              | Not run                                                                                                                        |

**Overall:** Finding 1 is closed, and its fix broke nothing. The gate that review 1 set for the pull request is met.

## Prior-review closure

| Finding    | State                                                   |
| ---------- | ------------------------------------------------------- |
| 1 (MEDIUM) | Fixed by `45a930d`                                      |
| 2 (LOW)    | Open, no fix commit                                     |
| 3 (LOW)    | Open, no fix commit                                     |
| 4 (LOW)    | Open, no fix commit. Its four breaks still go unnoticed |
| 5 (LOW)    | Open, no fix commit                                     |
| 6 (LOW)    | Open, no fix commit                                     |

Fully fixed: 1. Partially fixed: 0. Untouched: 5. The briefs in `pre-pr-review-1.md` still apply as written, since no file they change has moved except `scripts/lib/gate.test.mjs`. There the lines named at 177 to 243 keep their numbers, and finding 4's import line still reads as its diff expects.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **The new test's fake `pnpm` could hide a wrong command.** It records only what it is asked to run. What each check runs is held by the other tests of `CHECKS`, which the fix does not touch.

## Minor / nits

None.

## Test quality

Tests added by the fix: 1. It passes on working code and fails under each of the four breaks of finding 1, by what the command ran and printed. Tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** lint, type check, the script suite and both privacy checks pass.
- **Commit hygiene:** commit this doc. The branch is behind `origin/main` and merges without a conflict.
- **Likely reviewer asks:** the count in the brief (finding 2), if the pull request's body repeats it.

## Verdict

**Ready to open the PR, with follow-ups.** Nothing blocks it. Findings 2 to 6 of review 1 are all LOW and still open.
