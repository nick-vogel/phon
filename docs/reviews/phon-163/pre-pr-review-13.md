# Pre-PR review: phon#163 Cut the last repeated app tests, and fix the script tests (re-check of review 9)

**Branch:** `phon-163-app-tests-2` vs `origin/main` (merge-base `5bef83c`, Merge pull request #176 from nick-vogel/phon-quiet-hours-text)
**Reviewed at:** HEAD `7bb5bb1` (phon#163 pre-PR review 9 remediation) + 0 files with uncommitted changes, 0 untracked, 22 files total, +484 / −604
**Delta under review:** the five fix commits for [review 9](pre-pr-review-9.md), 3 files, +24 / −7: `1d97074` (finding 1), `a8458d0` (finding 2), `ba784c4` (finding 3), `52f6af7` (finding 4) and `8fa6b3f` (finding 5)
**Reviewed against:** review 9 and its remediation table
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), one reader, re-check only

## What was verified and how

"Before" is `c0c05dc` (phon#163 pre-PR review 9), the parent of the first fix. "After" is HEAD. Both ran in scratch copies outside the repository, on Node 24.

| Check                             | Method                                                                                                                                                  | Result                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Fix commits                       | `git log` for "pre-PR review 9 finding" after the commit that added the doc                                                                             | Five. The remediation table names the same five.                                                     |
| Findings 1 to 3                   | `git show d4f2bea:docs/reviews/phon-163/repro/app-test-gaps.sh`, run before and after                                                                   | Before: MISSED for all three, exit 1. After: caught for all three, exit 0.                           |
| Finding 1, wrong church sent      | The church ID sent with the picked person fixed to `church-1`                                                                                           | Before: tests pass. After: the names test fails.                                                     |
| Finding 2, what must be preserved | Four mutations of `mergeHistory`: mark taken off, old pin kept, old reactions kept, old copy wins                                                       | Each fails the unit tests before and after                                                           |
| Finding 3, what must be preserved | `retry` that always reads, and `retry` that never reads                                                                                                 | Each fails the unit tests before and after                                                           |
| Finding 4                         | The address test, with `author.email` and `committer.email` set in the global, the system and the XDG config in turn                                    | Before: fails all three times. After: passes all three times.                                        |
| Finding 4, callers                | The three script suites that use `gitIn`: as is, with an exported identity, and with a global identity plus commit signing through a program that fails | After: 87 of 87 pass each time. Before: the signing run failed, the other two passed.                |
| Finding 5                         | Read against the finding                                                                                                                                | The comment says "name the author and the committer", not "sign"                                     |
| Lint, types                       | `pnpm lint`, `pnpm typecheck`                                                                                                                           | Pass                                                                                                 |
| App tests                         | `pnpm --filter @phon/app test`                                                                                                                          | 329 Node and 176 Jest tests pass, with the "failed to exit gracefully" warning that review 9 records |
| Script tests                      | `pnpm test:scripts`                                                                                                                                     | 159 pass                                                                                             |
| Privacy                           | `pnpm check:private`, with `--range origin/main..HEAD`, and `--stdin` on the title and body of PR #175                                                  | Pass                                                                                                 |
| CI                                | `gh pr view 175` at `7bb5bb1`, run 52346376048                                                                                                          | Lint, app, script and server tests pass                                                              |
| Not run here                      | Server tests, and a phone or simulator run                                                                                                              | The fixes touch neither the server nor shipped app code. CI ran the server tests at this head.       |

**Overall:** All five findings are closed, and no fix broke anything. One small gap turned up on the way, in the same sign-in test. It is outside the re-check and does not block.

## Approach decisions

- Carried forward from review 9: a lost check goes back as an assertion in the test that stays, not as the removed test again. The recommended fix below does that.

## Confirmed Issues

### 1. No test fails when the sign-in screen leaves out the first of several churches — LOW [outside re-check]

- **Location:** `apps/app/test/router/sign-in-flows.test.tsx:185`, for `apps/app/app/email-sign-in.tsx:169`
- **Attribution:** Introduced by `40cf238` (phon#163 sign in through signed-in.ts in the last five router tests), which removed the check of both rows. The fix for review 9, finding 1 did not cause it: the test at `c0c05dc` misses it too.
- **Real-world trigger:** None today, since the screen lists every church. It needs a later edit that drops the first row only when there are several. LOW, as the re-check rules set for anything outside the fixes.

**Evidence**

```ts
await fireEvent.press(await screen.findByRole('button', { name: 'Hilltop Chapel' }))
```

**Failure mode** With `churches.churches.map(` changed to `churches.churches.slice(-1).map(`, a member of the first church cannot pick it. All 17 tests in the file pass. The same file at `92b65f9` fails, because it looked for both rows. A list that always skips its first church is still caught, by the tests that answer with one church.

**Recommended fix**

```diff
+  expect(await screen.findByRole('button', { name: 'Riverside Chapel' })).toBeOnTheScreen()
   await fireEvent.press(await screen.findByRole('button', { name: 'Hilltop Chapel' }))
```

**Remediation brief**

- **Design intent:** The email sign-in screen lists every church that connected Phon. The test answers with two, sees both, and picks the second, so its ID is the one sent.
- **Full surface:** This one line, before the press at `:185`.
- **Must preserve:** The press of the second church and the `toEqual` on the request body. They hold review 9, finding 1.
- **Do not touch:** Do not bring back `edges()` or any border width. The maintainer approved that cut.
- **Proof:** Make the change above in `email-sign-in.tsx`, and `pnpm --filter @phon/app exec jest test/router/sign-in-flows.test.tsx` passes now and must fail after. Put the source back, and it must pass. Run in a scratch copy, the fix did both, and the router type check and Biome pass.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `/dev/null` as the global git config hides settings the scratch repositories need: they set their own branch name and identity, and all 87 tests pass.
- `runIn` still reads the caller's git config: that is deliberate. Review 9 lists it under "Do not touch", since the real scripts must read it.
- `toEqual` on the request body is too strict: the three fields are all that the screen sends, and the church ID is the point of the check.
- The history test no longer has a new copy without a deleted mark: every mutation it caught before is still caught.

## Test quality

The fixes add no whole test. They strengthen three, and each strengthened check fails on the mutation it was added for and passes on the right code. Tautology shapes: 0. Removal tests: 0.

## Prior-review closure

| Review 9 finding | State               |
| ---------------- | ------------------- |
| 1 (MEDIUM)       | Closed by `1d97074` |
| 2 (LOW)          | Closed by `a8458d0` |
| 3 (LOW)          | Closed by `ba784c4` |
| 4 (LOW)          | Closed by `52f6af7` |
| 5 (LOW, comment) | Closed by `8fa6b3f` |

Fully fixed: 5. Partly fixed: 0. Untouched: 0.

## Before opening the PR

- **CI readiness:** PR #175 is open, mergeable and green at `7bb5bb1`.
- **Commit hygiene:** Commit this doc. There are no repro files.
- **PR body:** Both corrections that review 9 asked for now hold, since findings 1 to 3 are fixed.

## Verdict

**Ready to merge.** Review 9's gate was finding 1, and it is closed, with the other four. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW, and that one is outside the re-check. It can be a follow-up.
