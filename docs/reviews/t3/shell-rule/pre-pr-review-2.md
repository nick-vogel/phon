# Pre-PR review: t3/shell-rule Tell agents what the shell does with cd, refs and timeout (re-check)

**Branch:** `t3/shell-rule` vs `origin/main` (merge-base `4728470`, "Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file")
**Reviewed at:** HEAD `c97bb3e` ("Leave the perl time limit out of the shell rule") + 0 files with uncommitted changes, 4 files total vs merge-base (+213 / -0); 1 file changed in the fix commit (`07abd65..c97bb3e`, +1 / -1)
**Re-checking:** `docs/reviews/t3/shell-rule/pre-pr-review-1.md` (added at `07abd65`, "t3/shell-rule pre-PR review 1")
**Scope (fix commits):** `c97bb3e` ("Leave the perl time limit out of the shell rule"). Note: `git log --reverse --format='%H %s' 07abd65..HEAD --grep "pre-PR review 1 finding"` returned 0 commits and `pre-pr-review-1.md` has no `## Remediation` closure table, because `c97bb3e` was committed directly without the `pre-PR review 1 finding` subject convention. Because `c97bb3e` is the sole commit after `07abd65` and its body directly addresses Finding 1, this re-check evaluates `c97bb3e` against `pre-pr-review-1.md`.
**Reviewed against:** `docs/reviews/t3/shell-rule/pre-pr-review-1.md`, `docs/reviews/t3/shell-rule/brief.md`, `.claude/rules/public-repository.md`, and `.claude/rules/waiting.md`
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## Prior-review closure

- **Fully fixed (1 of 2):** Finding 1 (MEDIUM, `.claude/rules/shell.md:7`, closed by `c97bb3e`, "Leave the perl time limit out of the shell rule"). The fix chose removal over replacing the `perl` one-liner, eliminating the broken timeout idiom entirely.
- **Partially fixed (0 of 2):** None.
- **Untouched / deferred (1 of 2):** Finding 2 (LOW, `.claude/rules/shell.md:5`, `(cd apps/app && npx jest gif)`). `pre-pr-review-1.md` allowed leaving Finding 2 as a follow-up, and `c97bb3e` did not touch line 5.

## What was verified and how

| Check                                                             | Method                                                                                                                                                                                             | Result                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Re-check surface and commit metadata                              | `git log --diff-filter=A --format=%H -1 -- docs/reviews/t3/shell-rule/pre-pr-review-1.md`, `git log --reverse 07abd65..HEAD`, `git show --format=fuller c97bb3e`, `git cat-file -t` on cited SHAs  | `DOC_AT` is `07abd65`; `--grep "pre-PR review 1 finding"` matched 0 commits and `pre-pr-review-1.md` has no closure table; sole post-review commit is `c97bb3e` (+1 / -1 in `.claude/rules/shell.md`), using GitHub noreply author/committer and 0 em-dashes                                                                                                   |
| Private terms                                                     | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                  | exit 0                                                                                                                                                                                                                                                                                                                                                         |
| Lint                                                              | `pnpm lint` (`biome check .`)                                                                                                                                                                      | exit 0, 605 files checked, 0 errors (1 pre-existing warning in untouched `docs/reviews/phon-192/repro/process-async.cjs:34:9`)                                                                                                                                                                                                                                 |
| Typecheck and full test suites                                    | not run                                                                                                                                                                                            | `c97bb3e` edits only `.claude/rules/shell.md:7` (no code or test files touched); `git grep "docs/reviews" package.json vitest* scripts/` confirmed no test runner executes `docs/reviews/t3/shell-rule/repro/perl-timeout.mjs`                                                                                                                                 |
| Finding 1 closure: preserved repro and rule text                  | Ran `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` and read `.claude/rules/shell.md` at `c97bb3e`                                                                                        | Repro exited 1 with `FAIL: no perl timeout one-liner found in .claude/rules/shell.md` because the script's regex expects a `perl -e '...' <n> <command>` snippet to remain. Reading `.claude/rules/shell.md:7` confirms the `perl` one-liner was removed entirely, closing both failure modes (orphaned child processes and silent exit `0` on `exec` failure) |
| Finding 1 regression check (`07abd65` vs `c97bb3e`)               | Extracted `git show 07abd65:.claude/rules/shell.md` and `git show c97bb3e:.claude/rules/shell.md` in `mktemp -d`, diffed them, checked size, em-dashes, `brief.md`, and `.claude/rules/waiting.md` | Lines 1 to 6 are byte-for-byte identical; file size dropped from 679 bytes to 614 bytes (7 lines); line 7 steers agents away from `timeout` to the Bash tool's own time limit on a dedicated call, with no conflict or duplication against `.claude/rules/waiting.md` and 0 em-dashes                                                                          |
| Eval harness comparison (`pnpm evals:history`, brief criterion 2) | not run                                                                                                                                                                                            | `evals/history` and `pnpm evals:history` do not exist on `t3/shell-rule` or `origin/main` (they live on sibling branch `t3/history-evals-harness` and require live `claude -p` sessions)                                                                                                                                                                       |

