# Pre-PR review: phon#156 sign-out finishes, and takes the photos with it (adversarial)

**Branch:** `phon-156-sign-out` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `45a8b88` (phon#156 Review 3: name the fixes), with no uncommitted changes, 12 files total, +1296 / −43
**Delta under review:** a re-check of the fixes for `docs/reviews/phon-156/pre-pr-review-3.md`, and nothing else:

- `d3cd6e1` phon#156 pre-PR review 3 finding 1: A sign-out is finished only once the phone no longer stores its session
- `aa5bae5` phon#156 pre-PR review 3 finding 2: A start that cannot read the unfinished sign-outs signs no one in

The closure table of review 3 names the same two commits.

**Reviewed against:** findings 1 and 2 of review 3, and the behaviour on the parent of each fix
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass, re-check

## What was verified and how

The checks load the app's real modules on the router tests' fake store and fake server, on Node 24. No phone or simulator was used. Review 3's `repro/` folder was not kept, so its A1 and A2 repros were written again from that doc. "Before" is `9673a14` for fix 1 and `d3cd6e1` for fix 2, each in a scratch copy of the app.

| Check                                                                                                                             | Method                                                  | Result                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Finding 1: another request is refused during the sign-out, and the phone's delete fails, never ends, or fails only the first time | Jest, 3 cases, before and at HEAD                       | Closed. All 3 fail before and pass at HEAD                                                          |
| Finding 1: the test that the fix added                                                                                            | Jest, before and at HEAD                                | Fails before, passes at HEAD                                                                        |
| Finding 2: the session is stored and listed, and the list cannot be read once, or at all                                          | Jest, 2 cases, before and at HEAD                       | Closed. Both fail before and pass at HEAD                                                           |
| Finding 2: the assertion that the fix added                                                                                       | Jest, before and at HEAD                                | Fails before, passes at HEAD                                                                        |
| R1: a plain sign-out                                                                                                              | Jest, before and at HEAD                                | Held                                                                                                |
| R2: a sign-in while the sign-out waits for the server                                                                             | Jest, before and at HEAD                                | Held                                                                                                |
| R3: a sign-in while the sign-out makes its new check of the store                                                                 | Jest, before and at HEAD                                | Held                                                                                                |
| R4: a store read that never ends, after the delete                                                                                | Jest, before and at HEAD                                | Held                                                                                                |
| R5: a good session after one start that could not read the list                                                                   | Jest, before and at HEAD                                | Held                                                                                                |
| R6: the retry at a start that could not read the list                                                                             | Jest, before and at HEAD                                | Broke, finding 1 below. Passes before fix 2, fails at HEAD                                          |
| R7: a sign-in that lands before the list read fails                                                                               | Jest, before and at HEAD                                | Held                                                                                                |
| The recommended fix below                                                                                                         | A scratch copy of HEAD with the diff                    | The 199 router tests and all 12 re-check cases pass, R6 included, and `tsc -p .` for the app passes |
| Router tests at HEAD                                                                                                              | Jest                                                    | 199 pass                                                                                            |
| Node tests at HEAD                                                                                                                | `node --test`                                           | 332 pass                                                                                            |
| Type check for the app, lint and the privacy check at HEAD                                                                        | `pnpm typecheck`, `biome check .`, `pnpm check:private` | Pass                                                                                                |
| Server suite                                                                                                                      | Not run                                                 | The fixes change no server file. `endSession` in `church-directory.ts` was read                     |

**Overall:** Both MEDIUM findings of review 3 are closed. Fix 2 has one LOW regression, which review 3's closure table already predicted: it opens a second way into that review's open finding 3. One small diff closes both ways in: R6 passes with it here, and review 3 ran it for the first way in.

## Confirmed Issues

### 1. After a start that cannot read the list of sign-outs, a retry names the phone and can stop its alerts — LOW

- **Location:** `apps/app/src/api/client.ts:519`, reached through `apps/app/src/api/session.ts:36`
- **Attribution:** introduced, by `aa5bae5`. The same input gives the right result on its parent, `d3cd6e1`. The wrong result is the one in finding 3 of review 3, which is still open, by a new path.
- **Real-world trigger:** a person's sign-out was never answered, and they signed in again at the same church. At a later start the first read of the list fails and the retry's own read of it works. No occurrence was measured. LOW, as finding 3 of review 3 is: the app shows them signed out in that launch, and signing in, or the next start that reads both, registers the phone again.

**Evidence**

```ts
const current = bearerToken()
return current !== null && churchOf(current) === churchOf(token) ? null : deviceToken
```

**Failure mode**: the phone stores `church-1.newer` and lists `church-1.left`. Before fix 2, that start signs `church-1.newer` in, and the retry for `church-1.left` carries no push token. At HEAD the start shows nobody signed in, so `current` is null and the retry carries `ExponentPushToken[phone]`. The server's `endSession` then deletes that device's row when both sessions are the same person's, so the phone gets no alerts until it registers again. That last step was read in `church-directory.ts`, not run.

**Recommended fix**, in `client.ts`, with `storedSession` added to the import from `./session`. It is the diff of finding 3 in review 3:

```diff
-      const current = bearerToken()
-      return current !== null && churchOf(current) === churchOf(token) ? null : deviceToken
+      const stored = await storedSession()
+      const current = bearerToken() ?? stored
+      return current !== null && current !== token && churchOf(current) === churchOf(token)
+        ? null
+        : deviceToken
```

and in `session.ts`:

```diff
+export function storedSession(): Promise<string | null> {
+  return SecureStore.getItemAsync(SESSION_STORAGE_KEY)
+}
```

**Remediation brief**

- **Design intent:** a retry names the phone so the last person's alerts stop, except where that could stop the alerts of someone signed in at the same church. A start that cannot read the store shows nobody signed in, though a good session may be stored. "Signed in" has to include that stored session here.
- **Full surface:** `apps/app/src/api/client.ts:517-521`, its import list at `:40-46`, and one new export in `apps/app/src/api/session.ts`. `finishSignOuts` is the only place that chooses whether to name the phone.
- **Must preserve:** `bearerToken()` is read after every wait, so a sign-in during the push token read or the store read is still seen. `current !== token` keeps the push token in the request when the stored session is the one being finished. `loadSession` still signs nobody in when the list cannot be read, which is finding 2 of review 3. All are pinned by `apps/app/test/router/unfinished-sign-out.test.tsx`.
- **The fix's own failure:** when the store still cannot be read, `storedSession` throws, and `withinLimit(...).catch(() => null)` in `endSession` sends no push token. The last person's alerts can then stay on this phone if they hold another session.
- **Do not touch:** `signOut`'s own use of the push token. It signs out the current person, so it always names the phone.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t R6` fails now and must pass after. The repro is `docs/reviews/phon-156/repro/unread-list.test.tsx`.

## Reviewed and Dismissed

- held: R1, a plain sign-out. Nothing stays stored or listed.
- held: R2, a sign-in while the sign-out waits for the server. The new session stays in memory and in the store, and the list empties.
- held: R3, a sign-in while the sign-out makes its new check of the store. The new session is not deleted, and the next start signs it in.
- held: R4, a store read that never ends after the delete. The phone is signed out in memory, and a newer session can still sign in and out.
- held: R5, a good session after one start that could not read the list. The next start signs it in.
- held: R7, a sign-in that lands before the list read fails. The sign-in wins.
- cleared: the sign-in screen for a person who never signed out, when only the list read fails. Review 3 names it as the price of its fix for finding 2.
- not run: the phone's real Keychain and Keystore. The pass had no device step.

## Verdict

No merge blocker. Findings 1 and 2 of review 3 are closed. There is 1 LOW regression, a follow-up that belongs with the open finding 3 of review 3, since one diff closes both.
