# Pre-PR review: phon#181 Fix six small server faults from the code audit (re-check of review 3)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `faaa16f` (phon#181 Review 3: name the fix) + 0 files with uncommitted changes, 0 untracked, 27 files total, +1247 / −119
**Re-checked doc:** `docs/reviews/phon-181/pre-pr-review-3.md` (added at `f192642`, phon#181 pre-PR review 3)
**Scope:** the one fix commit, which matches the closure table

- `32dbe81` finding 1: An under-18 birthdate drops the waiting request before it is written

**Reviewed against:** phon#181, `pre-pr-review-3.md`, `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, one reader

## What was verified and how

Test runs used copies of the commits in a temporary folder, on Node 26.3.0. Lint, types and the privacy check ran in the worktree.

| Check                                          | Method                                                                               | Result                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy                           | `pnpm lint`, `pnpm typecheck`, `pnpm check:private --range origin/main..HEAD`        | Pass                                                                                                                                        |
| Finding 1's tests on the parent of `32dbe81`   | HEAD's `birthdate-entry.test.ts` over the parent's source                            | The two new tests fail and the other 53 pass. The race test shows the finding: `approved`, and the adult date written over the under-18 one |
| Finding 1's tests at HEAD                      | `birthdate-entry.test.ts`                                                            | 55 of 55 pass                                                                                                                               |
| Server suite at HEAD                           | `vitest run` in two shards, and `pnpm test` in `apps/server`                         | 982 Vitest and 30 Node tests pass                                                                                                           |
| App suite at HEAD                              | `pnpm test` in `apps/app`                                                            | 333 Node and 183 Jest tests pass                                                                                                            |
| Review 3's `repro/under-18-entry-in-flight`    | Not run                                                                              | It was never committed. Its case is the new race test in `birthdate-entry.test.ts`                                                          |
| Finding 1 below                                | `repro/refused-entry-stale-pending.test.tsx` at HEAD                                 | Fails                                                                                                                                       |
| Recommended fix for finding 1 below            | Applied in the copy, then the repro with the birthdate and slow-network router tests | All pass. Lint and types were not run on it                                                                                                 |
| A phone, a Simulator, the real Planning Center | Not run                                                                              | No credentials or devices were used                                                                                                         |

**Overall:** Review 3's finding is closed. The directory drops the waiting adult request before either call to Planning Center, so the approval's second check stops. The one side effect is a stale line of text in the app after a failed entry, which review 3 already named and left open. It does not hold the PR.

## Approach decisions

- Approvals: an under-18 entry withdraws the waiting request when it starts, as review 3 chose. No claim, lock or table is added.

## Confirmed Issues

### 1. After a failed under-18 entry, the app still says the dropped date waits for an admin — LOW

- **Location:** `apps/app/app/birthdate.tsx:60-79` (the `catch` in `save`)
- **Attribution:** introduced by `32dbe81`. The app's code did not change, but before that commit the request stayed after a failure, so the text was true. Review 3's brief and its closure note name this and leave it open.
- **Real-world trigger:** a person with an adult date waiting corrects it to an under-18 one, and Planning Center fails or the church has no sync connection. LOW: it is a confusing display, the error is shown next to it, and opening the screen again corrects it.

**Evidence**

```tsx
      setNotice(describeSave(error))
      if (error instanceof ServerError && error.problem === 'conflict') {
```

Only a conflict loads the status again.

**Failure mode**, executed: the entry answers 502. The screen says "Your birthdate could not be saved. Try again." and still says "You entered June 15, 1996. An admin at your church approves it". No request is waiting any more. A person who leaves it there waits for an approval that cannot come.

**Recommended fix**

```diff
           }
         }
+      } else {
+        try {
+          setLoad({ state: 'loaded', status: await getBirthdate() })
+        } catch {}
       }
     } finally {
```

**Remediation brief**

- **Design intent:** the server decides what an entry does, and the screen shows what the server holds. A failed entry can now change that, since an under-18 one drops the waiting request first.
- **Full surface:** `apps/app/app/birthdate.tsx:60-79`, and the comment on the screen at `:26-30`, which says what it shows after a save.
- **Must preserve:** the notice stays, and so does what the person typed. The conflict branch keeps its own reload, its 404 case and its cache refresh. `apps/app/test/router/birthdate-conflict.test.tsx` pins the conflict branch. When the reload fails too, as with no network, the screen stays as it was with the notice.
- **Do not touch:** `birthdateEntry` in `apps/server/src/church-directory.ts`. Dropping the request before the write is the fix for review 3's finding.
- **Proof:** `cp docs/reviews/phon-181/repro/refused-entry-stale-pending.test.tsx apps/app/test/router/ && pnpm --filter ./apps/app exec jest test/router/refused-entry-stale-pending.test.tsx; rm apps/app/test/router/refused-entry-stale-pending.test.tsx` fails now and must pass after. Move the test into `apps/app/test/router/birthdate-conflict.test.tsx` with the fix.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- A failed under-18 entry now loses the earlier adult request: intended by review 3, documented in the README and in both comments, and held by a test. The person has said that date is wrong.
- An approval stopped this way answers `not-found`, not `changed`: no request is waiting, so there is no new date to show. The admin's screen reloads its list after any refusal.
- The checks before the `DELETE` (`not-known`, `invalid`, `conflict`) still return first, so a refused entry drops nothing.
- A date entered after the approval's second check, during its write, is still not noticed: reviews 1 and 3 accepted it, and the comment on `approveBirthdate` says so.

## Test quality

Tests added by the fix: 2. Green against the parent: 0. Removal tests: 0. Tautology shapes found: 0.

## Prior-review closure

| Finding of review 3 | Verdict | Regression                                       |
| ------------------- | ------- | ------------------------------------------------ |
| 1 (MEDIUM)          | Closed  | One LOW, finding 1 above, already named and open |

## Before opening the PR

- **CI readiness:** lint, types, both suites and the privacy check pass at HEAD.
- **Commit hygiene:** commit this doc. The test in `repro/` moves into the suite with its fix.
- **Follow-up:** finding 1 above, and finding 4 of review 1, which review 3 says still needs its issue.

## Verdict

**Ready to open the PR, with follow-ups.** Nothing has to be fixed first.

The test in `repro/` is not committed. It fails until finding 1 is fixed, and goes into the suite with that fix.
