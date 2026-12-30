# Pre-PR review: phon#230 Show a photo I posted from my phone's own file (adversarial)

**Branch:** `phon-230-own-photo-from-file` vs `origin/main` (merge-base `a3aa2a2217ffc16c98077d41fcd03e971ee73dc0`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)
**Reviewed at:** HEAD `2d126224952227779d0f2d40785da774fbc3c06e` (phon#230 pre-PR review 2) + 0 files with uncommitted changes, 8 files total, +1016 / −22
**Files:** `apps/app/app/channels/[channelId].tsx` (+7 / −8), `apps/app/src/api/images.ts` (+107 / −7), `apps/app/src/api/time-limit.ts` (+6 / −0), `apps/app/test/router/own-photo.test.tsx` (+319 / −0), `docs/reviews/phon-230/pre-pr-review-1.md` (+317 / −0, audit record), `docs/reviews/phon-230/pre-pr-review-2.md` (+73 / −0, audit record), `docs/reviews/phon-230/repro/jest.config.cjs` (+10 / −0, prior repro), `docs/reviews/phon-230/repro/session-boundary.test.tsx` (+184 / −0, prior repro)
**Reviewed against:** [phon#230](https://github.com/nick-vogel/phon/issues/230), its acceptance criteria and invariants, `AGENTS.md`, and `.claude/rules/`
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how

| Check                                                                                  | Method                                                                                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and refs                                                                      | Checked branch, merge-base, HEAD (`git cat-file -t`), diff stat, and clean starting `git status --porcelain`.                                                                                                                                                       | Clean tree. Both revisions are valid commits.                                                                                                                                                                                                              |
| Typecheck and image suites                                                             | Ran `pnpm --filter @phon/app typecheck` and Jest on `own-photo.test.tsx`, `forget-images.test.tsx`, `native-image-clients.test.tsx`, and `photo-upload.test.tsx`.                                                                                                   | Passed (4 suites, 21 tests).                                                                                                                                                                                                                               |
| Native file-system contract                                                            | Read `expo-file-system` v58 types (`NativeFileSystem.types.d.ts`) and iOS/Android native implementations (`FileSystemPath.swift`, `FileSystemPath.kt`, `CopyMoveStrategy.kt`).                                                                                      | `File.copy(dest, { overwrite: true })` is async and supported on both platforms; same-directory `File.move` uses atomic rename (`moveItem` / `renameTo`).                                                                                                  |
| 1. Own photo before `GET /me` resolves                                                 | Held `GET /me` on `ChannelScreen`, started `sendImage`, delivered live `message` frame ahead of both upload 201 and `GET /me`, then answered both.                                                                                                                  | **Broke.** `ChannelScreen` called `localImage(channelId, image, false)` because `meId.current` was `null`, downloading the posted photo from the server instead of copying the local file.                                                                 |
| 2. Session switch during in-flight `localImage`                                        | Switched session (`clearSession`, `forgetImages`, `saveSession`) while Session 1's `localImage` was still in `downloading` (both before microtask teardown and while async `File.copy` was suspended), then called `localImage` as Session 2 for the same image ID. | **Broke.** `downloading.get(image.id)` returned Session 1's promise, which rejected with `The session ended while images/<name> was loading`, failing Session 2's load without downloading.                                                                |
| 3. Session end during `File.move`                                                      | Suspended `File.move` across `clearSession` and `forgetImages` and checked iOS/Android native move semantics.                                                                                                                                                       | **Cleared.** Native same-directory `move` is an atomic POSIX/JVM rename (`FileSystemPath.swift:90`, `CopyMoveStrategy.kt:110`); it either completes before `forgetImages` deletes `cache/images` or fails with missing source/parent after `forgetImages`. |
| 4. Concurrent uploads, out-of-order answers, same URI twice, hung + fast upload        | Ran 3 concurrent uploads (1 failed, 2 answered out of order), 2 concurrent uploads of the same file URI, and 1 hung upload alongside 1 fast upload.                                                                                                                 | **Held.** Every successful upload copied its own bytes with zero downloads; the fast upload resolved in 50 ms without waiting on the hung one, which fell back to download at 2000 ms.                                                                     |
| 5. Partial corruption on `copy` failure and double failure on answer-first path        | Wrote corrupt bytes into `.part` before throwing from `copy`; also failed both `copy` and `downloadFileAsync` on an answer-first upload, then recovered network.                                                                                                    | **Held.** `sendImage` still resolved, `downloadFileAsync` overwrote the corrupt `.part` (`idempotent: true`), `uploads` cleared with no leak, and later `localImage` succeeded immediately.                                                                |
| 6. 401 refusal, malformed `message.image: null`, and `File.bytes()` throw              | Answered upload with 401, with 201 carrying `image: null`, and threw from `File.bytes()`.                                                                                                                                                                           | **Held.** 401 cleared session and rejected `localImage` with zero downloads; `image: null` and `bytes()` failure cleaned up `uploads` with no 2-second stall for later loads.                                                                              |
| 7. Edge inputs (URL-unsafe `image.id`/`channelId`, unknown `contentType`, empty `uri`) | Sent and loaded `image.id = 'a/b?c#d%20e'` on `channelId = 'ch/1?x=2'` with `contentType = 'image/avif'`, and an upload with `uri = ''`.                                                                                                                            | **Held.** Encoded filename (`a%2Fb%3Fc%23d%2520e.img`) matched across `sendImage` and `localImage` with zero downloads; empty `uri` fell back to download without failing `sendImage`.                                                                     |
| 8. Caller contract (2-arg `localImage` and other person's photo during active upload)  | Called 2-arg `localImage(channelId, image)` while an upload was active to the same channel.                                                                                                                                                                         | **Held.** Default `own = false` skipped `copySent` and downloaded immediately with zero wait.                                                                                                                                                              |
| 9. Timer and subscriber cleanup                                                        | Checked `jest.getTimerCount()` after `copySent` matched early, timed out, and saw a session change.                                                                                                                                                                 | **Held.** Zero pending timers remained after settlement.                                                                                                                                                                                                   |
| 10. Upload answers before live message while `copy` is still in flight                 | Answered upload first so `sendImage` started `localImage`, suspended `File.copy`, then called `localImage` from the message path before resuming `copy`.                                                                                                            | **Held.** Deduplicated onto one copy with zero network downloads.                                                                                                                                                                                          |
| 11. Answer-first cached file reuse                                                     | Completed upload answer and local copy before message arrived, then called `localImage`.                                                                                                                                                                            | **Held.** `file.exists` returned the cached URI immediately with zero downloads and zero wait.                                                                                                                                                             |
| 12. `ChannelScreen` `onPickGif` error contract on copy failure vs 413 refusal          | Picked a GIF in `ChannelScreen` with `File.copy` throwing on a 201 post, then picked a second GIF refused with HTTP 413.                                                                                                                                            | **Held.** Copy failure produced no refusal notice; 413 surfaced the expected size refusal notice.                                                                                                                                                          |

**Overall:** The core local-copy path, 2-second fallback limit, concurrent multi-upload matching, failure isolation, and session cleanup on `uploads` all held under execution. Two LOW breaks were proven: an introduced race in `ChannelScreen` that downloads the sender's own photo when `GET /me` has not yet resolved, and a pre-existing session-crossing deduplication bug in `images.ts` (`downloading` keyed only by `image.id`) that also applies to the new async copy path. Neither blocks merge.

## Confirmed Issues

### 1. `ChannelScreen` downloads the sender's own photo instead of copying the local file when `GET /me` has not resolved yet — LOW

- **Location:** `apps/app/app/channels/[channelId].tsx:543-554`
- **Attribution:** Introduced by this branch (`git show a3aa2a22:apps/app/app/channels/[channelId].tsx` line 549 called `localImage(channelId, image)` with no `own` argument; `git log -S 'message.authorId === meId.current' a3aa2a22..HEAD` shows `8a5cc7f` `phon#230 show a posted photo from the file this phone sent` added `message.authorId === meId.current`).
- **Real-world trigger:** A member pulls to refresh on the channel list or changes a role (both call `forgetMe()`), or opens a channel on a cold push-tap launch (`readMeAgain()` in `apps/app/src/api/client.ts:182-187` does not populate `me` when `kept === null`), then opens a channel while `GET /me` is still pending or transiently failed. Because `composing` (`apps/app/app/channels/[channelId].tsx:679`) does not depend on `me`, the attachment picker is interactive while `meId.current` is `null`. If the member sends a photo and its live `message` frame arrives before `GET /me` answers, `ChannelScreen` downloads the photo from the server instead of copying the local file. Consequence is limited to a missed local-copy optimization (the photo still renders once `me` loads, matching pre-branch behavior), and the window requires posting from an empty message list while `GET /me` is unresolved, so severity is LOW.
  **Evidence** — `apps/app/app/channels/[channelId].tsx:543-554`:
```tsx
useEffect(() => {
  for (const message of messages) {
    const image = message.image
    if (image === null || requestedImages.current.has(image.id)) continue
    requestedImages.current.add(image.id)
    localImage(channelId, image, message.authorId === meId.current)
      .then((uri) => setLocalImages((current) => new Map(current).set(image.id, uri)))
      .catch(() => {
        requestedImages.current.delete(image.id)
      })
  }
}, [messages, channelId])
```
**Failure mode** — `GET /me` is still pending (`me === null`, `meId.current === null`) -> user posts photo via `sendImage` -> live `message` frame arrives before `GET /me` resolves -> `useEffect` evaluates `message.authorId === meId.current` as `false` -> calls `localImage(channelId, image, false)` -> `downloading` records the network download and `File.downloadFileAsync` fetches `https://phon.example/channels/channel-1/images/img-before-me` even though the upload answer arrives immediately after. Executed proof: `docs/reviews/phon-230/repro/own-photo-before-me.test.tsx` fails with `Expected: []`, `Received: ["https://phon.example/channels/channel-1/images/img-before-me"]`.
**Recommended fix**

```diff
   useEffect(() => {
+    if (me === null) return
     for (const message of messages) {
       const image = message.image
       if (image === null || requestedImages.current.has(image.id)) continue
       requestedImages.current.add(image.id)
-      localImage(channelId, image, message.authorId === meId.current)
+      localImage(channelId, image, message.authorId === me.personId)
         .then((uri) => setLocalImages((current) => new Map(current).set(image.id, uri)))
         .catch(() => {
           requestedImages.current.delete(image.id)
         })
     }
-  }, [messages, channelId])
+  }, [messages, channelId, me])
```
**Remediation brief**

- **Design intent:** `ChannelScreen` uses `localImage(channelId, image, own)` so a member's own posted photo copies the local upload file without a server download, while another person's photo never waits. Because `ChannelScreen` cannot tell own messages from others until `me` is loaded (and `chatMessages` at line 574 returns `[]` until `me !== null` anyway), image loading should gate on `me === null` just like the two sibling effects immediately below it (lines 560 and 568).
- **Full surface:** `apps/app/app/channels/[channelId].tsx:543-554` (the only caller of `localImage` in the app outside `apps/app/src/api/images.ts`).
- **Must preserve:**
  - Deferring `localImage` calls until `me !== null` is an intentional behavioral change (previously history images started downloading before `GET /me` resolved; no bubble can render until `me !== null`).
  - Once `me` resolves (including after a transient `GET /me` failure recovered via Reconnect), all messages in `messages` must still load their images via `localImage`, and `requestedImages.current` must continue preventing duplicate calls when `me` or `messages` updates.
  - Someone else's photo must still pass `own = false` and download without waiting on any running upload.
  - Existing suites: `apps/app/test/router/own-photo.test.tsx`, `apps/app/test/router/channel-send-delivery.test.tsx`, `apps/app/test/router/slow-network.test.tsx`.
- **Do not touch:** Do not remove `meId` ref (`apps/app/app/channels/[channelId].tsx:164,291,330,361`), which is still read inside imperative `onFrame` and `historyReads` callbacks; do not change `localImage` default `own = false` (dismissed item 8).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/adversarial-jest.config.cjs own-photo-before-me.test.tsx` (red at HEAD `2d12622`, must pass green after fix).

### 2. `localImage` deduplication map shares an in-flight load across session boundaries, rejecting the next session's load — LOW

- **Location:** `apps/app/src/api/images.ts:18-34` and `apps/app/src/api/images.ts:154-171`
- **Attribution:** Pre-existing, exposed (`git show a3aa2a22:apps/app/src/api/images.ts` lines 17-30 already had `const downloading = new Map<string, Promise<string>>()` keyed only by `image.id` with no session check; this branch adds `copySent` / async `File.copy` and `sendImage` background prefetch into the same `downloading` map, exposing the same race on the new local-copy path as well as the pre-existing untimed `File.downloadFileAsync` path).
- **Real-world trigger:** On a shared device, Person 1 signs out while `localImage` for an image in a channel is still in flight (most plausibly a stalled `File.downloadFileAsync` with no client timeout, or a rapid programmatic session switch while `copySent` / `File.copy` is settling), and Person 2 signs in and opens the same channel before Person 1's load settles. Person 2's `localImage` receives Person 1's promise, which rejects with `The session ended while images/<name> was loading`, leaving that photo blank on Person 2's screen until another message arrives or the channel is reopened. Person 1's bytes never leak to Person 2 (the stale promise rejects and deletes its `.part` file), so consequence is a recoverable missing image and attainability on the branch's new copy path is sub-second; severity is LOW.
  **Evidence** — `apps/app/src/api/images.ts:18-34`:
```ts
const downloading = new Map<string, Promise<string>>()

export function localImage(channelId: string, image: MessageImage, own = false): Promise<string> {
  const running = downloading.get(image.id)
  if (running !== undefined) return running
  const download = fetchOnce(channelId, image, own).finally(() => {
    downloading.delete(image.id)
  })
  downloading.set(image.id, download)
  return download
}
```
**Failure mode** — Session 1 starts `sendImage` and `localImage('channel-1', img, true)` -> upload answers and `File.copy` is in flight -> Session 1 signs out (`clearSession`, `forgetImages`) and Session 2 signs in (`saveSession('session-2')`) -> Session 2 calls `localImage('channel-1', img, false)` before Session 1's `File.copy` settles -> `downloading.get('img-race')` returns Session 1's promise -> promise rejects with `The session ended while images/img-race.jpg was loading` and Session 2 never downloads the image. Executed proof: `docs/reviews/phon-230/repro/downloading-across-session.test.tsx` fails with `The session ended while images/img-race.jpg was loading`.
**Recommended fix**

```diff
-const downloading = new Map<string, Promise<string>>()
+const downloading = new Map<string, { session: string | null; promise: Promise<string> }>()
+let partials = 0
```
```diff
 export function localImage(channelId: string, image: MessageImage, own = false): Promise<string> {
+  const session = bearerToken()
   const running = downloading.get(image.id)
-  if (running !== undefined) return running
-  const download = fetchOnce(channelId, image, own).finally(() => {
-    downloading.delete(image.id)
-  })
-  downloading.set(image.id, download)
-  return download
+  if (running !== undefined && running.session === session) return running.promise
+  const entry = { session, promise: Promise.resolve('') }
+  entry.promise = fetchOnce(channelId, image, own).finally(() => {
+    if (downloading.get(image.id) === entry) downloading.delete(image.id)
+  })
+  downloading.set(image.id, entry)
+  return entry.promise
 }
```
```diff
   directory.create({ intermediates: true, idempotent: true })
   const session = bearerToken()
-  const downloaded = await download(new File(directory, `${name}.part`), session)
+  const downloaded = await download(new File(directory, `${name}.${++partials}.part`), session)
   if (bearerToken() !== session) {
-    downloaded.delete()
+    if (downloaded.exists) downloaded.delete()
     throw new Error(`The session ended while ${folder}/${name} was downloading`)
   }
```
**Remediation brief**

- **Design intent:** `downloading` deduplicates concurrent `localImage` calls for the same image ID within one session so multiple callers share a single copy or download. Across a session boundary, a new session must never inherit an earlier session's in-flight promise, and the earlier session's settling promise must neither delete the new session's `downloading` entry nor collide with or delete the new session's `.part` file. Checking `downloaded.exists` before `downloaded.delete()` also prevents a stale session whose folder `forgetImages()` already removed from leaving errors outside its intended rejection path; if `forgetImages()` races between `exists` and `delete()`, the throw still rejects the stale session's promise with no file left behind.
- **Full surface:** `apps/app/src/api/images.ts:18-34` (`downloading` and `localImage`) and `apps/app/src/api/images.ts:154-171` (`keptFile` temporary `.part` path and stale-session cleanup). Check whether any test in `apps/app/test/router/forget-images.test.tsx` or `apps/app/test/router/own-photo.test.tsx` asserts an exact `.part` filename (verified: none do; `forget-images.test.tsx` asserts final filenames only).
- **Must preserve:**
  - Two concurrent `localImage` calls in the same session (including `sendImage`'s background call and `ChannelScreen`'s message-driven call, or after re-saving the same session token) must still deduplicate onto one copy/download.
  - A stale session's in-flight copy or download must still reject and leave no cached file on disk.
  - Existing suites: `apps/app/test/router/own-photo.test.tsx`, `apps/app/test/router/forget-images.test.tsx`, `apps/app/test/router/native-image-clients.test.tsx`.
- **Do not touch:** Do not alter `uploads` session filtering (`apps/app/src/api/images.ts:72-79`) or `copySent` timeout and session-unsubscribe logic (dismissed items 4, 5, 6, 9, 10).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/adversarial-jest.config.cjs downloading-across-session.test.tsx` (red at HEAD `2d12622`, must pass green after fix).

## Reviewed and Dismissed

- cleared: 3. `apps/app/src/api/images.ts:168`, `File.move` on iOS (`FileSystemPath.swift:90`) and Android (`CopyMoveStrategy.kt:110`) performs an atomic same-directory rename, so a sign-out `forgetImages()` either deletes the renamed file after the move or causes the move to fail after deleting `cache/images`; no stale file survives on a real filesystem.
- held: 4. Three concurrent uploads with a failure and out-of-order answers, two concurrent uploads of the same file URI, and a hung upload alongside a fast upload each matched their own bytes with zero downloads for succeeded uploads and fell back at 2000 ms for the hung one.
- held: 5. A mid-copy failure that left corrupt `.part` bytes fell back cleanly to `File.downloadFileAsync` (`idempotent: true`), and an answer-first upload whose copy and fallback download both failed still resolved `sendImage`, cleared `uploads`, and recovered on retry.
- held: 6. A 401 refusal cleared the session and rejected `localImage` without downloading, a malformed `message.image: null` response fell back immediately without waiting 2000 ms, and a `File.bytes()` throw cleaned up `uploads`.
- held: 7. URL-unsafe characters in `image.id` and `channelId`, an unknown `contentType` (`image/avif` -> `.img`), and an empty `uri` all behaved safely with consistent encoding and fallback.
- held: 8. Calling 2-arg `localImage(channelId, image)` during an active upload to the same channel defaulted `own` to `false` and downloaded immediately without waiting.
- held: 9. `copySent` left zero pending timers after early match, timeout, and session-change paths.
- held: 10. When an upload answered ahead of the live message and `File.copy` was still in flight when the message arrived, `localImage` deduplicated onto the single copy with zero downloads.
- held: 11. When an upload answered and finished copying before the message arrived, `localImage` hit `file.exists` immediately with zero downloads and zero wait.
- held: 12. On `ChannelScreen`, `onPickGif` suppressed copy failures on a posted GIF while still surfacing the HTTP 413 refusal notice when the server rejected an upload.

## Verdict

2 proven breaks (0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW). No merge blockers. Both LOW findings (one introduced, one pre-existing and exposed) can be handled as follow-ups or remediated via `/pr-review-remediate docs/reviews/phon-230/pre-pr-review-3.md`.
