# Pre-PR review: phon#206 Count each channel's members once in the access scan

**Branch:** `phon-206-count-members-once` vs `origin/main` (merge-base `150c6ff6454e9868dd6bc325da79064189f30a48`, "Merge pull request #211 from nick-vogel/phon-208-reports-together")
**Reviewed at:** HEAD `e574ecb56abae0105b691c033c76ddd417b0023b` ("phon#206 Merge main"), 3 files total, +80 / -5, 0 uncommitted and 0 untracked files
**Reviewed against:** [phon#206](https://github.com/nick-vogel/phon/issues/206), the channel and age rules in `README.md`, ADR 0001, `AGENTS.md`, `CLAUDE.md`, the global review rules and `.claude/rules/`. Fresh review. No separate brief, plan or prior review for this ticket.
**Date:** 2026-12-30
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                      | Method                                                                                                                                                                                                                                                                                                                                                                                                                            | Result                                                                                                                                                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface                    | Compared the working tree and local merge-base, checked untracked files, ran `git diff --check 150c6ff` and inspected workspace dependencies.                                                                                                                                                                                                                                                                                     | Clean. The API types resolve from source. Only `church-directory.ts` changes production code.                                                                                                                                                                                                                 |
| Scan and callers           | Traced `apps/server/src/church-directory.ts:338,375,2087,2331,2547,2755` through the query at 2840 and the grant and count rules at 3776-3840. Checked [SQLite materialization](https://www.sqlite.org/lang_with.html#materialization_hints).                                                                                                                                                                                     | The count expressions and grant functions are unchanged. The cutoff binds first, then the same church ID for channels and people. Birthdate changes, session endings, roster updates and pending eviction checks all use the same scan. Consumers use pair keys and access modes, independent of query order. |
| Access equivalence         | In a temporary tree, added the base scan alongside the branch scan in the same directory class. Compared serialized, sorted map entries for three churches sharing person and channel IDs and one unknown church, before departures and after four successive departure updates. Each seeded church had all six kinds with zero through eight members, ages 13, 17, 18 and older, a missing birthdate, a chat admin and an admin. | All 20 comparisons matched, including the final state with everyone gone. The branch returned 2,140 grants across those comparisons, including 256 oversight grants.                                                                                                                                          |
| New tests against the base | In a temporary tree from `node scripts/scratch-tree.mjs`, substituted only `git show 150c6ff:apps/server/src/church-directory.ts`. Ran `pnpm --filter @phon/server exec vitest run test/roster-sync-reads.test.ts test/youth-access.test.ts -t 'reads rows by people\|closes one live'`.                                                                                                                                          | The old scan read 77,783 rows and failed the 7,200 ceiling. The socket test passed. This substitution covers the entire production diff.                                                                                                                                                                      |
| Read ceiling               | Observed the [cursor row totals](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) after the second application of the same 60-person, 10-team, 120-membership roster in the local Worker runtime.                                                                                                                                                                                                       | The branch read 4,779 rows. The test bounds this roster application, including the before and after scans. It does not measure a full cron tick or deployed latency.                                                                                                                                          |
| Live sockets               | In the temporary tree, projected `c.people_count AS member_count` in the outer select only, keeping the cutoff binding and both counts intact. Reran the new socket test.                                                                                                                                                                                                                                                         | The first adult's socket failed to close within the helper's 2,000 ms limit. With the branch projection all three closed with 4403, and all three lost listing, history and socket access.                                                                                                                    |
| Counter lifetime           | Ran `sh docs/reviews/phon-206/repro/check-exec.sh`. Compared the same method before and after an uninstrumented roster application as a control.                                                                                                                                                                                                                                                                                  | The restoration assertion failed with the counter and passed in the control. See finding 1.                                                                                                                                                                                                                   |
| Project tests              | `pnpm test`                                                                                                                                                                                                                                                                                                                                                                                                                       | Passed. Server 1,015 integration and 30 Node tests. App 384 Node and 241 Jest tests. The app runner warned about layout event bubbling.                                                                                                                                                                       |
| Static and public checks   | `pnpm typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                                                                                                                     | Passed. The unused `syncCalls` warning in `docs/reviews/phon-192/repro/process-async.cjs:34` is present at the merge-base.                                                                                                                                                                                    |

**Overall:** The scan computes both counts per channel and preserves the access decisions tested. The new ceiling catches the old query, and the socket test catches an adult count that includes minors. One test cleanup can follow the PR.

## Approach decisions

- Keep both count expressions on church-scoped channel rows before joining current people. Keep member and oversight decisions in the existing grant functions.
- Scope the read counter to the measured work, following the restored SQL spy in `apps/server/test/failed-eviction.test.ts:255-267`. Keep the existing roster fixture and real directory call.

## Confirmed Issues

### 1. The roster test leaves its SQL counter installed after the measurement (LOW)

- **Location:** `apps/server/test/roster-sync-reads.test.ts:7-25,45`
- **Attribution:** Introduced. `git show 150c6ff:apps/server/test/roster-sync-reads.test.ts` confirms the file was absent. `git log --reverse -S'sql.exec = (' 150c6ff..HEAD` points to `4bdea10` ("phon#206 count each channel's members once in the access scan").
- **Real-world trigger:** Every run of this test leaves the wrapper on the live directory instance. Its random church ID limits the impact to that fixture. No production path or cross-church failure was found.

**Evidence**

```ts
const cursor = exec<T>(query, ...bindings)
cursors.push(cursor)
return cursor
```

**Failure mode**

The installed function keeps the cursor array reachable and adds later queries on that instance to it. The helper returns the sum without restoring the method. A rejected work callback also exits before cleanup. The probe observed a different SQL method after the helper returned. The same roster operation alone left the method unchanged. This departs from `nearest-in-repo-precedent`.

**Recommended fix**

Use a scoped [Vitest spy](https://vitest.dev/api/mock.html#mockrestore) on the directory's SQL method. Collect the real cursor totals inside the object after the work finishes and restore the spy in a finally block, including when the work or the tally throws.

**Remediation brief**

- **Design intent:** The test measures every directory SQL read during one repeated roster application. Cursor totals are read after consumption. The first application seeds the fixture and stays outside the measurement.
- **Full surface:** Change the import and helper in `apps/server/test/roster-sync-reads.test.ts:3,7-25`. Its sole caller is line 45. Mirror `apps/server/test/failed-eviction.test.ts:255-267`, retaining the asynchronous call to `apps/server/test/support/church.ts:70-91`. The spy must cover the awaited work and be restored inside the same directory.
- **Must preserve:** Both real roster applications, the read ceiling at line 48, and the original error if work fails. Check cleanup on success and a rejected callback. A setup or tally failure must fail the test, never return a zero total.
- **Do not touch:** The production scan, grant rules, socket test and existing idle eviction test. See the dismissals below.
- **Proof:** Run `sh docs/reviews/phon-206/repro/check-exec.sh` from the repository root. It adds a method identity check in a throwaway tree. It fails here with expected true, received false, and must pass after cleanup. Keep the `const read =` assignment and `expect(read).toBeLessThan` assertion as insertion points. Repeat the base substitution in the verification table to ensure the ceiling still fails on the old query.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **The socket test is green on the base.** The issue requires preserving this behavior. The wrong-count experiment demonstrated that the test catches a plausible regression in the new projection.
- **An empty channel disappears or another church contributes to its counts.** The counted rows start from channels. Both correlated counts retain church and channel keys. The comparison included empty channels and reused IDs across churches.
- **The instruction files conflict.** The root `CLAUDE.md` contains only `@AGENTS.md`, so both lead to the same rules.

## Minor / nits

None beyond finding 1.

## Test quality

Two tests added. One passed on the base and failed under a relevant count substitution. The other failed on the base at the row ceiling. Neither test is a removal test or tautology. Keep both and bound the lifetime of the counter.

## Before opening the PR

- The full project tests, type checks, lint and range privacy check passed. No production changes are needed for this review.
- Keep the review and its reproduction together. The temporary comparison and mutation fixtures are outside the branch.
- The independent adversarial pass still applies. The issue reserves merge for Nick.

## Verdict

Ready to open a PR with one LOW follow-up. Zero CRITICAL, HIGH or MEDIUM findings. Finding 1 concerns the test fixture only and does not block the PR.
