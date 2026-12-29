# Pre-PR review: phon#156 sign-out finishes, and takes the photos with it

**Branch:** `phon-156-sign-out` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `29686a8` (phon#156 Sign out: finish one the server never answered, and keep a deleted session gone) + 0 files with uncommitted changes, 0 untracked, 9 files total, +507 / −43
**Reviewed against:** the brief handed to this review (its criteria are listed under "Acceptance criteria"), phon#156 (closed; its epic body names no criterion for this work), `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 1 code-review agent + verify pass

## Acceptance criteria

| #   | Criterion                                                                                                                | Verdict                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | `images` and `gifs` go when a session ends and at a signed-out start, nothing else does, and a late download is not kept | Met. Side effect on the next session: finding 4                             |
| 2   | Signing out ends on the phone within `SIGN_OUT_LIMIT_MS`, whatever the server, push token or storage does                | Met, also with a write that never settles. That case has no test: finding 5 |
| 3   | A sign-out with no 2xx or 401 is tried again at the next start and at the front                                          | Met                                                                         |
| 4   | A session signed out of never signs anyone in again, and is deleted later                                                | Met, short of two storage failures together (finding 2, "Also closes")      |
| 5   | A person signed in meanwhile stays signed in, and a retry never stops their alerts                                       | Not met: findings 2 and 3                                                   |
| 6   | A normal start, sign-in and sign-out behave as before                                                                    | Met, except findings 1 and 4                                                |

## What was verified and how

Scratch checkouts of HEAD and of the merge-base, outside the repository, held every experiment.

| Check                                        | Method                                                                                                                          | Result                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Types and lint                               | `tsc --noEmit` for the app and `test/router`, `biome check .`                                                                   | Pass                                                     |
| App router tests                             | Jest at HEAD                                                                                                                    | 195 pass                                                 |
| App Node tests                               | `node --test 'test/*.test.ts'` at HEAD                                                                                          | 332 pass                                                 |
| Privacy                                      | `pnpm check:private --range origin/main..HEAD`                                                                                  | Pass                                                     |
| New tests against the base                   | The three test files at the merge-base, with a `finishSignOuts` that does nothing added so they load                            | 14 of 16 fail there. See Test quality                    |
| Mutations                                    | Eight edits to the source at HEAD, each run against the three test files                                                        | 3 caught, 5 survived (finding 5)                         |
| Findings 1 to 4                              | `repro/`, at HEAD                                                                                                               | 4 of 4 fail                                              |
| Finding 4 at the merge-base                  | The same repro test                                                                                                             | Passes, so the branch introduced it                      |
| Finding 1 on the server                      | A throwaway test in `apps/server/test/sessions.test.ts`: a session ended with no device named, then 91 days and a scheduled run | The device is still pushed to                            |
| Recommended fixes together                   | Applied in scratch: 24 Jest suites with the repros, types, and lint on `apps/app/src` and `apps/app/test`                       | All pass (199 tests)                                     |
| A write that never settles during a sign-out | Throwaway test                                                                                                                  | The person is signed out and the request is sent         |
| Native behaviour                             | Read expo-secure-store 58 and expo-file-system 58 sources                                                                       | As described in the findings. Not run on a device        |
| Server suite                                 | Not run in full                                                                                                                 | The branch changes no server file                        |
| A phone or simulator                         | Not run                                                                                                                         | The review drove the real modules on the test fakes only |

**Overall:** The core holds: a sign-out the server never answered is retried, a stored session on the list never signs anyone in, and the photos go. The retry itself has two gaps that touch other people: it can leave the last person's alerts on the phone for good, and it can delete a newer person's session. Both have small app-only fixes. Fix findings 1 and 2 before the PR opens. Finding 3 closes with the edit for finding 1.

## Approach decisions

- **When the push token goes with a retry:** decided after the token is read, by church. It goes when nobody is signed in or the signed-in session is for another church. Device rows are kept per church, so a token sent for one church cannot touch a row in another.
- **Deleting a session that is still stored:** by identity (the stored value is the token being finished), never by "nobody is signed in". This mirrors `clearSession(token)` in `apps/app/src/api/session.ts`, which acts only on the session it was given.

## Confirmed Issues

### 1. A retry made while someone from another church is signed in leaves the last person's alerts on the phone for good — MEDIUM

- **Location:** `apps/app/src/api/client.ts:513-518`
- **Attribution:** introduced. At the merge-base the unended session ran out after 90 days, and the server then deleted the person's devices (`deleteDevicesWithoutSession`, pinned by "stops alerting the phone of a person whose last session's lifetime is over"). Now the retry ends the session with no device named, and nothing deletes the row afterwards.
- **Real-world trigger:** a person signs out while the server cannot be reached. Before a retry gets through, someone signs in on that phone for a different church (a handed-down phone, or one person who serves at two churches). The next start's retry is accepted without the push token. Rare, since it needs a failed sign-out and a change of church. MEDIUM because the alerts carry one church's messages to someone else's phone.

**Evidence**

```ts
const over = await endSession(token, async () =>
  bearerToken() === null ? readDeviceToken() : null,
)
if (bearerToken() === null) await clearSession()
if (over) await signOutsToFinish.remove(token)
```

**Failure mode** — The server's `endSession` deletes a device only when the request names it ("leaves the person's devices alerting when it names none", `apps/server/test/sessions.test.ts`). It answers 204, so the entry leaves the list and no later try names the phone. In the server experiment the phone was still pushed to 91 days later. At the same church the row goes when the newer person's phone registers, because `registerDevice` deletes the token's row for that church first.

**Recommended fix**

```diff
-    const over = await endSession(token, async () =>
-      bearerToken() === null ? readDeviceToken() : null,
-    )
+    const over = await endSession(token, async () => {
+      const deviceToken = await readDeviceToken()
+      const current = bearerToken()
+      return current === null || churchOf(current) !== churchOf(token) ? deviceToken : null
+    })
```

In `apps/app/src/api/session.ts`, with `churchOf` added to the import in `client.ts`:

```ts
/** The church a session is for: the server makes a token as `<churchId>.<secret>`. */
export function churchOf(token: string): string {
  return token.slice(0, token.lastIndexOf('.'))
}
```

**Remediation brief**

- **Design intent:** `finishSignOuts` ends sessions left by earlier sign-outs. Naming the phone's push token makes the server drop that phone's device row, but only a row of the session's own person in the session's own church. The one person a retry could harm is the same person signed in again at the same church, so the token is held back for the same church only.
- **Full surface:** `apps/app/src/api/client.ts:505-520` (the function and its doc comment, which says the token goes along "only while nobody is signed in"); `apps/app/src/api/session.ts` (new `churchOf`); `apps/app/test/router/unfinished-sign-out.test.tsx:50,71,126,132,137-139`, whose tokens `left-session` and `newer-session` name no church and must become `church-1.left` and `church-1.newer`. Token format: `newSession` in `apps/server/src/session.ts:17`.
- **Must preserve:** a retry with a newer session at the same church sends no push token ("someone signed in meanwhile stays signed in, and this phone keeps alerting them"); with nobody signed in it sends one ("a later launch names the phone too, while nobody is signed in"); the read stays inside `PUSH_TOKEN_LIMIT_MS`, in `endSession`. The current code skips the token read when someone is signed in. The fix always reads it, which is intended.
- **Do not touch:** the server, by the brief. `signOut` itself, which always names the phone.
- **If the fix itself fails:** a push token read that fails or times out still counts as no token, as it does in `signOut` today.
- **Proof:** from the repo root, `cd apps/app && npx jest -c ../../docs/reviews/phon-156/repro/jest.config.cjs -t 'finding 1'`. Red at `29686a8`, green with the fix. Move the test into `unfinished-sign-out.test.tsx`.

### 2. A retry can delete the newer person's stored session — MEDIUM

- **Location:** `apps/app/src/api/client.ts:516-517`
- **Attribution:** introduced. At the merge-base nothing deleted the stored session at a start, so a failed read cost one launch and the next start signed the person in.
- **Real-world trigger:** a sign-out is still on the list, a newer person has signed in, and one start fails to read the stored session. `loadSession` handles that failure on purpose, and both platforms' native code can reject a read. How often it happens on a real phone was not measured. MEDIUM, capped for that reason: upgrade if crash or support data shows failed SecureStore reads at start.

**Evidence**

```ts
// With nobody signed in, a stored session is one the phone failed to delete.
if (bearerToken() === null) await clearSession()
```

`apps/app/src/api/session.ts:34` also yields "nobody signed in" for a session that is stored and good:

```ts
SecureStore.getItemAsync(SESSION_STORAGE_KEY).catch(() => null),
```

**Failure mode** — Stored `church-1.newer`, list `["church-1.left"]`, first read of the session fails. The retry then deletes `church-1.newer`, whatever the server answered. The person must sign in again, and their session stays alive on the server with no phone holding it.

**Recommended fix**

```diff
-    // With nobody signed in, a stored session is one the phone failed to delete.
-    if (bearerToken() === null) await clearSession()
-    if (over) await signOutsToFinish.remove(token)
+    const gone = await forgetStoredSession(token)
+    if (over && gone) await signOutsToFinish.remove(token)
```

In `apps/app/src/api/session.ts`, with `forgetStoredSession` added to the import in `client.ts`:

```ts
/**
 * Deletes a session that is still stored after its sign-out. Answers whether it is gone: while
 * someone is signed in the store is theirs, so nothing is deleted.
 */
export async function forgetStoredSession(token: string): Promise<boolean> {
  if ((await SecureStore.getItemAsync(SESSION_STORAGE_KEY)) !== token) return true
  if (state.get().token !== null) return false
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY)
  return true
}
```

**Remediation brief**

- **Design intent:** an entry stays on the list until the server says the session is over and the phone no longer stores it. While it is listed, `loadSession` refuses it. The delete must act only on the token being finished. No `await` may sit between the signed-in check and the delete call, so a sign-in's write is always queued after the delete.
- **Full surface:** `apps/app/src/api/client.ts:516-518` and `apps/app/src/api/session.ts` (new function). `signOut` keeps using `clearSession(token)`, which already acts on one session.
- **Must preserve:** "a session the phone failed to delete does not come back, and is deleted later" and "someone signed in meanwhile stays signed in, and this phone keeps alerting them" in `unfinished-sign-out.test.tsx`; the read counts in `signed-out-start.test.tsx` (an empty list reads nothing more). Dropped on purpose: `clearSession()` also set the in-memory session to null, where it already was null.
- **Do not touch:** `loadSession`'s treatment of an unreadable session as signed out. It is older than this branch and deliberate.
- **If the fix itself fails:** a read or delete that rejects ends this pass, the entry stays, and the next start or return to the front tries again.
- **Also closes:** an entry leaving the list while its session is still stored (the delete failed, and then the newer sign-in's write failed). And a failing delete no longer holds up other entries, because only the entry that is really stored is deleted.
- **Proof:** `cd apps/app && npx jest -c ../../docs/reviews/phon-156/repro/jest.config.cjs -t 'finding 2'`. Red at `29686a8`, green with the fix. Move the test into `unfinished-sign-out.test.tsx`.

### 3. A sign-in during a retry's push token read can stop that person's alerts — LOW

- **Location:** `apps/app/src/api/client.ts:513-515`
- **Attribution:** introduced.
- **Real-world trigger:** the same person signs in again at the same church in the moment between the check and the end of the token read. The read is from memory or local storage, so the moment is normally very short, up to 2 seconds when storage is slow. The alerts stop only if the phone's new registration also reaches the server before the retry does. LOW for that reason. This differs from the known limit in the brief, which covers a request already on its way.

**Evidence** — the code quoted in finding 1: `bearerToken() === null` is checked before `readDeviceToken()` is awaited.

**Failure mode** — Signed in during the read, the retry still sent `ExponentPushToken[phone]`. The server then deletes that person's row for this phone, and it stays silent until the next start.

**Recommended fix** — finding 1's diff, which reads first and checks after.

**Remediation brief**

- **Design intent:** the check must describe the moment the request leaves, not the moment the read starts.
- **Full surface:** the same lines as finding 1. One commit can close both.
- **Must preserve:** as finding 1.
- **Do not touch:** the known limit for a request already sent.
- **Proof:** `cd apps/app && npx jest -c ../../docs/reviews/phon-156/repro/jest.config.cjs -t 'finding 3'`. Red at `29686a8`, green with the fix.

### 4. A photo the last session was still downloading fails for the next person — LOW

- **Location:** `apps/app/src/api/images.ts:25`, with `:76-80`
- **Attribution:** introduced. The same repro passes at the merge-base, where the shared download was kept.
- **Real-world trigger:** a photo is still downloading on a slow connection when its reader signs out, and the next person opens the same photo before it ends. The picture is missing until the channel's messages change or the channel is opened again. LOW: a display gap that heals.

**Evidence**

```ts
const running = downloading.get(image.id)
if (running !== undefined) return running
```

**Failure mode** — The next session is handed the last session's promise, which now rejects with "The session ended while...".

**Recommended fix**

```diff
-  const running = downloading.get(image.id)
+  const key = `${bearerToken()} ${image.id}`
+  const running = downloading.get(key)
   if (running !== undefined) return running
   const download = fetchOnce(channelId, image).finally(() => {
-    downloading.delete(image.id)
+    downloading.delete(key)
   })
-  downloading.set(image.id, download)
+  downloading.set(key, download)
```

```diff
-  const downloaded = await download(new File(directory, `${name}.part`))
+  const downloaded = await download(new File(directory, `${randomUUID()}.part`))
```

with `import { randomUUID } from 'expo-crypto'`, which the channel screen already uses.

**Remediation brief**

- **Design intent:** one download per photo per session. The temporary name must be unique too: with a shared name, the last session's late `downloaded.delete()` can remove the next session's partial file.
- **Full surface:** `apps/app/src/api/images.ts:24-32` and `:76`. `localGif` shares `keptFile`, so it gets the unique name as well.
- **Must preserve:** a second request for a photo in the same session shares the running download; the final file name stays `<id>.<ext>`; "a photo that arrives after its session ended is not kept" and its GIF case in `forget-images.test.tsx`. Changed on purpose: a retried download no longer overwrites an old partial file. A partial left by a stopped app stays in the folder until `forgetImages` deletes the folder.
- **Do not touch:** the session check before `move`.
- **Proof:** `cd apps/app && npx jest -c ../../docs/reviews/phon-156/repro/jest.config.cjs -t 'finding 4'`. Red at `29686a8`, green with the fix.

### 5. Five of the new safeguards can be removed with no test failing — LOW

- **Location:** `apps/app/test/router/unfinished-sign-out.test.tsx`, `apps/app/test/router/forget-images.test.tsx`
- **Attribution:** introduced. The rules are `test-every-fallback-path` and `tests-can-go-red`.
- **Real-world trigger:** none today. A later edit could remove one unnoticed. LOW for that reason.

**Evidence** — each edit was made alone, and the three test files stayed green:

| Safeguard                                                              | Edit that survives                                 |
| ---------------------------------------------------------------------- | -------------------------------------------------- |
| `client.ts:495`, a stuck store cannot hold a sign-out up (criterion 2) | `void signOutsToFinish.add(token)` becomes `await` |
| `images.ts:94`, a folder that cannot be deleted                        | the `try` and `catch` removed                      |
| `session.ts:35`, a list that cannot be read                            | the `.catch` removed                               |
| `sign-out.ts:33`, one finish at a time                                 | `??=` becomes `=`                                  |
| `unfinished-sign-outs.ts:30`, changes to the list in order             | `last.then` becomes `Promise.resolve().then`       |

**Recommended fix** — one test for each, in the existing files:

1. With a `setItemAsync` that never settles, a sign-out sends its request and `bearerToken()` is null.
2. With the fake `Directory.delete` throwing for `images`, a session's end still shows sign-in and deletes `gifs`.
3. With only the list's read failing, a stored session that is not listed signs in.
4. With `/me/sign-out` held, two `finishSignOuts()` calls send one request.
5. With slow writes, an `add` and a `remove` asked for together leave the right list. This one fits a plain `node --test` file on `unfinishedSignOuts`, as `apps/app/test/push-token.test.ts` does for `phonePushToken`.

**Remediation brief**

- **Design intent:** each safeguard exists for a failing store or two calls at once, so its test has to make that happen.
- **Full surface:** the five sites above. `launch({ failing })` offers only calls that reject, so test 1 needs a call that never settles. The fake `Directory.delete` never throws, so test 2 needs a way to make it.
- **Must preserve:** the 16 tests in the three files.
- **Do not touch:** the production code. All five safeguards are right as written.
- **Proof:** make each edit in the table, see its new test fail, then restore the line.

### 6. Comment hygiene — LOW (aggregated)

- `apps/app/src/api/client.ts:501` — "The phone is signed out in memory, and the list keeps the session from coming back." → "The phone is signed out in memory, and the list, when it could be written, keeps the session from coming back."

## Needs Further Investigation

None.

## Reviewed and Dismissed

- A stored list that is not a JSON array stops the launch or the feature — only `unfinishedSignOuts` writes the key, always as an array, so the input would have to be made by hand.
- A list that cannot be read signs the person back in — it needs the session's own delete to have failed or been cut off, and then this one read to fail while the session's read beside it works. Treating an unreadable list as "signed out" would sign out members on a storage fault instead.
- `if (token === bearerToken()) continue` skips a listed session that is current — that is the sign-out under way, and its removal sends a second request (caught by a test).
- `Promise.all` in `loadSession` waits for a list read that never settles — the session's read beside it goes to the same native store and already had no limit.
- A write that never settles keeps `signOut` and later `finishSignOuts` calls waiting until a restart — the person is already signed out and the request already sent, and nothing in the native code was found that would leave a write unsettled.
- A retry answered 426 shows the update screen to a signed-out person — every other server call does the same, and the entry stays for later.
- A session ending during the final `move` leaves a file — the folder is deleted at once and the move is one rename. The next signed-out start would clear it.
- `downloaded.delete()` throws on a phone when the file is already gone — the download still fails and nothing is kept.
- Pushes for a sign-out whose push token read timed out — older than this branch and unchanged.

## Minor / nits

- `unfinished-sign-out.test.tsx`, "an app stopped in the middle of a sign-out starts signed out": the held sign-out is never answered, so its 10 second limit still runs after the test and could delete the shared fake store's session under a later test on a very slow runner. Answering the held request at the end removes it. Jest's "worker process has failed to exit gracefully" warning is not from this branch: the merge-base prints it too.
- `forget-images.test.tsx`: the fake `delete()` and `move()` accept a missing file, and the native ones throw.

## Test quality

15 tests added and 1 changed · 2 green against the base with a do-nothing `finishSignOuts` · no tautology shapes and no removal tests found.

- "a sign-out the server answered leaves nothing to finish" and "a sign-out still under way is not sent a second time" pass on that stub because it sends nothing. Both guard real behaviour: each fails when its line is removed at HEAD. Keep both.
- Gaps: finding 5.

## Before opening the PR

- **CI readiness:** types, lint, the app suites and the privacy check pass at HEAD. The server suite was not run here.
- **Commit hygiene:** the tree was clean. This review adds only `docs/reviews/phon-156/`.
- **Likely reviewer asks:** a run on a phone of an offline sign-out followed by a restart, since no test reaches the real secure store. phon#156 is closed, so the PR should say which issue it closes, if any.

## Verdict

**Not ready.** Findings 1 and 2 (MEDIUM) must be fixed before the PR opens. Finding 3 closes with finding 1's edit. Findings 4, 5 and 6 (LOW) can follow.

## Remediation

| Finding | State | Commit    | Proof                                                                                                            |
| ------- | ----- | --------- | ---------------------------------------------------------------------------------------------------------------- |
| 1       | Fixed | `5633557` | "someone from another church signed in meanwhile gets no more alerts of the last person" failed first and passes |
| 2       | Fixed | `9e12bff` | "a start that cannot read the newer session leaves it for the next one" failed first and passes                  |
| 3       | Fixed | `5633557` | "someone who signs in while the phone looks up its push token keeps their alerts" failed first and passes        |
| 4       | Open  |           | A photo missing until the channel reloads. Its test is not committed                                             |
| 5       | Open  |           | Tests to add, the code is right                                                                                  |
| 6       | Open  |           | One comment                                                                                                      |

At `9e12bff`, on Node 24: lint and type check pass, 969 and 29 server tests pass, and 332 and 198 app tests pass. `repro/` is not committed.
