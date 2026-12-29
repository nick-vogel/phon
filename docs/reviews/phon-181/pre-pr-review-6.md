# Pre-PR review: phon#181 Fix six small server faults from the code audit (adversarial, re-check of review 5)

**Branch:** `phon-181-small-server-faults` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `bf09e94` (phon#181 Review 5: name the fix) + 0 files with uncommitted changes, 0 untracked, 29 files total, +1724 / −121
**Re-checked doc:** `docs/reviews/phon-181/pre-pr-review-5.md` (added at `56e022a`, phon#181 pre-PR review 5)
**Scope:** the one fix commit, which matches the closure table

- `fb9725f` finding 1: No birthdate entry is saved while an approval of an older one is being written

**Reviewed against:** phon#181, `pre-pr-review-5.md`, `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass, one reader

## What was verified and how

"Parent" is `fb9725f^`, and "patched" is HEAD with the fix recommended below. Both ran in a temporary folder with the worktree's `node_modules`. Everything ran on Node 26.3.0, not the Node 24 in `.nvmrc`.

| Check                                                      | Method                                                                                                                                                                                                      | Result                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Finding 1's own repro                                      | `repro/slow-approval-over-under-18.test.ts` at HEAD. It was not in this folder, so it was copied from the reviewer's scratch folder                                                                         | Passes                                                                     |
| The same race, written again                               | `repro/approval-hold.test.ts` on the parent and at HEAD                                                                                                                                                     | Parent: the entry answers 200 and the adult date replaces it. HEAD: passes |
| The fix's three regression tests                           | `birthdate-entry.test.ts` from HEAD, run on the parent and at HEAD                                                                                                                                          | Parent: those 3 fail, the other 55 pass. HEAD: 58 pass                     |
| The hold when the directory leaves memory during the write | `repro/hold-lost-on-eviction.test.ts` at HEAD: a forced eviction, and 13 seconds with no call to the directory                                                                                              | Broke both ways (finding 1)                                                |
| What worked on the parent                                  | `repro/approval-hold.test.ts`: another person's entry during the write; an entry after an approval that was refused, stopped or lost its connection; a second approval during the write; a decline after it | The same on both sides                                                     |
| Existing tests                                             | All server Vitest files at HEAD, in three shards with a 30-second test limit; the server's Node tests; server types                                                                                         | 985 and 30 pass, types pass                                                |
| The fix recommended below                                  | Patched: all three repro files; `birthdate-entry`, `badge` and `roles`; server types; Biome on the changed file                                                                                             | 8 and 104 pass, types and lint pass                                        |
| App tests, a phone, the real Planning Center               | Not run                                                                                                                                                                                                     | The fix commit changes no app file. No credentials were used               |

**Overall:** The fix closes the race for a write that overlaps an entry while the directory stays in memory, and it broke nothing that worked. It does not close it fully. Cloudflare can drop the directory's memory after about 10 quiet seconds, and the hold goes with it, so a slower approval on a quiet church still replaces an under-18 birthdate Phon said it saved. A timer of a few lines keeps the hold.

## Prior-review closure

| Finding of review 5 | Marked             | Verdict                                                                                                                     |
| ------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 1 (MEDIUM)          | Fixed in `fb9725f` | Partly closed: closed while the directory stays in memory, open once it has been idle for about 10 seconds (finding 1 here) |
| 2 (LOW)             | Open               | Not re-checked, no fix                                                                                                      |
| 3 (LOW)             | Open               | Not re-checked, no fix                                                                                                      |

## Confirmed Issues

### 1. The hold on a person's entries is lost after about 10 quiet seconds, so a slow approval can still replace an under-18 birthdate Phon said it saved — MEDIUM

- **Location:** `apps/server/src/church-directory.ts:138` and `:441-459`
- **Attribution:** pre-existing, narrowed by this branch. It is what is left of finding 1 of review 5. On the parent of `fb9725f` any overlap did this.
- **Real-world trigger:** an admin approves an adult birthdate and Planning Center takes more than about 10 seconds to act on the `PATCH`. No request of that church reaches the directory for 10 seconds. The person then saves the corrected under-18 date, and that read and write both finish before the `PATCH` takes effect. This is much rarer than the original finding. No Planning Center write time was measured, and `updateBirthdate` sets no time limit. It keeps the original MEDIUM because the consequence is unchanged: a minor is recorded as an adult with no error to anyone.
- **Not the limit review 5 accepted:** that review accepted "a directory restart during the write", as did the README. Idling out is not a rare restart. It is what the platform does to any quiet directory, and it cuts the stated minute to about 10 seconds.

**Evidence**

```ts
    this.approvalWrites.set(write, {
      person: `${identity.churchId}\n${personId}`,
      until: Date.now() + APPROVAL_WRITE_MS,
    })
    return { ...waiting, write }
```

**Failure mode** — the approval calls `startApproval`, which returns, and then waits on Planning Center in the Worker, so nothing is running in the directory. After 13 seconds with no call to it, in the local runtime, the hold was gone. Ned's under-18 entry answered 200. The approval's write landed after it, and after the next sync Phon held the adult date: `{"entry":200,"approved":"approved","writes":["2011-12-28","1996-12-28"],"birthdate":"1996-12-28"}`.

Cloudflare's [lifecycle page](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) gives 10 seconds of inactivity for an object that can hibernate, says the in-memory state is then discarded, and lists a pending `setTimeout` among the things that prevent it. An object that cannot hibernate is evicted after 70 to 140 seconds, which is longer than the one-minute hold.

**Recommended fix** — Keep a timer pending for as long as the hold lasts.

```diff
--- a/apps/server/src/church-directory.ts
+++ b/apps/server/src/church-directory.ts
-  private readonly approvalWrites = new Map<string, { person: string; until: number }>()
+  private readonly approvalWrites = new Map<
+    string,
+    { person: string; until: number; timer: ReturnType<typeof setTimeout> }
+  >()
@@ startApproval
       until: Date.now() + APPROVAL_WRITE_MS,
+      timer: setTimeout(() => this.approvalWrites.delete(write), APPROVAL_WRITE_MS),
     })
@@ endApproval
+    clearTimeout(this.approvalWrites.get(write)?.timer ?? null)
     this.approvalWrites.delete(write)
```

**Remediation brief**

- **Design intent:** the directory is the one place an approval and an entry both pass, so the hold lives there. It must last as long as the write, up to `APPROVAL_WRITE_MS`. Correct behaviour: a person told 200 for an under-18 date is not left with the adult one.
- **Full surface:** `apps/server/src/church-directory.ts:138` (the map), `:441` (`startApproval`) and `:457` (`endApproval`). The reader at `:250` and the caller at `apps/server/src/birthdates.ts:94-106` do not change. Say in the comment at `church-directory.ts:132-137` that the timer is what keeps the directory in memory, since it otherwise looks redundant beside `until`.
- **Must preserve:** `until` stays, because the test "is taken a minute later when the approval could not say its write was over" moves only `Date`. Each approval keeps its own hold, so ending one leaves another's. The three tests of `fb9725f` stay green.
- **What the fix leaves open:** a real restart, such as a deploy or a crash, and a write longer than a minute. The README and the comments already say so, and are right once idling out no longer counts.
- **Failure of the fix itself:** when `endApproval` never comes, the timer removes the hold after a minute, and the directory stays in memory at most that much longer.
- **Do not touch:** the second check in `startApproval`, and the under-18 entry's early drop of the request.
- **Regression test:** the forced-eviction case takes about a second with the fix and needs no 13-second wait. It fits in `birthdate-entry.test.ts` beside the tests of `fb9725f`. An eviction waits for a pending timer, so the test must not await it before the entry.
- **Proof:** from the repo root, `pnpm --dir apps/server exec vitest run --root . --config ../../docs/reviews/phon-181/repro/vitest.config.ts hold-lost`. Both cases fail now and pass with the diff.

## Reviewed and Dismissed

- held: an entry during the write, with the directory in memory, is refused with 502, and the approval's date is the only one written.
- held: an entry of another adult date during the write no longer answers 200 and then disappears, as it did on the parent. It answers 502, which review 5 declared as intended.
- held: another person's under-18 entry during the write answers 200 on both sides.
- held: an entry right after an approval that Planning Center refused, that stopped on a changed date, or that lost its connection answers 200 on both sides, so no hold is left behind.
- held: a second approval during the write, and a decline after it, answer the same on both sides.
- cleared: an under-18 entry already past the hold's check when the approval starts. `birthdateEntry` has dropped the request by then, so `startApproval` answers `not-found`.
- cleared: an entry between the stored birthdate and `endApproval`. `birthdateEntry` checks the birthdate on file before the hold, so it answers `conflict`, as before.

## Verdict

One finding, the open part of finding 1 of review 5: 0 CRITICAL, 0 HIGH, 1 MEDIUM, 0 LOW. It is a merge blocker. No regression was found.

## Remediation

| Finding | Commit    | What changed                                                                                                                                                                                                                               |
| ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | `93bc81b` | A timer runs for as long as the hold lasts, at most a minute, so the directory stays in memory. The test forces an eviction during the write, and fails without the timer: the entry is then answered as if no approval was being written. |

The full suite passes at the fix: server 986 and 30, app 333 and 183, lint and types. The recommended `clearTimeout(... ?? null)` did not pass the type check under the Node types the tests load, so the fix checks that the hold is there first.
