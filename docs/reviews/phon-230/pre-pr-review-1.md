# Pre-PR review: phon#230 Show a photo I posted from my phone's own file

**Branch:** `phon-230-own-photo-from-file` vs `origin/main` (merge-base `a3aa2a2`, Merge pull request #222 from nick-vogel/phon-220-trending-at-once)
**Reviewed at:** HEAD `8a5cc7f` (phon#230 show a posted photo from the file this phone sent) + 0 files with uncommitted changes, 4 files total, +342 / -19
**Reviewed against:** `nick-vogel/phon#230` (acceptance criteria and invariants), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                      | Method                                                                                                                                                                                                                                                                                 | Result                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms (commits)                    | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                         | exit 0                                                                                                                                                                                                                                                                 |
| Lint                                       | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                          | exit 0, 568 files checked (1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                                                                                  |
| Typecheck                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                 | pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                            |
| App test suite                             | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                         | pass: 384 `node --test` tests (78 suites) and 252 Jest router tests (29 suites)                                                                                                                                                                                        |
| New router suite open handles              | `pnpm --filter @phon/app exec jest test/router/own-photo.test.tsx --detectOpenHandles`                                                                                                                                                                                                 | pass: 9/9 tests, exits cleanly with zero open handles                                                                                                                                                                                                                  |
| Server test suite                          | `pnpm --filter @phon/server test`                                                                                                                                                                                                                                                      | pass: 1013 Vitest tests (47 files) and 30 `node --test` tests (14 suites)                                                                                                                                                                                              |
| Root script test suite                     | `pnpm test:scripts`                                                                                                                                                                                                                                                                    | pass: 210 Vitest tests (13 files)                                                                                                                                                                                                                                      |
| Base checkout oracle (Phase 4.5)           | Temporary `babel-jest` override under `mktemp -d` substituting `git show a3aa2a2:...` for `apps/app/app/channels/[channelId].tsx`, `apps/app/src/api/images.ts` (with a thin `sendImage` stub delegating to `postImage`), and `apps/app/src/api/time-limit.ts` (no `git worktree add`) | 6 failed, 3 passed, 9 total (`own-photo.test.tsx:228` and `:237 [false]` are non-tautological invariant guards for newly added behaviour; `:237 [true]` passes on `$BASE` without asserting `mockDownloads` is empty, recorded in Finding 2)                           |
| Native `expo-file-system` API audit        | Inspected installed `expo-file-system` `58.0.13` types (`File.types.d.ts`), iOS (`FileSystemPath.swift:69-92`, `FileSystemRecords.swift:16-18`), and Android (`FileSystemPath.kt:230-248`, `CopyMoveStrategy.kt`)                                                                      | confirms `File.copy(dest, { overwrite: true })` is supported on both iOS and Android (including Android `ContentProviderFile`), and both platforms throw when the destination parent directory (`cache/images/`) has been deleted by `forgetImages()`                  |
| Whole-surface grep                         | `git grep` across repo for `postImage`, `sendImage`, `localImage`, `localGif`, `forgetImages`, `OWN_UPLOAD_LIMIT_MS`, `copySent`, `subscribeSession`                                                                                                                                   | `onPick` and `onPickGif` in `apps/app/app/channels/[channelId].tsx` are the only upload call sites in `apps/app/`, both now use `sendImage`; `client.ts:163` and `oversight-notice.ts:20` establish the `subscribeSession` precedent for clearing session-scoped state |
| Session-boundary repro (Finding 1)         | `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/jest.config.cjs`                                                                                                                                                                                         | 4 failed, 4 total on `8a5cc7f` (confirms cross-session `Authorization: Bearer session-2` download fallback, cross-session copy into `session-2` cache, and 2 s stall on `session-2` own history photos)                                                                |
| Commit metadata and public-repo rules      | `git log -1 --format=fuller HEAD`, em-dash and home-path grep on added lines                                                                                                                                                                                                           | GitHub noreply author/committer, zero em-dashes, zero home paths, clean working tree                                                                                                                                                                                   |
| Full base-worktree tests / live device run | Not run                                                                                                                                                                                                                                                                                | `git worktree add` is disallowed for non-Claude reviewers (substituted with `git show` + temporary `babel-jest` oracle above); no simulator/device walk was run in this review                                                                                         |

**Overall:** The core flow of `phon#230` works cleanly for a single active session: photos and picked GIFs copy their local uploaded file under the server's image ID without re-downloading, whether the live message arrives before or after the HTTP answer, concurrent uploads match their own files, and failures or 2-second stalls fall back to downloading without failing the post. One MEDIUM session-isolation defect blocks the PR: `apps/app/src/api/images.ts` neither scopes/clears `uploads` on session change nor re-checks the session before falling back from `copySent` to `File.downloadFileAsync`, so a session ending during an in-flight upload can fire a download for the old session's image URL with the next session's bearer token, copy the ended session's file into the next session's cache, or stall the next session's own photos for 2 seconds. Fix Finding 1 (and strengthen `own-photo.test.tsx` per Findings 1 and 2) before opening the PR.

## Approach decisions

- Session-scoped module state in `apps/app/src/api/images.ts` (`uploads` and in-flight `copySent` waits) subscribes to `subscribeSession` from `apps/app/src/api/session.ts` and checks `bearerToken() !== session` before copying and before falling back to `File.downloadFileAsync`, mirroring `apps/app/src/api/client.ts:163-165` (`me` cache) and `apps/app/src/oversight-notice.ts:20-24`.

## Confirmed Issues

### 1. Ending a session leaves in-flight uploads active and lets `localImage` fall through to `File.downloadFileAsync` under the next session's bearer token — MEDIUM

- **Location:** `apps/app/src/api/images.ts:39-48, 62-91, 98-119, 129-145`
- **Attribution:** Introduced in `8a5cc7f` (`phon#230 show a posted photo from the file this phone sent`). Verified with `git show a3aa2a2:apps/app/src/api/images.ts`: base `a3aa2a2` had no `uploads` set, no `sendImage`, and no `copySent` wait before `File.downloadFileAsync`; `fetchOnce` called `File.downloadFileAsync` immediately on entry.
- **Real-world trigger:** On a phone where a member signs out (or their session is revoked with 401 -> `clearSession()`, triggering `forgetImages()` in `apps/app/app/_layout.tsx:103-106`) and signs back in or another member signs in on a shared phone while a photo/GIF upload is still in flight. Two real paths fail: (1) a `localImage(..., true)` call started in session 1 is waiting in `copySent` when session 1 ends and session 2 signs in; when the upload fails, times out after 2 s, or answers after `forgetImages()` deleted `cache/images/` (causing native `File.copy` to throw), `copySent` returns `false` and `fetchOnce` immediately calls `File.downloadFileAsync` for session 1's image URL carrying `Authorization: Bearer <session-2>` (or unauthenticated when signed out); (2) `uploads` is never cleared on session change and `Upload` carries no `session`, so session 1's in-flight upload stays in `uploads` into session 2, letting a re-authenticated member copy and keep session 1's file in session 2's cache (violating `phon#230`'s invariant "A session that ended keeps nothing") and stalling another member's own uncached history photos in the same channel for 2 s. Rated MEDIUM rather than HIGH because the server still enforces church/channel access on `GET /channels/:channelId/images/:imageId` and `keptFile` deletes the `.part` file after download; cannot be LOW because it crosses the auth/session boundary on a real user path.

**Evidence** — `apps/app/src/api/images.ts:39-47, 62-69, 98-118`

```ts
async function fetchOnce(channelId: string, image: MessageImage, own: boolean): Promise<string> {
  const name = `${encodeURIComponent(image.id)}.${EXTENSIONS[image.contentType] ?? 'img'}`
  return keptFile('images', name, async (partial) => {
    if (own && (await copySent(channelId, image.id, partial))) return partial
    return watchForUpdateRequired(
      File.downloadFileAsync(imageUrl(channelId, image.id), partial, {
        headers: serverHeaders(),
        idempotent: true,
      }),
    )
  })
}
```
```ts
interface Upload {
  channelId: string
  uri: string
  posted: Promise<MessageImage | null>
}
const uploads = new Set<Upload>()
```

**Failure mode** — Proved by executing `docs/reviews/phon-230/repro/session-boundary.test.tsx` (4/4 failing on `8a5cc7f`):

1. Session 1 starts `sendImage` and `localImage('channel-1', img, true)` waits in `copySent`; `clearSession()` + `forgetImages()` + `saveSession('session-2')` run; upload answers -> `File.copy` throws because `cache/images/` was deleted -> `copySent` returns `false` -> `fetchOnce` calls `File.downloadFileAsync('https://phon.example/channels/channel-1/images/img-1a', ...)` with `headers: { Authorization: 'Bearer session-2', 'Phon-App-Version': '1.4.2' }`.
2. Same sequence with upload failing (`uploads[0].lose()`) -> `fetchOnce` calls `File.downloadFileAsync('https://phon.example/channels/channel-1/images/img-1b', ...)` with `Authorization: Bearer session-2`.
3. Session 1 starts `sendImage`; `clearSession()` + `forgetImages()` + `saveSession('session-2')` run; session 2 calls `localImage('channel-1', img, true)` and upload answers -> `copySent` matches session 1's upload and writes `'photo A'` into session 2's cache instead of downloading from the server.
4. Session 1 starts a hanging `sendImage`; `clearSession()` + `forgetImages()` + `saveSession('session-2')` run; session 2 calls `localImage('channel-1', imgU2Old, true)` -> `mockDownloads` is `[]` (stalls 2 s waiting on session 1's upload instead of downloading immediately).

**Recommended fix**

```diff
--- a/apps/app/src/api/images.ts
+++ b/apps/app/src/api/images.ts
@@ -3,7 +3,7 @@ import { Directory, File, Paths } from 'expo-file-system'
 import { watchForUpdateRequired } from '../update-required'
 import { serverHeaders } from './app-version'
 import { imageUrl, postImage } from './client'
-import { bearerToken } from './session'
+import { bearerToken, subscribeSession } from './session'
 import { OWN_UPLOAD_LIMIT_MS, withinLimit } from './time-limit'
 
 /** The file extension for each image type the server serves. */
@@ -36,8 +36,11 @@ export function localImage(channelId: string, image: MessageImage, own = false):
 
 async function fetchOnce(channelId: string, image: MessageImage, own: boolean): Promise<string> {
   const name = `${encodeURIComponent(image.id)}.${EXTENSIONS[image.contentType] ?? 'img'}`
-  return keptFile('images', name, async (partial) => {
-    if (own && (await copySent(channelId, image.id, partial))) return partial
+  return keptFile('images', name, async (partial, session) => {
+    if (own && (await copySent(channelId, image.id, partial, session))) return partial
+    if (bearerToken() !== session) {
+      throw new Error(`The session ended while images/${name} was loading`)
+    }
     // The download hands the app no status on a failure, only a message that carries it.
     return watchForUpdateRequired(
       File.downloadFileAsync(imageUrl(channelId, image.id), partial, {
@@ -62,12 +65,20 @@ export function localGif(gif: Gif): Promise<string> {
 interface Upload {
   channelId: string
   uri: string
+  session: string | null
   posted: Promise<MessageImage | null>
 }
 
 /** The uploads whose image is not in the cache yet. */
 const uploads = new Set<Upload>()
 
+subscribeSession(() => {
+  const current = bearerToken()
+  for (const upload of uploads) {
+    if (upload.session !== current) uploads.delete(upload)
+  }
+})
+
 /**
  * Posts an image as `postImage` does, and keeps a copy of its file as the posted image, so the
  * sender's phone does not download it. The copy is not waited for, and a failed one is no failure
@@ -79,7 +90,7 @@ export async function sendImage(...post: Parameters<typeof postImage>): Promise<
   const session = bearerToken()
   const posting = postImage(...post)
   const posted = posting.then(({ message }) => message.image).catch(() => null)
-  const upload = { channelId, uri, posted }
+  const upload = { channelId, uri, session, posted }
   uploads.add(upload)
   void posted
     .then(async (image) => {
@@ -95,21 +106,33 @@ export async function sendImage(...post: Parameters<typeof postImage>): Promise<
  * message usually comes before the upload's answer, and only the answer says which file the image
  * is, so this waits for the uploads running to the channel, `OWN_UPLOAD_LIMIT_MS` at most.
  */
-async function copySent(channelId: string, imageId: string, partial: File): Promise<boolean> {
-  const running = [...uploads].filter((upload) => upload.channelId === channelId)
+async function copySent(
+  channelId: string,
+  imageId: string,
+  partial: File,
+  session: string | null,
+): Promise<boolean> {
+  const running = [...uploads].filter(
+    (upload) => upload.channelId === channelId && upload.session === session,
+  )
   if (running.length === 0) return false
+  let unsubscribe = () => {}
   try {
     const uri = await withinLimit(
       OWN_UPLOAD_LIMIT_MS,
       () =>
         new Promise<string | null>((resolve) => {
+          unsubscribe = subscribeSession(() => {
+            if (bearerToken() !== session) resolve(null)
+          })
           const answers = running.map(async ({ uri, posted }) => {
             if ((await posted)?.id === imageId) resolve(uri)
           })
           void Promise.all(answers).then(() => resolve(null))
         }),
     )
-    if (uri === null) return false
+    if (uri === null || bearerToken() !== session) return false
     await new File(uri).copy(partial, { overwrite: true })
     return true
   } catch {
     return false
+  } finally {
+    unsubscribe()
   }
 }
 
@@ -129,13 +152,13 @@ const FOLDERS = ['images', 'gifs'] as const
 async function keptFile(
   folder: (typeof FOLDERS)[number],
   name: string,
-  download: (partial: File) => Promise<File>,
+  download: (partial: File, session: string | null) => Promise<File>,
 ): Promise<string> {
   const directory = new Directory(Paths.cache, folder)
   const file = new File(directory, name)
   if (file.exists) return file.uri
   directory.create({ intermediates: true, idempotent: true })
   const session = bearerToken()
-  const downloaded = await download(new File(directory, `${name}.part`))
+  const downloaded = await download(new File(directory, `${name}.part`), session)
   if (bearerToken() !== session) {
     downloaded.delete()
     throw new Error(`The session ended while ${folder}/${name} was downloading`)
```

**Remediation brief**

- **Design intent:** Every `Upload` and every `localImage` call belongs to the session token active when it started (`bearerToken()`). On any session change (`subscribeSession`, mirroring `apps/app/src/api/client.ts:163` and `apps/app/src/oversight-notice.ts:20`), uploads from ended sessions leave `uploads`, any waiting `copySent` resolves immediately to `null` (releasing its timer and `downloading` map entry without copying), and `fetchOnce` throws before starting `File.downloadFileAsync` if the session no longer matches `session`.
- **Full surface:**
  - `apps/app/src/api/images.ts:6` (import `subscribeSession`)
  - `apps/app/src/api/images.ts:37-49` (`fetchOnce`: accept `session` from `keptFile`, pass it to `copySent`, throw before `File.downloadFileAsync` when `bearerToken() !== session`)
  - `apps/app/src/api/images.ts:62-91` (`Upload` interface, `uploads` set, `subscribeSession` cleanup listener preserving same-token `saveSession` re-emissions, `sendImage` recording `session`)
  - `apps/app/src/api/images.ts:98-119` (`copySent`: filter by `upload.session === session`, abort wait via `subscribeSession` with `finally` unsubscribe, re-check `bearerToken() !== session` before `File.copy`)
  - `apps/app/src/api/images.ts:129-145` (`keptFile`: pass `session` into `download(partial, session)`)
  - `apps/app/test/router/own-photo.test.tsx:237-254` (add `expect(mockDownloads).toEqual([])` and cover the four session-boundary cases: `forgetImages()` before answer, upload failure after session end, next-session load not copying old session's upload, and next-session own photo not stalling on old session's hanging upload)
- **Must preserve:**
  - `apps/app/test/router/native-image-clients.test.tsx:37-55` calls `localImage` while signed out (`bearerToken() === null`); comparing `bearerToken() !== session` (where both are `null`) must keep allowing that download and 426 detection (`watchForUpdateRequired`).
  - `apps/app/test/router/auth-routing.test.tsx:93-100` re-emits `saveSession` with the same token; the `subscribeSession` listener must delete only uploads with `upload.session !== current`, not clear active uploads on a same-token event.
  - `apps/app/test/router/forget-images.test.tsx:89-109` relies on `keptFile` deleting the `.part` file and rejecting when a session ends mid-download; keep lines 139-142 intact. If `copy` or `download` itself is already in flight when the session ends and `forgetImages()` deletes `cache/images/`, `downloaded.delete()` throwing still rejects `keptFile` and leaves nothing on disk, while `localImage`'s `.finally()` still deletes `image.id` from `downloading`.
  - `apps/app/test/router/reset.ts:8-9` keeps `session.ts` free of importing `images.ts`; subscribing from `images.ts -> session.ts` preserves lazy imports.
  - All 9 existing tests in `apps/app/test/router/own-photo.test.tsx`, plus `forget-images.test.tsx` and `native-image-clients.test.tsx`.
- **Do not touch:** `apps/app/app/channels/[channelId].tsx:548` (`meId.current`), `apps/app/src/api/images.ts:114` (`{ overwrite: true }`), `apps/app/src/api/images.ts:143` (`downloaded.move(file)`), and `apps/app/src/api/time-limit.ts:36` (`OWN_UPLOAD_LIMIT_MS`); see Reviewed and Dismissed.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/jest.config.cjs` fails 4/4 on `8a5cc7f` and must pass 4/4 after the fix, alongside `pnpm --filter @phon/app test`.

### 2. Missing fallback-failure test (`test-every-fallback-path`) and weak green-at-base session-end assertion in `own-photo.test.tsx` — LOW

- **Location:** `apps/app/test/router/own-photo.test.tsx:215-226, 237-254`
- **Attribution:** Introduced in `8a5cc7f` (`apps/app/test/router/own-photo.test.tsx` is a new file).
- **Real-world trigger:** No production defect on `8a5cc7f` for the fallback-failure path itself (reading `images.ts:30-32, 40-47, 84-89` and `[channelId].tsx:548-551` confirms `localImage` rejects cleanly, `downloading` and `uploads` and `requestedImages` clean up, and `sendImage` still succeeds when both copy and fallback download fail). Rated LOW because it is a test-coverage gap against two binding review rules: (1) `test-every-fallback-path` requires a test where the fallback (`File.downloadFileAsync` after `copySent` fails) itself fails; (2) `tests-can-go-red` flags `own-photo.test.tsx:237-254` (`waiting = true`), which passes unchanged on `$BASE` (`a3aa2a2`) because it omits `expect(mockDownloads).toEqual([])`.

**Evidence** — `apps/app/test/router/own-photo.test.tsx:215-226, 237-254`

```ts
test('is downloaded when the sent file cannot be copied, and the post still succeeds', async () => {
  const { ended } = await send(A)
  const loading = load('image-1')
  await wait(0)
  expect(mockDownloads).toEqual([])
  mockFiles.delete(A)

  await answer(0, 'image-1')

  expect(await ended).toBe('posted')
  expect(await shown(loading)).toBe('downloaded image-1')
  expect(mockDownloads).toHaveLength(1)
})
```
```ts
test.each([
  ['with its message waiting', true],
  ['before its message came', false],
])('is not kept when the session ended before the answer, %s', async (_when, waiting) => {
  await send(A)
  const loading = waiting ? load('image-1').catch(() => 'not kept') : 'not kept'
  await clearSession()
  await saveSession('next-session')

  await answer(0, 'image-1')
  await wait(0)

  expect(await loading).toBe('not kept')
  expect([...mockFiles.keys()]).toEqual([A, B])
})
```

**Failure mode** — Base-checkout oracle on `a3aa2a2`: `is not kept when the session ended before the answer, with its message waiting` passes green against `$BASE` because `$BASE` started `File.downloadFileAsync` immediately, `clearSession()` flipped the token synchronously before the mock download's microtask settled, `keptFile`'s pre-existing post-download check deleted the `.part` file, and the test never asserted `expect(mockDownloads).toEqual([])`. Separately, `File.downloadFileAsync` in `own-photo.test.tsx:47-51` never fails in any test, leaving the double-failure path (copy fails AND fallback download fails) untested for both `localImage` and `sendImage`.

**Recommended fix**

1. In `apps/app/test/router/own-photo.test.tsx:237-254` (coordinated with Finding 1's fix), add `expect(mockDownloads).toEqual([])` so the `waiting = true` case proves no download ran under the next session and fails red against `$BASE`.
2. Add a test in `apps/app/test/router/own-photo.test.tsx` (in `describe('the file of a posted image', ...)`) where the sent file cannot be copied (`mockFiles.delete(A)`) AND `File.downloadFileAsync` rejects (for both message-waiting `localImage` and answer-before-message `sendImage`), asserting that:
   - `sendImage` still resolves (`ended === 'posted'`),
   - `localImage` rejects with the download's error (so `ChannelScreen`'s `.catch` can retry),
   - a subsequent `localImage` retries the download cleanly once downloads succeed again (proving `downloading` and `uploads` cleaned up).

**Remediation brief**

- **Design intent:** Every fallback path added by `images.ts` (`copySent` falling back to `File.downloadFileAsync`, and `sendImage`'s background `localImage` `.catch`) is pinned when the fallback itself fails, and the session-end test asserts that no download was attempted so it genuinely tests `phon#230`'s new path rather than `$BASE`'s post-download cleanup.
- **Full surface:** `apps/app/test/router/own-photo.test.tsx:18-63` (allow failing the next mock download cleanly, reset in `afterEach`), `apps/app/test/router/own-photo.test.tsx:215-226` (add the fallback-failure test beside the fallback-success test), and `apps/app/test/router/own-photo.test.tsx:237-254` (assert `expect(mockDownloads).toEqual([])`).
- **Must preserve:** All existing 9 tests in `apps/app/test/router/own-photo.test.tsx` stay green and exit with zero open handles; keep the fake-download failure toggle reset in `afterEach` so test order never leaks.
- **Do not touch:** `apps/app/test/router/own-photo.test.tsx:228-235` and `:237-254` (`waiting = false`) — both are valid negative-invariant guards for newly introduced behaviour (see Reviewed and Dismissed).
- **Proof:** `pnpm --filter @phon/app exec jest test/router/own-photo.test.tsx` passes all tests after the change, and the strengthened `waiting = true` session-end test fails against `$BASE` (`a3aa2a2`) because `$BASE` populates `mockDownloads`.

### 3. Comment hygiene — LOW (aggregated)

- `apps/app/app/channels/[channelId].tsx:104` (pre-existing from before `a3aa2a2`, exposed when `8a5cc7f` updated the parallel comments at `:203` and `:541-542`) — `and a posted image shows once it is downloaded.` → `and a posted image shows once it is on the device.`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/app/app/channels/[channelId].tsx:548` (`message.authorId === meId.current` while `meId.current` is still `null` on a fresh mount): dismissed because `getMe()` starts on focus and settles well before a member picks, shrinks, and uploads a photo; gating the image effect on `me !== null` would delay loading other members' history images on channel open, and the worst case on an immediate navigate-away-and-back mid-upload is one extra download rather than a failure or wrong image.
- `apps/app/src/api/images.ts:114` (`new File(uri).copy(partial, { overwrite: true })` with Android `content://` URIs from `keepsAsPicked` GIF/WebP or a leftover `.part` file): dismissed after inspecting `expo-file-system` `58.0.13` native iOS (`FileSystemPath.swift:69-79`) and Android (`FileSystemPath.kt:230-238`, `CopyMoveStrategy.kt`), which both support `RelocationOptions.overwrite` and Android `ContentProviderFile` sources.
- `apps/app/src/api/images.ts:143` (`await downloaded.move(file)` without `{ overwrite: true }`): dismissed because `keptFile` returns early on `if (file.exists)` and `localImage` deduplicates concurrent loads per `image.id` via `downloading`.
- `apps/app/src/api/images.ts:114` vs server metadata stripping (`apps/server/src/images.ts:48-59`): dismissed because `acceptImage` preserves the original MIME type without transcoding, `shrunk()` in `apps/app/src/image-picker.ts:62-75` already applies EXIF orientation to JPEG/WebP uploads, and showing the phone's uploaded file is the explicit design of `phon#230`.
- `apps/app/src/api/images.ts:77-91` (`sendImage` adding `upload` synchronously before `postImage` reads bytes, and awaiting `posting` rather than the background `localImage`): dismissed because synchronous registration guarantees `upload` is present before any live server message can arrive, `postImage` is `async` so errors reject `posting` cleanly and `.finally()` removes `upload`, and awaiting only `posting` upholds "A copy that fails never makes a post look failed".
- `apps/app/src/api/images.ts:103-112` (`withinLimit(OWN_UPLOAD_LIMIT_MS, ...)` timer cleanup and concurrent-upload matching): dismissed because `withinLimit` clears its timer in `finally`, `posted` catches rejections to `null` so `Promise.all(answers)` never produces an unhandled rejection, and the 2-second timer begins when the message arrives (after the upload bytes reached the server), not when upload starts.
- `apps/app/app/channels/[channelId].tsx:836-869` (`onPick` and `onPickGif` whole-surface coverage): dismissed after `git grep postImage` confirmed these are the only two upload call sites in `apps/app/`, both now use `sendImage`, and `copySent` copies rather than moves `localGif` files so re-sending the same GIF keeps the cached GIF file intact.
- `apps/app/test/router/own-photo.test.tsx:228-235` (`waits for no upload...`) and `:237-254` (`waiting = false`, `before its message came`) passing on `$BASE`: dismissed as non-tautological negative-invariant guards — neither waiting nor background caching existed on `$BASE`, whereas on HEAD both catch real regressions if `own`/`channelId` filtering in `copySent` or `bearerToken() === session` in `sendImage` is removed.
- `apps/app/test/router/own-photo.test.tsx:82` (`jest.useFakeTimers()` without `jest.useRealTimers()`): dismissed because Jest isolates each test file's environment, all 9 tests use fake timers, and `--detectOpenHandles` confirms clean exit with zero leaked handles.
- `CLAUDE.md` alongside `AGENTS.md` at repo root: dismissed because `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- If a member sends a photo, immediately presses Back (unmounting `ChannelScreen`), and re-opens the same channel while the upload is still in flight, a `getHistory` or socket frame arriving before `getMe` resolves sees `meId.current === null` and downloads the photo instead of waiting for `copySent`. Benign (one extra download, no error).

## Test quality

Tests added: 9 (`apps/app/test/router/own-photo.test.tsx`, 1 screen-level GIF test and 8 `images.ts` unit tests) · green against `$BASE` (assert nothing new): 1 actionable (`own-photo.test.tsx:237-254` `waiting = true`, which passes on `$BASE` because it omits `expect(mockDownloads).toEqual([])`; 2 others, `:228-235` and `:237-254` `waiting = false`, pass on `$BASE` only because waiting and background caching did not exist there, and are valid guards on HEAD) · removal tests: 0 · tautology shapes found: 0 · missing fallback-failure test: 1 (`test-every-fallback-path`, Finding 2) · missing session-boundary regression tests: 4 cases in `docs/reviews/phon-230/repro/session-boundary.test.tsx` (Finding 1).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/app test`, `pnpm --filter @phon/server test`, and `pnpm test:scripts` are all green on `8a5cc7f`. Re-run `pnpm gate` after remediating Finding 1.
- **Commit hygiene:** working tree on `8a5cc7f` was clean before this review; only `docs/reviews/phon-230/` was added by this review. Author and committer use a GitHub noreply address.
- **Likely reviewer asks:** confirming session-switch / sign-out behaviour during an active upload (Finding 1) and double-failure fallback behaviour (Finding 2).

## Verdict

**Not ready to open a PR.** Gate: fix **Finding 1 (MEDIUM)** before opening the PR (`apps/app/src/api/images.ts` session-boundary isolation and its tests in `own-photo.test.tsx`). Findings **2 (LOW)** and **3 (LOW, Comment hygiene)** are cheap to fold in alongside Finding 1 or can ship as follow-ups.

## Remediation — 2026-12-30

| Finding    | Commit                                                                       | Proof                                                                                                                                                                                                                                                        | Comments added | Verify verdict                                              |
| ---------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | ----------------------------------------------------------- |
| 1 (MEDIUM) | `9acac06` phon#230 pre-PR review 1 finding 1: an upload outlived its session | red→green: `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-230/repro/jest.config.cjs` (4 of 4 failed, then 4 of 4 passed), and `pnpm --filter @phon/app exec jest test/router/own-photo.test.tsx` (4 of 13 failed, then 13 of 13 passed) | 0 (1 reworded) | proved by execution                                         |
| 2 (LOW)    | half in `9acac06`                                                            | The session-end test now asserts that nothing was downloaded, which finding 1's surface asked for                                                                                                                                                            | 0              | open: no test yet where the copy and the download both fail |
| 3 (LOW)    | deferred                                                                     |                                                                                                                                                                                                                                                              |                | open                                                        |

Four new tests in `own-photo.test.tsx`, and one made stricter, cover the session change. One of the new ones, for the same session saved again, passed before the fix: it guards the fix, and fails when the listener drops every upload on any session event. The fake file system there now fails a copy into a folder that does not exist. Not run: a phone, a Simulator.
