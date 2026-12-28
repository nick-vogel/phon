# Pre-PR review: phon#163 Cut the rest of the app source nothing needs (re-check of review 6)

**Branch:** `phon-163-app-source-2` vs `origin/main` (merge-base `b45c98e`, Merge pull request #172 from nick-vogel/phon-163-app-tests)
**Reviewed at:** HEAD `995bc49` (phon#163 pre-PR review 6 remediation) + 0 files with uncommitted changes, 0 untracked, 37 files total, +558 / −420
**Delta under review:** the one fix commit for [review 6](pre-pr-review-6.md), `4658546` (phon#163 pre-PR review 6 finding 1: import the member type the slow network test still uses). It changes one line of one test file.
**Reviewed against:** review 6 and its remediation table
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, one reader, re-check only

## What was verified and how

| Check                    | Method                                                                                        | Result                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Fix commits              | `git log` for "pre-PR review 6 finding" after the commit that added the doc                   | One, `4658546`. The remediation table names the same one.                           |
| Finding 1 before the fix | `tsc --noEmit -p test/router` in `apps/app`, on a scratch copy of `e3c5b26`, the fix's parent | Exits 1: `Cannot find name 'Member'` at `(616,16)` and `(667,16)`, as review 6 says |
| Finding 1 after the fix  | The same command in the same copy, with only `slow-network.test.tsx` taken from HEAD          | Exits 0                                                                             |
| Type check at HEAD       | `pnpm typecheck`, and `pnpm --filter @phon/app typecheck`                                     | Both exit 0                                                                         |
| Lint                     | `pnpm lint`                                                                                   | Pass, 442 files                                                                     |
| The changed test file    | `npx jest test/router/slow-network.test.tsx` in `apps/app`                                    | 28 pass                                                                             |
| App tests                | `pnpm --filter @phon/app test`, Node 26                                                       | 342 Node and 178 Jest tests pass                                                    |
| Privacy                  | `pnpm check:private --range origin/main..HEAD`, and `--stdin` on the PR's title and body      | Pass, before this doc was written                                                   |
| CI                       | `gh pr checks 174` at `995bc49`, run 52337149905                                              | "Lint, type check and scripts", "App tests" and "Server tests" pass                 |
| Not run here             | Server and script tests                                                                       | The fix touches neither. CI ran them at this head.                                  |
| Not checked              | Findings 2 and 3, and item A                                                                  | The remediation table leaves 2 and 3 for the next part, and item A needs a phone    |

**Overall:** Finding 1 is closed, and its fix broke nothing. The type check fails on the parent and passes at HEAD, here and in CI.

## Confirmed Issues

None.

## Reviewed and Dismissed

- A regression from the new import: it is `import type`, so it is erased before the test runs. The line's only other name, `Report`, is unchanged.

## Test quality

The fix adds no tests. The type check is the proof for finding 1.

## Prior-review closure

| Review 6 finding | State                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| 1 (MEDIUM)       | Closed by `4658546`                                                                                     |
| 2 (LOW)          | Open, left for the next part of phon#163. The PR body now gives the limit's true reach, "under 4.14:1". |
| 3 (LOW)          | Open, left for the next part of phon#163                                                                |

## Before opening the PR

- **CI readiness:** PR #174 is open, and its checks pass at `995bc49`.
- **Commit hygiene:** Commit this doc. There are no repro files.

## Verdict

**Ready.** 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW confirmed in this re-check. Review 6's gate was finding 1, and it is closed. Findings 2 and 3 of review 6 stay open as LOW follow-ups and do not block.
