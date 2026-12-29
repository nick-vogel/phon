# Pre-PR review: phon#182 re-check of the fixes for review 4 (adversarial)

**Branch:** `phon-182-push-taps` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `b286dcc` (phon#182 pre-PR review 3 and 4 remediation) + 0 files with uncommitted changes, 36 files total, +2027 / −150. The tree was clean at the start.
**Re-checked doc:** `docs/reviews/phon-182/pre-pr-review-4.md` (`--recheck`)
**Scope:** the two fix commits. `7f471a8` finding 1: remember the last 50 opened taps, not only the newest. `f7f1a83` finding 3: keep the member the app holds until a fresh answer is here. The closure table names the same two.
**Reviewed against:** `pre-pr-review-4.md`, its findings 1 and 3
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass, one reader, no agents

## What was verified and how

Tests ran on Node 26.3.0 as router tests, over the repo's own fakes for the phone and the server. The parents of the fixes, `8b4473c` and `9469873`, ran in scratch copies outside the repository. No phone, simulator or emulator was used.

| Check                                                       | Method                                                                                                                    | Result                                                                                                    |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Finding 1's repro (`rehanded-tap`)                          | Review 4's file, on `8b4473c` and on HEAD                                                                                 | Fails on the parent, passes at HEAD                                                                       |
| Finding 3's repro (`flag-off`)                              | Review 4's file, on `9469873` and on HEAD                                                                                 | The "a tap" case fails on the parent, both cases pass at HEAD                                             |
| The test each fix added                                     | HEAD's `tapped-push.test.tsx` run on each fix's parent, narrowed to the new test                                          | Each fails on its parent and passes at HEAD                                                               |
| Finding 2's repro (`menu-over-screen`)                      | Review 4's file on HEAD                                                                                                   | Both cases still fail, as the closure table says: open, not fixed                                         |
| Regression probes for `7f471a8`                             | Five probes on `8b4473c` and HEAD: the newest tap again, three taps in a row, a failing read, a failing write, 50 taps    | Nothing worse. Three taps in a row fail on the parent only, which is finding 1                            |
| Regression probes for `f7f1a83`                             | Five probes on `9469873` and HEAD                                                                                         | **Two pass on the parent and fail at HEAD** (finding 1 below). The other three are the same on both sides |
| Router tests                                                | Jest, all 26 files at HEAD                                                                                                | 218 pass                                                                                                  |
| App Node tests                                              | `node --test 'test/*.test.ts'` at HEAD                                                                                    | 336 pass                                                                                                  |
| App types, lint, privacy                                    | `tsc -p .` for the app, `biome ci .`, `pnpm check:private` on the tree and on `origin/main..HEAD`                         | Pass                                                                                                      |
| Recommended fix for finding 1 below                         | Applied to a scratch copy, then the new repro, the probes, review 4's two repros and the tap, slow-network and auth tests | All pass, and so do the app's types and lint on the file                                                  |
| Types of `test/router`, server suite, script tests, Node 24 | Not run: neither fix touches `apps/server` or `scripts/`, and Node 24 is not installed here                               | Left to CI                                                                                                |

**Overall:** Findings 1 and 3 are closed. The fix for finding 3 brought one small regression, LOW: in two cases the app throws away the fresh answer a tap got. It does not block the merge.

## Prior-review closure

| Finding | Verdict   | Why                                                                                                                                         |
| ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Closed    | The first tap stays closed when it is handed over after a second one was opened. So does each of three taps in a row, and the newest of 50. |
| 2       | Open, LOW | Not marked as fixed, so not re-checked beyond its repro. It waits for a decision on the patch to the chat library.                          |
| 3       | Closed    | With the flag off and the server failing, a tap leaves the New channel button where it was.                                                 |

## Confirmed Issues

### 1. The fresh member a tap reads is thrown away when none was held, or when an earlier tap answered first — LOW

- **Location:** `apps/app/src/api/client.ts:177-183`
- **Attribution:** introduced by `f7f1a83`. `git log -S'kept !== null && me === kept' origin/main..HEAD -- apps/app/src` names that commit alone. Both cases pass on its parent, `9469873`.
- **Real-world trigger:** someone who may create channels starts Phon on a bad connection, and the load of who they are fails. They tap a notification, which gets through. They go back to the channel list and the connection has dropped again. The New channel button is missing, though the app had the answer a moment before.
- **Severity:** LOW. The button comes back with the next load that succeeds, and nothing is lost. The second case needs a role to change between the reads of two quick taps, so it is rarer still.

**Evidence**

```ts
export async function readMeAgain(): Promise<Member> {
  const kept = me
  const loading = loadMe()
  const member = await loading
  if (kept !== null && me === kept) me = loading
  return member
}
```

**Failure mode**, both executed:

- **None held.** `/me` answers 500 at the start, 200 for the tap, then 500 again. `kept` is null, so the 200 is not kept, and the list's own `getMe()` asks again and fails. On the parent the button shows. At HEAD it does not.
- **Two taps, answered in order.** Both reads start while the same member is held. The first answer replaces it, so for the second `me === kept` is false, and the newer answer is dropped. On the parent `getMe()` gives the second answer. At HEAD it gives the first, until a pull or another tap.

**Recommended fix** (tried on a copy: the repro passes, and so do the suites named below)

```diff
 let me: Promise<Member> | null = null
+let reads = 0
+let oldestKept = 0

 // A new session is a new member, so the cached one goes whenever the session changes.
-subscribeSession(() => {
-  me = null
-})
+subscribeSession(forgetMe)

 export function forgetMe(): void {
   me = null
+  oldestKept = reads + 1
 }
```

```diff
     const loading = loadMe()
     me = loading
+    oldestKept = ++reads
     loading.catch(() => {
```

```diff
 export async function readMeAgain(): Promise<Member> {
-  const kept = me
+  const read = ++reads
   const loading = loadMe()
   const member = await loading
-  if (kept !== null && me === kept) me = loading
+  if (read >= oldestKept) {
+    me = loading
+    oldestKept = read
+  }
   return member
 }
```

**Remediation brief**

- **Design intent:** the app holds one answer to who the person is, and the newest one asked for wins. Reads are numbered as they are sent. `oldestKept` is the number of the oldest read whose answer may still be held: the one held now, or, after a sign-out or a `forgetMe()`, the next one sent. An answer to an older read is still returned to whoever asked, and is not held.
- **Full surface:** `apps/app/src/api/client.ts:144-183` only. `readMeAgain` has one caller, `apps/app/src/open-tapped-push.ts:50`, unchanged. The callers of `forgetMe` (`app/index.tsx:198`, `app/birthdate.tsx:60` and `:67`, `client.ts:229`) and of `getMe` (`app/index.tsx:143`, `app/new-channel.tsx:47`, `app/settings.tsx:40`) stay as they are. Add the two cases of the repro to `apps/app/test/router/tapped-push.test.tsx`, after "a tap the server does not answer keeps what the app knows of the person" (`:189`). They need `getMe` imported there.
- **Must preserve:** a read that fails leaves the held member, which is review 4's finding 3. A sign-out during a tap's read never leaves the last person's answer for the next one. A `forgetMe()` during the read wins. A failed `getMe()` load is not kept. Everyone who asks through `getMe()` while it loads shares one request. Suites: `tapped-push.test.tsx`, `slow-network.test.tsx`, `auth-routing.test.tsx`.
- **If the fix fails:** a read that fails rejects before the number is compared, so nothing held changes and the caller drops the tap.
- **Do not touch:** `opened-push.ts`, whose fix holds.
- **Proof:** from the repo root, `pnpm --filter @phon/app exec jest --silent --config ../../docs/reviews/phon-182/repro/jest.config.cjs fresh-member-kept`. Both cases fail now and have to pass after.

## Reviewed and Dismissed

- held: a sign-out while a tap's read is under way, then a sign-in as someone else. The late answer is not kept for the new person. Same on both sides.
- held: a role granted while the app runs, then a tap that is answered. The New channel button shows, even when the next load fails. Same on both sides.
- held: a start from a tap asks the server who the person is twice, on the parent and at HEAD, so the fix sends no extra request there.
- held: the phone's storage failing to read. Taps still open, on both sides.
- held: the phone's storage failing to write once. The tap opens, and the next tap is remembered, on both sides.
- held: 50 taps with made-up IDs of 35 characters, shaped like Android's. The stored list is 1901 bytes and the newest tap stays closed.

## Verdict

**Ready to merge as far as this re-check goes.** The MEDIUM finding that blocked the merge is closed, and so is finding 3. The one regression, finding 1 here, is LOW and can be a follow-up. Review 4's finding 2 stays open, also LOW.
