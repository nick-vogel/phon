# Pre-PR review: phon#156 sign-out finishes, and takes the photos with it (adversarial)

**Branch:** `phon-156-sign-out` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `cba5714` (phon#156 pre-PR review 2), with no uncommitted changes, 11 files total, +1014 / −43
**Reviewed against:** the ticket brief ("sign-out finishes, and takes the photos with it"), its six acceptance criteria and its known limits, phon#156, `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

The six criteria, by the numbers this doc uses:

1. The `images` and `gifs` folders are deleted when a session ends and at a signed-out start, nothing else is touched, and a download that ends after its session did is not kept.
2. Signing out ends on the phone within `SIGN_OUT_LIMIT_MS`, whatever the server, the push token or the secure storage does.
3. A sign-out not answered with a 2xx or a 401 is tried again at the next start and as the app comes to the front.
4. A session the person signed out of never signs anyone in again, and is deleted from the phone at a later try.
5. A person signed in meanwhile stays signed in, and a retry never stops their alerts.
6. A normal start, sign-in and sign-out behave as before.

## What was verified and how

The attacks load the app's real modules on the router tests' fake store and fake server. No phone or simulator was used.

| Check                                                                                   | Method                                         | Result                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1: another request is refused during a sign-out, and the stored session is not deleted | Jest repro                                     | Broke, finding 1                                                                                                                                                                                          |
| A2: a start where only the list of sign-outs cannot be read                             | Jest repro                                     | Broke, finding 2                                                                                                                                                                                          |
| A3: a start where only the newer stored session cannot be read                          | Jest repro                                     | Broke, finding 3                                                                                                                                                                                          |
| A4: the store, the push token and the server never answer                               | Jest, fake clock                               | Held                                                                                                                                                                                                      |
| A5: a sign-out begun while an older one is being finished                               | Jest                                           | Held                                                                                                                                                                                                      |
| A6: a sign-in while a finished sign-out reads the store                                 | Jest                                           | Held                                                                                                                                                                                                      |
| A7: three unfinished sign-outs, the first never answered                                | Jest, fake clock                               | Held                                                                                                                                                                                                      |
| A8: the next session opens a photo the last one was still downloading                   | Jest repro                                     | Broke, finding 4                                                                                                                                                                                          |
| A9: the next session picks a GIF the last one was still downloading                     | Jest repro                                     | Broke, finding 5                                                                                                                                                                                          |
| The same repros on `e243281`                                                            | A scratch copy of the base app                 | A8 passes. A1, A2 and A9 fail there too. A3 cannot run, since the base has no retry                                                                                                                       |
| The recommended fixes together                                                          | A scratch copy of the head with all five diffs | The 5 repros pass, the 198 router tests pass, and `tsc` for the app passes. 318 Node tests pass and one file, `chat-patch-worklets.test.ts`, fails only because the scratch copy has no `patches/` folder |
| Router tests at HEAD                                                                    | Jest                                           | 198 pass                                                                                                                                                                                                  |
| Node tests at HEAD                                                                      | `node --test`                                  | 332 pass                                                                                                                                                                                                  |
| Lint and the privacy check at HEAD, with the repro files                                | `biome check .`, `pnpm check:private`          | Pass                                                                                                                                                                                                      |
| Server suite                                                                            | Not run                                        | The branch changes no server file. `signOutRoute` and `endSession` were read                                                                                                                              |

**Overall:** The time limit, the queue of list changes, the retry of several sign-outs and the sign-in races hold. Criterion 4 has two gaps, both behind a storage failure, and each has a small fix. The three LOW findings are one alert gap and two download collisions between sessions.

## Confirmed Issues

### 1. A sign-out takes a session off the list while the phone still stores it — MEDIUM

- **Location:** `apps/app/src/api/client.ts:501`
- **Attribution:** pre-existing, untouched. The base also signs the session in at the next start when the delete fails (A1 fails on `e243281`). This branch promises to close that (criterion 4), and this path is left out.
- **Real-world trigger:** the person taps Sign out, the server ends the session, and another request of the app, such as the channel list, is refused with a 401 before the sign-out's own answer arrives. The phone's delete of the stored session also fails or is cut off. MEDIUM, capped: it touches sign-in, and needs both events together. No occurrence was measured. The server has already ended the session, so the next start shows the person as signed in only until a request is refused.

**Evidence**

```ts
await clearSession(token)
if (over) await signOutsToFinish.remove(token)
```

`clearSession(token)` returns at once when `token` is no longer the current session. The 401 path (`client.ts:139`) has already cleared it with `void clearSession(token)`, whose failed delete reaches nobody.

**Failure mode**: the store still holds `church-1.left`, the list is `[]`, and the next `loadSession()` signs `church-1.left` in. Expected: the list keeps it, and the next start is signed out.

**Recommended fix**

```diff
-    if (over) await signOutsToFinish.remove(token)
+    if (over && (await forgetStoredSession(token))) await signOutsToFinish.remove(token)
```

**Remediation brief**

- **Design intent:** a token stays on the list until two things are true: the server says the session is over, and the phone no longer stores it. `finishSignOuts` already checks both, through `forgetStoredSession`. `signOut` assumes the second.
- **Full surface:** `apps/app/src/api/client.ts:501` only. The symmetric site, `client.ts:522`, is already right. `forgetStoredSession` is already imported there.
- **Must preserve:** `clearSession(token)` stays first, since it signs the phone out in memory. The `catch` stays: a store that fails in `forgetStoredSession` leaves the token on the list, which is the backstop. A session signed in meanwhile stays, because `forgetStoredSession` deletes only `token` and nothing while someone is signed in. Pinned by `unfinished-sign-out.test.tsx` and the sign-out tests in `slow-network.test.tsx`.
- **Do not touch:** the `void clearSession(token)` at `client.ts:139`. Its unhandled rejection is on the base too.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t A1`

### 2. A start that cannot read the list signs in a session the person signed out of — MEDIUM

- **Location:** `apps/app/src/api/session.ts:35`
- **Attribution:** pre-existing, untouched. The base has no list and signs the session in on every such start (A2 fails on `e243281`). The branch promises to close it (criterion 4) and leaves this path open.
- **Real-world trigger:** the app is stopped during a sign-out, or the delete fails, so the session is still stored. At the next start the read of the list throws and the read of the session does not. Expo's native code can throw for one item: a `KeyChainException` on iOS, a `DecryptException` on Android. MEDIUM, capped: it touches sign-in, and needs both failures. No occurrence was measured. Upgrade if crash or device logs show single failed reads.

**Evidence**

```ts
signOutsToFinish.list().catch((): string[] => []),
```

**Failure mode**: with `church-1.left` stored and on the list, a start whose read of `phon.unfinished-sign-outs` fails answers `church-1.left` from `bearerToken()`. When the server never heard of the sign-out, that session still works, so on a shared phone the next person is in the last person's account for that launch.

**Recommended fix**

```diff
-      signOutsToFinish.list().catch((): string[] => []),
+      signOutsToFinish.list().catch(() => null),
@@
-      const over = stored === null || stored === '' || signedOut.includes(stored)
+      const over =
+        stored === null || stored === '' || signedOut === null || signedOut.includes(stored)
```

**Remediation brief**

- **Design intent:** `loadSession`'s own comment says that a store that cannot be read counts as signed out. The session read follows that. The list read does the opposite.
- **Full surface:** `apps/app/src/api/session.ts:35` and `:39`. `loadSession` is the only reader of the list at a start besides `finishSignOuts`, which already gives up on a failed read.
- **Must preserve:** nothing is deleted from the store on this path, so a good session comes back at the next start that reads both. A sign-in that finishes during the reads still wins (`state.get().loaded`).
- **Behaviour dropped on purpose:** today a person who never signed out stays signed in when only the list read fails. With the fix they see the sign-in screen for that launch, and their cached photos are deleted and downloaded again later. That is the price of "never" in criterion 4.
- **The fix's own failure:** a list that can never be read, such as text that is not JSON, would sign the person out at every start. Nothing in the app writes such a list.
- **Do not touch:** the `.catch(() => null)` on the session read.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t A2`

### 3. After a start that cannot read the newer session, a retry names the phone and can stop its alerts — LOW

- **Location:** `apps/app/src/api/client.ts:518`
- **Attribution:** introduced. The base never retries a sign-out.
- **Real-world trigger:** a person's sign-out was never answered, and they signed in again at the same church. At a later start the read of the stored session fails once, while the list and the push token can be read. No occurrence was measured. LOW: the app already shows them signed out in that launch, and the next start that reads the session registers the phone again.

**Evidence**

```ts
const current = bearerToken()
return current !== null && churchOf(current) === churchOf(token) ? null : deviceToken
```

**Failure mode**: the retry for `church-1.left` carries `ExponentPushToken[phone]` while the phone stores `church-1.newer`. Expected: no push token. The server's `endSession` then deletes that device row when both sessions are the same person's, so the phone gets no alerts until it registers again. That last step was read in `church-directory.ts`, not run.

**Recommended fix**, in `client.ts`, with `storedSession` added to the import from `./session`:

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

- **Design intent:** a retry names the phone so the last person's alerts stop, except where that could stop the alerts of someone signed in at the same church. "Signed in" has to include a session that is stored but could not be read at the start.
- **Full surface:** `apps/app/src/api/client.ts:515-520`, its import list, and one new export in `apps/app/src/api/session.ts`.
- **Must preserve:** `bearerToken()` is read after every wait, so a sign-in during the push token read or the store read is still seen. The `current !== token` check keeps the push token in the request when the stored session is the one being finished. Pinned by the push token tests in `unfinished-sign-out.test.tsx`.
- **The fix's own failure:** when the store still cannot be read, `storedSession` throws, `withinLimit(...).catch(() => null)` in `endSession` sends no push token, and the last person's alerts can stay on this phone if they hold another session.
- **Do not touch:** `signOut`'s own use of the push token. It signs out the current person, so it always names the phone.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t A3`

### 4. The next session does not get a photo that the last session was still downloading — LOW

- **Location:** `apps/app/src/api/images.ts:25`
- **Attribution:** introduced. A8 passes on `e243281`, where the shared download answers both sessions. The session check at `images.ts:77` now fails it for both.
- **Real-world trigger:** on a slow connection a person opens a channel with a photo, signs out, signs in again and opens the channel while that first download still runs. LOW: the photo stays out of the message until the messages change or the channel is opened again.

**Evidence**

```ts
const running = downloading.get(image.id)
if (running !== undefined) return running
```

**Failure mode**: the second session's `localImage` gets the first session's promise and fails with "The session ended while images/image-1.jpg was downloading". The channel screen (`app/channels/[channelId].tsx:505-511`) then asks again only when its messages change.

**Recommended fix**, together with finding 5's, since two downloads of one photo can then run at once:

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

**Remediation brief**

- **Design intent:** two screens of one session share one download of an image. A download belongs to the session that started it, and fails once that session is over.
- **Full surface:** `apps/app/src/api/images.ts:16-32`, with the comment on `downloading`, which says "by image ID". The one caller is `app/channels/[channelId].tsx:507`.
- **Must preserve:** one download for one image within a session. A late download of an ended session still fails and is not kept, pinned by `forget-images.test.tsx`. The key holds a session token, so it stays in memory only.
- **Do not touch:** the retry rule in the channel screen.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t A8`

### 5. Two sessions that download the same GIF at once use the same temporary file — LOW

- **Location:** `apps/app/src/api/images.ts:76`
- **Attribution:** pre-existing, untouched. A9 fails on `e243281` too: there the first download moves the shared file away, and here it deletes it.
- **Real-world trigger:** a person picks a GIF on a slow connection, signs out, signs in and picks the same GIF before the first download ends. LOW: the GIF is not posted, the composer shows its usual upload notice, and picking it again works.

**Evidence**

```ts
const downloaded = await download(new File(directory, `${name}.part`))
```

**Failure mode**: the late download of the ended session deletes `gif-1.gif.part`, and the second session's move then fails with "no such file". The repro's fake file system fails a move of a missing file, as the phone's does.

**Recommended fix**

```diff
+let started = 0
@@
-  const downloaded = await download(new File(directory, `${name}.part`))
+  const downloaded = await download(new File(directory, `${name}.${++started}.part`))
```

**Remediation brief**

- **Design intent:** a download lands under a temporary name, so a failed one never passes for the file. That name has to belong to one download.
- **Full surface:** `apps/app/src/api/images.ts:76`, and one module variable. Photos and GIFs both go through `keptFile`.
- **Must preserve:** the final name, which is the cache key. `idempotent: true` on both downloads, since the count starts again at each launch.
- **The fix's own cost:** a failed download can leave its partial file under its own name, where today the next try overwrites it. Those files are in the two folders that `forgetImages` deletes.
- **Do not touch:** the session check after the download.
- **Proof:** `pnpm --dir apps/app exec jest --config ../../docs/reviews/phon-156/repro/jest.config.cjs -t A9`

## Reviewed and Dismissed

- held: A4, a store that never finishes a write or a delete, a push token that never comes and a server that never answers. The phone is signed out at 10 seconds.
- held: A5, a sign-out begun while an older one is being finished. The older one leaves the list, and the new one, answered 503, stays on it.
- held: A6, a sign-in that lands while a finished sign-out reads the store. The new session stays, in memory and at the next start.
- held: A7, three unfinished sign-outs with the first never answered. The other two are still sent and leave the list in the same try.
- cleared: a new session that replaces the old one with no signed-out moment between, which would leave the photos. `app/_layout.tsx` opens the sign-in screens only while nobody is signed in.
- cleared: a session that ends between the check after a download and the move. `images.ts:77-81` starts the move in the same step as the check, and `forgetImages` deletes the whole folder.
- cleared: a late download into a deleted folder. Expo's native code (58.0.13) moves or writes the file into the missing folder, which fails, so nothing is kept.
- cleared: a retry for one church that deletes a device of another church or person. `church-directory.ts`, `endSession`, deletes only the row of that church, that token and that session's person.
- cleared: a retry that signs the current person out on its 401. `endSession` in `client.ts` does not go through `checked`, the only place that clears a session on a 401.
- cleared: a session token whose church is read wrongly. `churchOf` splits at the last dot, as `sessionToken` in `apps/server/src/session.ts` does, and the secret part holds no dot.
- cleared: a second sign-out for a session already being signed out. `signOutOnThisPhone` returns when that token is already leaving, and `finishSignOuts` skips the current session.
- cleared: a failing store for one listed session that keeps the rest from being tried. `forgetStoredSession` deletes only when the stored session is that entry, and a later sign-in overwrites the stored one.
- cleared: a retry in flight as the same person signs in again on the phone. The brief names it as a known limit.
- cleared: a list that could not be written before the app was stopped. The brief names it as a known limit.
- not run: the phone's real Keychain, Keystore and file system. The pass had no device step, and the native code was read instead.

## Verdict

Not ready: 2 MEDIUM and 3 LOW breaks, no CRITICAL and no HIGH. Findings 1 and 2 block the merge. Findings 3, 4 and 5 are follow-ups.

## Remediation

| Finding | State | Commit    | Proof                                                                                                                                             |
| ------- | ----- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Fixed | `d3cd6e1` | "a session refused while its sign-out runs does not come back when the phone never deleted it" failed first and passes                            |
| 2       | Fixed | `aa5bae5` | "an app stopped in the middle of a sign-out starts signed out" now also starts with a list it cannot read. It failed first and passes             |
| 3       | Open  |           | Alerts return at the next good start. The fix for finding 2 adds a second way in: a start that cannot read the list shows no one signed in either |
| 4       | Open  |           | The same as finding 4 of review 1                                                                                                                 |
| 5       | Open  |           | Older than the branch                                                                                                                             |

A list that could never be read would show the sign-in screen at every start. The lasting failures that expo-secure-store 58 recognises on Android (a lost, invalidated or changed key) are answered as "nothing stored", not as a failed read. At `aa5bae5`, on Node 24: lint and type check pass, 969 and 29 server tests pass, and 332 and 199 app tests pass. `repro/` is not committed.