**Overall:** The sole MEDIUM merge blocker from `pre-pr-review-1.md` (Finding 1, `.claude/rules/shell.md:7`) is closed by `c97bb3e` ("Leave the perl time limit out of the shell rule") with no regressions against its parent `07abd65`. Instead of replacing the broken `perl` one-liner with a longer process-group variant, `c97bb3e` removed the `perl` idiom altogether and directs agents to use the Bash tool's own time limit on a dedicated call for commands that may hang. Finding 2 (LOW, `.claude/rules/shell.md:5`) remains untouched as a non-blocking follow-up, and brief criterion 2 (`pnpm evals:history`) remains to be measured on the eval harness.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Finding 1 closure (`c97bb3e`, `.claude/rules/shell.md:7`): closed. Removing `perl -e 'alarm shift; exec @ARGV' 60 <command>` eliminates both failure modes proved in round 1 (orphaned descendant processes on `pnpm`, `jest`, `node --test`, and `sh -c`, and silent exit `0` when `exec` fails). `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` exits `1` only because it asserts a `perl -e '...' <n> <command>` snippet is still present in `.claude/rules/shell.md`, which no longer applies after removal.
- Finding 1 regression check (`07abd65` vs `c97bb3e`): held. Lines 1 to 6 of `.claude/rules/shell.md` are unchanged; the updated line 7 ("Set the Bash tool's own time limit, and give a command that may hang a call of its own.") keeps the rule shorter (614 bytes vs 679 bytes), satisfies `brief.md` criterion 1 and its brevity/non-overlap constraints, and aligns with `.claude/rules/waiting.md` without duplicating it.
- Finding 2 (`pre-pr-review-1.md`, `.claude/rules/shell.md:5`, LOW): out of re-check scope and already marked optional/follow-up in `pre-pr-review-1.md`; untouched by `c97bb3e`.

## Minor / nits

- `docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` still expects a `perl -e '...'` command in `.claude/rules/shell.md` and therefore exits `1` on HEAD (`c97bb3e`). Because no test runner invokes it, it does not fail CI, though anyone running it manually later should know it reflects the superseded round-1 approach (patching the `perl` one-liner rather than removing it).
- `c97bb3e` did not use the `pre-PR review 1 finding` commit-subject convention and did not append a `## Remediation` closure table to `docs/reviews/t3/shell-rule/pre-pr-review-1.md`.

## Test quality

Re-check only; `c97bb3e` adds no tests.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and `pnpm lint` pass cleanly on `c97bb3e`.
- **Commit hygiene:** Working tree was clean on `c97bb3e`; author and committer use a GitHub noreply address. Commit this re-check doc (`t3/shell-rule pre-PR review 2`) if keeping review artifacts on the branch.
- **Likely reviewer asks:** Evidence from `pnpm evals:history` (brief criterion 2) confirming the rule reduces the three slips without lowering task scores, and whether to fix Finding 2 (`.claude/rules/shell.md:5`, `(cd apps/app && npx jest gif)`) before merging or as a follow-up.

## Verdict

**Ready to open a PR with follow-ups.** Finding 1 (MEDIUM, `.claude/rules/shell.md:7`) from `pre-pr-review-1.md` is closed by `c97bb3e` with no regressions (0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW confirmed in this re-check). Finding 2 (LOW, `.claude/rules/shell.md:5`) remains open as a non-blocking follow-up, and brief criterion 2 (`pnpm evals:history`) remains to be checked against the eval harness before merging.
