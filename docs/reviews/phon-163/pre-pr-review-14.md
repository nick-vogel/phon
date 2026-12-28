# Pre-PR review: phon#163 Drop repeated server tests, and make the weak ones able to fail (re-check of review 12)

**Branch:** `phon-163-server-tests` vs `origin/main` (merge-base `6004683`, Merge pull request #177 from nick-vogel/phon-163-server-source)
**Reviewed at:** HEAD `b6a5bf5` (phon#163 pre-PR review 12 remediation) + 0 files with uncommitted changes. 1 untracked file, `docs/reviews/phon-163/pre-pr-review-9.md`, a link to `pre-pr-review-12.md`
**Re-checked doc:** `docs/reviews/phon-163/pre-pr-review-12.md`. The re-check was asked for as `pre-pr-review-9.md`, which is the link above. The review 9 that git holds is of another branch, `phon-163-app-tests-2`, and is not read here.
**Scope, the fix commits:**

- `8917f95` finding 1: refuse a connect after Planning Center has named the person
- `ac2dc4f` finding 2: read the channel back after an admin's act by oversight
- `e45b402` finding 3: hold both start routes to a whole start
- `14d24a6` finding 4: hold quiet hours to the minute
- `cebb660` finding 6: name every rule two tests hold
- `225cf65` finding 7: say what the refusing mailer sees

The closure table names the same six. Finding 5 has no commit: its fix is the body of pull request #178. The merge `b2e551d` is read only where its conflict touched finding 2's lines.
**Reviewed against:** the seven findings and briefs of review 12
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), one reader, re-check pass

## What was verified and how

"Broken source" is the source with the faults of review 12's patch: quiet hours without the minutes, a removal by oversight that answers 204 and removes nothing, no nonce check in the shared exchange, a bad `/auth/connect/start` that is redirected, and a connect that gives the role and then refuses the nonce.

| Check                           | Method                                                                                                                              | Result                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| The tests before the fixes      | Review 12's patch on `96d381e`, the parent of the first fix, in a scratch checkout. The three Vitest files and `pure.test.ts`       | 1 of 109 Vitest tests fails, the `/auth/session` nonce row, as review 12 said. All 10 Node tests pass                                          |
| The tests after the fixes       | The same faults on HEAD, in a scratch checkout. The patch no longer applies to `sign-in.ts` after #177, so they were put in by hand | 9 of 110 Vitest tests fail: that row, finding 1's nonce row, finding 2's "removes" row and finding 3's six rows. `pure.test.ts` fails at 07:15 |
| The other half of finding 4     | The minutes dropped in `minutesOf` instead, on HEAD                                                                                 | `pure.test.ts` fails at 07:14                                                                                                                  |
| Server tests on the real source | `vitest run` and `node --test` in `apps/server`, at HEAD                                                                            | 971 and 29 pass                                                                                                                                |
| Types, lint, private terms      | `pnpm --filter @phon/server typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`                                 | Pass                                                                                                                                           |
| The merge conflict              | `git show --remerge-diff b2e551d`                                                                                                   | The one conflict is in finding 2's test. It keeps the read of the history and takes `adminName` from `main`                                    |
| The body of #178                | Its table against review 12's, its quoted test names against `apps/server/test`, its line counts, and `pnpm check:private --stdin`  | The same 39 removed tests. Every name is in the suite. +166 and −681 outside the review docs is right. The private check passes                |
| CI                              | The checks of #178 on `b6a5bf5`                                                                                                     | Pass. The server job prints 971 and 29                                                                                                         |
| App and scripts suites          | Not run here: no fix touches their files                                                                                            | CI passes both                                                                                                                                 |

**Overall:** all seven findings are closed, and no fix broke anything. The three test fixes that gate the merge each fail on the fault they were written for, and pass on the real source.

## Prior-review closure

Fixed: 7 of 7. Partly fixed: 0. Untouched: 0.

| Finding    | Verdict | Why                                                                                                                                                 | Regression check                                                                                                                    |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1 (MEDIUM) | Closed  | The nonce row is refused after Planning Center has named the person. With a role given too early it fails: expected 'admin' to be 403               | None. The wrong verifier row, the 400, the `sign-in-failed` body and the `roleOf` check stay                                        |
| 2 (MEDIUM) | Closed  | Cy, a member, reads the history after each act. With a removal that removes nothing, the "removes" row fails: 'Staff only' where it expects nothing | None. The empty record before the act, the 204 and the one record after it stay, and the read by Cy comes after that record is read |
| 3 (MEDIUM) | Closed  | Each of the six rows asks both routes. With the check skipped for a connect, all six fail: `/auth/connect/start: expected 302 to be 400`            | None. `/auth/start` keeps both of its checks, in all six rows                                                                       |
| 4 (LOW)    | Closed  | The 07:15 to 07:45 row fails with the minutes dropped on either side of the comparison                                                              | None. One row added, both earlier rows stay                                                                                         |
| 5 (LOW)    | Closed  | The body has the "Removed" and "Covered by" table, and says that two rows did not hold in full before the fixes                                     | Not applicable: no code                                                                                                             |
| 6 (LOW)    | Closed  | Both names say the rule that moved in                                                                                                               | None. Two names only, both tests pass                                                                                               |
| 7 (LOW)    | Closed  | Both comments match the code: the check runs after each test, and only a Worker that a test builds gets the refusing mailer                         | None. Two comments only                                                                                                             |

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Review 12's patch does not apply at HEAD. That is no gap: #177 moved the lines in `sign-in.ts`, and the same faults put in by hand give the same 9 failures.

## Minor / nits

- The body of #178 says each row was tried by breaking the behaviour. Review 12 compared 14 of the 39 rows by reading only. The sentence may well describe the author's own runs, which this pass cannot see.
- `docs/reviews/phon-163/pre-pr-review-9.md` is an untracked link to review 12. Leave it out of the commit: `phon-163-app-tests-2` holds another file at that path.

## Test quality

The fixes add one Vitest test, the nonce row, and strengthen others. Removal tests: 0. No fixed test passes on the fault it is there for.

## Before opening the PR

- **CI readiness:** #178 is open, every check passes on `b6a5bf5`, and GitHub calls it mergeable.
- **Commit hygiene:** commit this doc only. It is number 14 because `phon-163-app-tests-2` already holds a review 13 of this issue.

## Verdict

**Ready.** Nothing from review 12 is left to fix before the merge.
