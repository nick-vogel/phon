# Pre-PR review: phon#181 Fix six small server faults from the code audit (re-check of review 1)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `d6e3b3d` (phon#181 Review 1: name the commits the fixes are in now) + 0 files with uncommitted changes, 0 untracked, 26 files total, +1060 / −113
**Re-checked doc:** `docs/reviews/phon-181/pre-pr-review-1.md` (added at `07d2543`, phon#181 pre-PR review 1)
**Scope:** the five fix commits, which match the closure table

- `cbf9473` finding 1: Approvals: check the waiting birthdate again right before it is written
- `79e1d8d` finding 2: Badge: test that a list load keeps every pending eviction
- `a8e7eaa` finding 3: Declines: an admin declines only the birthdate they saw
- `9c8c095` finding 5: Channel list: a preview never ends in half an emoji
- `fc76a5c` finding 6: Comments and README: say what the badge, the connect refusals and the approval do now

**Reviewed against:** phon#181, `pre-pr-review-1.md`, `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, one reader

## What was verified and how

Test runs and mutations ran in copies of the commits in a temporary folder, on Node 26.3.0. Lint, types and the privacy check ran in the worktree.

| Check                                          | Method                                                                                                                | Result                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy                           | `pnpm lint`, `pnpm typecheck`, `pnpm check:private --range origin/main..HEAD`                                         | Pass                                                                                                              |
| Server suite at HEAD                           | `pnpm test` in `apps/server`, and `vitest run` again for its count                                                    | 980 Vitest and 30 Node tests pass                                                                                 |
| App suite at HEAD                              | `pnpm test` in `apps/app`                                                                                             | 333 Node and 183 Jest tests pass                                                                                  |
| Finding 1's tests on the parent of `cbf9473`   | HEAD's `birthdate-entry.test.ts` over the parent's source                                                             | Both race tests fail there, and pass at HEAD                                                                      |
| Finding 2's test                               | `badge.test.ts` with the `INSERT` removed, then with the `DELETE` widened to the whole church                         | The new test fails on each mutation                                                                               |
| Finding 3's tests on the parent of `a8e7eaa`   | HEAD's `birthdate-entry.test.ts` and `birthdate-conflict.test.tsx` over the parent's source                           | The server test fails (204 for 409), and one of the nine app tests fails                                          |
| Finding 5's test on the parent of `9c8c095`    | HEAD's `channel-preview.test.ts` over the parent's source                                                             | The new test fails there                                                                                          |
| Finding 6                                      | Each of the seven entries read against HEAD                                                                           | All done. The first needed no new words, since a decline now does run `approvalOf`                                |
| An under-18 entry still being written          | `repro/under-18-entry-in-flight.test.ts`, at HEAD and on the parent of `cbf9473`                                      | Fails the same way on both (finding 1 below)                                                                      |
| Recommended fix for finding 1                  | Applied in a copy: the whole server suite, then the repro with `birthdate-entry.test.ts`, and the server source types | 980 existing tests pass, 54 of 54 pass with the repro, types pass                                                 |
| Review 1's own `repro/` files                  | Not run                                                                                                               | They were never committed. Their cases are in the suites, per the closure table                                   |
| A phone, a Simulator, the real Planning Center | Not run                                                                                                               | No credentials or devices were used. That a phone sends a `DELETE` with a body was read in the code, not observed |

**Overall:** Findings 2, 3, 5 and 6 are closed. Finding 1 is partly closed: another adult date, and an under-18 date already stored, now stop the approval. An under-18 date that Planning Center has taken but Phon has not yet stored does not. No fix broke anything that worked before it.

## Approach decisions

- Approvals: review 1's second check stays. The fix below makes an under-18 entry withdraw the waiting request when it starts, so that check sees it. It adds no claim, lock or table.

## Confirmed Issues

### 1. An approval still writes the adult date over an under-18 one that is being written (finding 1 of review 1, partly closed) — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:238` (`birthdateEntry`), reached through the second check at `apps/server/src/birthdates.ts:89`
- **Attribution:** pre-existing, untouched. It fails the same way on the parent of `cbf9473`, so it is not a regression. It is listed as not closed because it is review 1's stated failure through its stated trigger. It is also outside what that review accepted as open, "a date entered during the Planning Center write itself": here the date is entered during the approval's read.
- **Real-world trigger:** a person with an adult date waiting corrects it to an under-18 one in the moment an admin presses Approve, and the approval's read is slow enough that Planning Center takes the under-18 date before the read's answer arrives. Narrow, so MEDIUM, as in review 1. How often it happens was not measured.

**Evidence**

```ts
if (group !== 'adult') return { outcome: 'write', birthdate, ageGroup: group }
```

An under-18 entry leaves the waiting adult request in place until `recordBirthdate` runs, which is after the write to Planning Center. Until then `approvalOf` still finds the date the admin saw.

**Failure mode**, executed: the approval's read is held after it found no birthdate. The person enters an under-18 date and Planning Center takes it. The read is released, and the approval's second check passes. It answers `approved` and writes the adult date over the under-18 one. Phon holds the person as a minor until the next roster sync, which makes them `adult` and opens adult channels to them.

**Recommended fix**

```diff
-    if (group !== 'adult') return { outcome: 'write', birthdate, ageGroup: group }
+    if (group !== 'adult') {
+      this.ctx.storage.sql.exec(
+        'DELETE FROM birthdate_requests WHERE church_id = ? AND person_id = ?',
+        identity.churchId,
+        identity.personId,
+      )
+      return { outcome: 'write', birthdate, ageGroup: group }
+    }
```

**Remediation brief**

- **Design intent:** Planning Center is the one source of a birthdate. An 18+ entry waits as one request per person, and a newer entry replaces it. An under-18 entry is written at once. An approval checks the request, reads Planning Center, checks the request again and writes. The second check can only stop what the directory already knows, so an under-18 entry must withdraw the request before its own calls to Planning Center.
- **Full surface:**
  - `apps/server/src/church-directory.ts:223-238`: `birthdateEntry` and its comment, which must say that an under-18 entry drops the waiting request.
  - `apps/server/src/birthdates.ts:16-21`: "Nothing changes in either case" is no longer true for an under-18 entry.
  - `apps/server/src/birthdates.ts:23-32`: the comment on `enterBirthdate`.
  - `README.md:222`: "both write and change nothing" needs the same exception.
- **Intended change:** when an under-18 entry then fails with 502 or 503, the earlier adult request is gone, where today it stays. The person has said that date is wrong, so an admin should not approve it. They can enter a date again. After such a failure `apps/app/app/birthdate.tsx` shows its error but still names the earlier date as waiting until the screen opens again, since it reloads only on a conflict.
- **Must preserve:** an under-18 entry that fails stores no birthdate and answers 502 or 503. A failed read or write of an approval keeps its request. The checks before this line (`not-known`, `invalid`, `conflict`) still drop nothing. `apps/server/test/birthdate-entry.test.ts` pins these.
- **What stays open:** a date entered after the approval's second check, during its write. Review 1 accepted that, and the comment on `approveBirthdate` already says so.
- **Do not touch:** the second `approvalOf` call and `recordBirthdate`'s own `DELETE`. A birthdate Planning Center already holds must still clear any request.
- **Proof:** `cp docs/reviews/phon-181/repro/under-18-entry-in-flight.test.ts apps/server/test/ && pnpm --filter @phon/server exec vitest run test/under-18-entry-in-flight.test.ts; rm apps/server/test/under-18-entry-in-flight.test.ts` fails now and must pass after. Move the test into `apps/server/test/birthdate-entry.test.ts` with the fix, and add one that an under-18 entry Planning Center refuses leaves no request waiting.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- An approval from an older app, with no date, now writes the date waiting at the second check, which may be newer than the one at the first: review 1's brief asks for exactly this.
- A decline with a body that names no birthdate now answers 400 where it answered 204: no app build sends one. A decline with no body still answers 204, 403 and 404 as before, and existing tests hold each.
- `declineBirthdate` now goes through `approvalOf`: that runs the same `birthdateDecision` first, so its refusals and their order are the same.
- The regex in `oneLine` drops a last code unit only when it is the first half of a pair, so a whole emoji at the cut stays. A joined emoji can still lose its later parts, as the closure table says.

## Test quality

Tests added by the fixes: 6 cases (3 for birthdates and 1 for the badge on the server, and 2 in the app: the preview and the decline). Green against the parent: only the badge test, by design, since finding 2 had no source fault. It fails on both mutations. Removal tests: 0. Tautology shapes found: 0.

## Prior-review closure

| Finding of review 1 | Verdict                                                           | Regression |
| ------------------- | ----------------------------------------------------------------- | ---------- |
| 1 (MEDIUM)          | Partly closed: an under-18 entry still being written gets past it | None found |
| 2 (MEDIUM)          | Closed                                                            | None found |
| 3 (LOW)             | Closed                                                            | None found |
| 4 (LOW)             | Open by choice, not re-checked                                    | No commit  |
| 5 (LOW)             | Closed                                                            | None found |
| 6 (LOW)             | Closed                                                            | None found |

## Before opening the PR

- **CI readiness:** lint, types, both suites and the privacy check pass at HEAD.
- **Commit hygiene:** commit this doc. The test in `repro/` moves into the suite with the fix.
- **Follow-up:** finding 4 of review 1 still needs its issue.

## Verdict

**Not ready to open the PR yet.** The one gate is finding 1 above, a single statement in the directory with its test and comments. Everything else review 1 asked for is closed.

## Remediation

| Finding | State | Commit    | Proof                                                                                                                                                                        |
| ------- | ----- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Fixed | `32dbe81` | The test of `repro/`, now in `birthdate-entry.test.ts`, failed first and passes. A second one holds that an under-18 entry Planning Center refuses leaves no request waiting |

At `32dbe81`, on Node 24: lint and type check pass, 982 and 30 server tests pass, and 333 and 183 app tests pass. `repro/` is not committed, since its test is in the suite. After a failed under-18 entry the app still names the earlier date as waiting until the screen opens again. That stays open.
