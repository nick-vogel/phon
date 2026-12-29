# Pre-PR review: phon#195 Tell agents to wait for the event, not for a fixed time (re-check)

**Branch:** `phon-195-waiting` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `4e82496` (phon#195 pre-PR review 1 remediation) + 0 files with uncommitted changes, 0 untracked at start, 2 files total on branch (+143 / -0); re-check scope: 1 fix commit (`82aa6c2`), 1 file (`.claude/rules/waiting.md`), +1 / -1
**Re-checked doc:** `docs/reviews/phon-195/pre-pr-review-1.md` (added at `1023cc8`, phon#195 pre-PR review 1)
**Scope:**

- `82aa6c2` (phon#195 pre-PR review 1 finding 1: the fallback for a pull request's checks named no repository)

**Reviewed against:** `docs/reviews/phon-195/pre-pr-review-1.md` (Finding 1, approach decision, and remediation closure table), `AGENTS.md`, `.claude/rules/public-repository.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass, `--recheck`

## What was verified and how

| Check                                 | Method                                                                                                                                                                                                                                            | Result                                                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and closure-table match         | `git log --diff-filter=A --format=%H -1 -- docs/reviews/phon-195/pre-pr-review-1.md`, `git log --reverse --format='%H %s' 1023cc8..HEAD --grep "pre-PR review 1 finding"`, `git show --format=fuller 82aa6c2`, `git show --format=fuller 4e82496` | Exact match: `82aa6c2` is the sole fix commit and matches the closure table added in `4e82496`; no other commits landed after `1023cc8`                                                                 |
| Q1: Finding 1 repro without `--repo`  | Executed `gh pr checks 198 --watch --fail-fast` in this worktree (`origin` + `archive` remotes, no `gh-resolved` config)                                                                                                                          | Still exits 1 (`No default remote repository has been set`), confirming the failure condition remains real in this clone                                                                                |
| Q1: Finding 1 fixed command           | Executed `gh pr checks 198 --repo nick-vogel/phon --watch --fail-fast` inside this worktree and from a neutral `mktemp -d` directory outside any git repo                                                                                         | Exits 0 in both locations and prints PR #198's check status (5 successful, 5 skipped, 0 failing, 0 pending)                                                                                             |
| Q2: Parent vs HEAD diff parity        | Extracted `git show 82aa6c2^:.claude/rules/waiting.md` into `mktemp -d` (deleted on exit) and diffed against HEAD `.claude/rules/waiting.md`                                                                                                      | Both are 18 lines; lines 1 to 7 and 9 to 18 are byte-identical; only line 8 adds `--repo nick-vogel/phon`                                                                                               |
| Private terms (range, tree, PR #198)  | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and `gh pr view 198 --repo nick-vogel/phon --json title,body --jq '"\(.title)\n\n\(.body)"' \| pnpm check:private --stdin`                                                  | Exit 0 on all three                                                                                                                                                                                     |
| Lint                                  | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                     | Exit 0, 462 files checked                                                                                                                                                                               |
| Typecheck                             | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                            | Pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                             |
| Root script test suite                | `pnpm test:scripts`                                                                                                                                                                                                                               | Pass: 11 files, 159 tests                                                                                                                                                                               |
| App and server test suites (local)    | Not run locally                                                                                                                                                                                                                                   | `82aa6c2` touches only `.claude/rules/waiting.md`; covered by PR #198 CI at `4e82496` below                                                                                                             |
| PR #198 CI checks at `4e82496`        | `gh pr view 198 --repo nick-vogel/phon --json headRefOid,state` and `gh pr checks 198 --repo nick-vogel/phon --watch --fail-fast`                                                                                                                 | PR #198 is `OPEN` at `4e82496`; all 5 active CI checks green (`CI/App tests`, `CI/Server tests`, `CI/Lint, type check and scripts`, `CI/Lint, type check and test`, `CI/Look for an open pull request`) |
| Commit metadata and public-repo rules | `git show --format=fuller 82aa6c2 4e82496`, em-dash and home-path grep on `.claude/rules/waiting.md`, `git cat-file -t` on all cited SHAs                                                                                                         | GitHub noreply author/committer on both commits; zero em-dashes and zero home paths in `.claude/rules/waiting.md`; all cited SHAs resolve to commits                                                    |

**Overall:** Finding 1 (MEDIUM) from `docs/reviews/phon-195/pre-pr-review-1.md` is closed by `82aa6c2`, and no regressions were introduced. The updated `gh pr checks <number> --repo nick-vogel/phon --watch --fail-fast` command exits 0 both inside this two-remote worktree and from a neutral directory, while the rest of `.claude/rules/waiting.md` is byte-identical to its parent. Private-terms checks, lint, typecheck, root script tests, and PR #198 CI checks at `4e82496` are all green.

## Prior-review closure

Checking `docs/reviews/phon-195/pre-pr-review-1.md` (1 confirmed finding: 1 MEDIUM):

- **Finding 1 (MEDIUM), Closed** (`82aa6c2`, phon#195 pre-PR review 1 finding 1: the fallback for a pull request's checks named no repository): `.claude/rules/waiting.md:8` now reads `` `gh pr checks <number> --repo nick-vogel/phon --watch --fail-fast` ``, matching the recommended fix and approach decision verbatim. It preserves `watch_pull_request` as the primary path, `--watch`, `--fail-fast`, `<number>`, and running in the background. Running `gh pr checks 198 --watch --fail-fast` without `--repo` still exits 1 in this worktree (`No default remote repository has been set`), while running the updated command with `198` substituted exits 0 both here and from a neutral `mktemp -d` folder.

Summary: 1 of 1 confirmed findings fully closed; 0 partially closed; 0 untouched; 0 regressions.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-195/pre-pr-review-1.md`:

- Pass `--repo nick-vogel/phon` on `gh` commands written in repo docs and rules, matching `README.md:282` (`gh run list --repo nick-vogel/phon`) and `~/.claude/docs/worktrees.md:178`, because this repository carries both `origin` and `archive` remotes and `gh` refuses repo-scoped commands without a default remote.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Scope and untouched content parity (`82aa6c2^:.claude/rules/waiting.md` vs HEAD `.claude/rules/waiting.md`): cleared by `diff -u` against `git show 82aa6c2^:.claude/rules/waiting.md` in `mktemp -d`; lines 1 to 7 and 9 to 18 are byte-identical, leaving the other three wait surfaces and the rate-limit test carve-out untouched.
- Closure-table note in `4e82496` stating the remediator saw `gh pr checks 198 --watch --fail-fast` pass without `--repo`: dismissed as a non-issue for closure because this worktree has no `gh-resolved` default remote (`origin` + `archive`) and reproduces the exit-1 failure without `--repo`, while the committed fix (`82aa6c2`) passes `--repo nick-vogel/phon` and exits 0 regardless of clone remote configuration.

## Minor / nits

None.

## Test quality

Re-check scope (`82aa6c2`) modifies only `.claude/rules/waiting.md` and adds no tests; Phase 4.5 tautology audit not applicable. Existing root script tests (`pnpm test:scripts`: 159 tests across 11 files) and PR #198 CI suites at `4e82496` are green.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm check:private --stdin` (PR #198), `pnpm lint`, `pnpm typecheck`, `pnpm test:scripts`, and all PR #198 CI checks at `4e82496` are green.
- **Commit hygiene:** Working tree had 0 uncommitted changes on `4e82496` with GitHub noreply author and committer across all commits. This re-check adds only `docs/reviews/phon-195/pre-pr-review-2.md`.
- **Likely reviewer asks:** None remaining; every command named in `.claude/rules/waiting.md` has been verified to exist and work as written in this repository.

## Verdict

**Ready to merge as-is.** Finding 1 (MEDIUM) from `docs/reviews/phon-195/pre-pr-review-1.md` is closed with executed proof, and `82aa6c2` introduced no regressions.
