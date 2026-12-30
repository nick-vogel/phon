# Pre-PR review: phon#212 Load the photos on screen first when a channel opens

**Branch:** `phon-212-photos-in-view-first` vs `origin/main` (merge-base `7d694e1`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)
**Reviewed at:** HEAD `1880e07` (phon#212 Load the photos on screen first, a few at a time, when a channel opens) + 0 files with uncommitted changes, 0 untracked, 6 files total, +449 / -25
**Reviewed against:** `nick-vogel/phon#212` (acceptance criteria), parent epic `nick-vogel/phon#204`, PR #218 body, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass, `--fresh`

## What was verified and how

| Check                                                      | Method                                                                                                                                                                                                 | Result                                                                                                                                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Private terms (commits, tree, PR #218)                     | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and PR #218 title+body via `pnpm check:private --stdin`                                                                          | exit 0 on all three                                                                                                                                                                                                                  |
| Lint                                                       | `pnpm lint` (`biome check .`)                                                                                                                                                                          | exit 0, 558 files checked (1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                                                |
| Typecheck                                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                 | pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                          |
| App unit and router suites                                 | `pnpm --filter @phon/app test`                                                                                                                                                                         | pass: 391/391 `node --test` unit tests (79 suites, including `test/photo-queue.test.ts`), 247/247 Jest router tests (29 suites, including `test/router/channel-photos.test.tsx` and `test/router/channel-opens-at-message.test.tsx`) |
| Server and root script suites                              | Not run locally; diff touches only `apps/app/`                                                                                                                                                         | Not run locally                                                                                                                                                                                                                      |
| Phase 4.5 base-checkout oracle (`channel-photos.test.tsx`) | Copied `apps/app/test/router/channel-photos.test.tsx` into a scratch tree at `7d694e1` (`node scripts/scratch-tree.mjs --at 7d694e1`) and ran Jest on it                                               | 6/6 tests failed red at `$BASE` (all 30 photos requested at once oldest-first)                                                                                                                                                       |
| Phase 4.5 stub oracle (`photo-queue.test.ts`)              | Replaced `src/photo-queue.ts` in a scratch tree with a pre-branch oldest-first unbounded stub and ran `node --test test/photo-queue.test.ts`                                                           | 6/7 tests failed red; test 6 guards the deduplication invariant (`asked`) and passes only when the stub includes deduplication                                                                                                       |
| Mutation check: `keptImage` coverage gap                   | Replaced `keptImage` body in `apps/app/src/api/images.ts` with `return null` in a scratch tree and ran `pnpm --filter @phon/app test`                                                                  | All 391 unit tests and all 247 Jest router tests still passed (Finding 1)                                                                                                                                                            |
| Mutation check: 404 stop path in `channel-photos.test.tsx` | Removed `photos.stop()` at `apps/app/app/channels/[channelId].tsx:284` in a scratch tree and ran `test/router/channel-photos.test.tsx`                                                                 | `no more photos are asked for once the server no longer finds the channel` failed red, confirming the test exercises the 404 stop path                                                                                               |
| Blur-and-return viewability probe                          | Ran a scratch-tree Jest test scrolling to oldest (`m1..m12`), pushing `/settings`, draining in-flight downloads, and calling `router.back()` while logging `onScreen` calls                            | Confirmed `LegendList` stays mounted at the prior scroll position and does not re-emit `onViewableItemsChanged`; keeping `shown` across `stop()`/`start()` is required (dismissed candidate)                                         |
| Library viewability wiring                                 | Read `apps/app/node_modules/@kesha-antonov/react-native-chat/lib/MessagesContainer/viewability.js` and `MessagesContainer/index.js`, plus `@legendapp/list` `setupViewability` / `updateViewableItems` | `useViewabilityPairs` keeps `ROW_ON_SCREEN_CONFIG` alongside both consumer pairs; distinct IDs (`'read-marker'`, `'photos'`) keep viewability state separate                                                                         |
| PR #218 modeled figures                                    | Audited PR #218 "Before and after" math and framing against `~/.claude/rules/measured-claims.md`                                                                                                       | Parameters, model disclaimer, arithmetic, and +2.4 s full-history trade-off all hold                                                                                                                                                 |
| Commit metadata and diff hygiene                           | `git log -1 --format=fuller HEAD` and grep for em-dashes / home paths in `git diff 7d694e1`                                                                                                            | GitHub noreply author/committer, zero em-dashes, zero home paths, clean working tree                                                                                                                                                 |

**Overall:** `apps/app/src/photo-queue.ts` and its wiring in `apps/app/app/channels/[channelId].tsx` are clean, well-isolated, and pass lint, typecheck, and all 638 app unit and router tests. The queue concurrency cap, priority order (notification target, then on-screen newest-first, then remaining newest-first), read-marker independence, and stop paths (leave, eviction, 404, sign-out) are all verified and proved red against `$BASE`. One MEDIUM gap gates the PR: `keptImage` in `apps/app/src/api/images.ts` adds a `try / catch` fallback and carries the "photo already on the phone shows at once" requirement, yet no test in the repository exercises either its cached-file path or its `catch` fallback when the fallback also fails (`test-every-fallback-path`). Fix Finding 1 (and optionally sweep the one-line comment in Finding 2) before merging PR #218.

## Approach decisions

- **Test `keptImage` happy path and `catch`-fallback failure in `apps/app/test/router/forget-images.test.tsx`**, mirroring the existing `expo-file-system` in-memory fake (`mockFiles`) and `localImage` coverage there, so `keptImage` and `localImage` are verified against the same cache paths without booting a new Jest VM (`.claude/rules/testing.md` rule 4, `nearest-in-repo-precedent`).
- **Keep `shown` intact across `photoQueue.stop()` and `start()`**, because `ChannelScreen` stays mounted in the navigation stack on blur (for example when opening `/channel-alerts`) and `LegendList` does not re-emit `onViewableItemsChanged` on return when the visible rows did not change.

## Confirmed Issues

### 1. `keptImage` and its `catch` fallback have no test coverage (`test-every-fallback-path`) — MEDIUM

- **Location:** `apps/app/src/api/images.ts:35-43` (coverage surface: `apps/app/test/router/forget-images.test.tsx`)
- **Attribution:** introduced. `keptImage` and `fileName` were added in `1880e07` (`phon#212 Load the photos on screen first, a few at a time, when a channel opens`); `git show 7d694e1:apps/app/src/api/images.ts` contains neither symbol.
- **Real-world trigger:** On a channel reopen when photos are already cached on disk, `ChannelScreen` relies on `keptImage` to return the cached file URI synchronously so those photos render in one update without waiting for the download queue (`phon#212`: "A photo already on the phone shows at once"). If a filesystem error occurs while reading `file.exists`, `keptImage` catches it and returns `null` so `photoQueue` falls back to `localImage`. Right now neither branch has any test: replacing `keptImage` with `() => null` leaves the entire suite green, and the new `catch` fallback violates the global rule `test-every-fallback-path` ("Every catch, compensation, retry or fallback a change adds gets a test in which that path itself fails").

**Evidence**

```ts
/** The URI of a posted image already on the device, or null when it has to be downloaded. */
export function keptImage(image: MessageImage): string | null {
  try {
    const file = new File(new Directory(Paths.cache, 'images'), fileName(image))
    return file.exists ? file.uri : null
  } catch {
    // The download then meets the same trouble, and fails as any other does.
    return null
  }
}
```

**Failure mode**

`git grep -n keptImage` finds only `apps/app/src/api/images.ts:35` and `apps/app/app/channels/[channelId].tsx:31,207`. `apps/app/test/photo-queue.test.ts` injects a fake `kept` function; `apps/app/test/router/channel-photos.test.tsx:28` mocks `expo-file-system` with `readonly exists = false` and never throws; `apps/app/test/router/forget-images.test.tsx` imports only `localGif` and `localImage`.

Executed proof in a scratch tree: replacing the body of `keptImage` in `apps/app/src/api/images.ts` with `return null` and running `pnpm --filter @phon/app test` passed all 391 `node --test` unit tests and all 29 Jest router suites (247/247 tests). Neither a path/extension mismatch in `keptImage` nor a broken `catch` fallback can fail any existing test.

**Recommended fix**

```diff
--- a/apps/app/test/router/forget-images.test.tsx
+++ b/apps/app/test/router/forget-images.test.tsx
@@ -8,6 +8,7 @@ import { findSignInButton } from './steps'
 
 const mockFiles = new Set<string>()
 let mockDownload: (path: string) => Promise<void> = async () => {}
+let mockExistsError: Error | null = null
 
 jest.mock('expo-file-system', () => {
   class Directory {
@@ -29,6 +30,7 @@ jest.mock('expo-file-system', () => {
       this.uri = `${directory.path}/${name}`
     }
     get exists() {
+      if (mockExistsError !== null) throw mockExistsError
       return mockFiles.has(this.uri)
     }
     static async downloadFileAsync(_url: string, destination: File) {
@@ -48,7 +50,7 @@ jest.mock('expo-file-system', () => {
   return { Directory, File, Paths: { cache: 'cache' } }
 })
 
-const { localGif, localImage } =
+const { keptImage, localGif, localImage } =
   jest.requireActual<typeof import('../../src/api/images')>('../../src/api/images')
 
 const PHOTO = { id: 'image-1', contentType: 'image/jpeg' }
@@ -57,6 +59,7 @@ const GIF = { id: 'gif-1', send: { url: 'https://gifs.example/1.gif' } } as Gif
 afterEach(() => {
   mockFiles.clear()
   mockDownload = async () => {}
+  mockExistsError = null
 })
 
 test('the photos and GIFs of a session leave the phone when it ends, and nothing else does', async () => {
@@ -78,6 +81,27 @@ test('the photos and GIFs of a session leave the phone when it ends, and nothing
   expect([...mockFiles]).toEqual(['cache/other/kept'])
 })
 
+test('a downloaded photo is found at once by keptImage, and gone once the session ends', async () => {
+  await signIn()
+  await startApp({ initialUrl: '/' })
+  expect(keptImage(PHOTO)).toBeNull()
+
+  const uri = await localImage('channel-1', PHOTO)
+  expect(keptImage(PHOTO)).toBe(uri)
+
+  await clearSession()
+  await findSignInButton()
+  expect(keptImage(PHOTO)).toBeNull()
+})
+
+test('when checking the cache throws, keptImage falls back to localImage and its failure still surfaces', async () => {
+  await signIn()
+  const unreadable = new Error('cache unreadable')
+  mockExistsError = unreadable
+
+  expect(keptImage(PHOTO)).toBeNull()
+  await expect(localImage('channel-1', PHOTO)).rejects.toBe(unreadable)
+})
+
 test('photos an earlier version left behind go at a signed-out start', async () => {
   mockFiles.add('cache/images/left.jpg')
 
```

**Remediation brief**

- **Design intent:** `keptImage` synchronously checks `Paths.cache/images/<fileName(image)>` so `photoQueue.update` can display already-cached photos in one batched state update without consuming download slots. If checking `file.exists` throws, `keptImage` returns `null` rather than throwing synchronously out of `useEffect`, delegating the image to `localImage` (`keptFile`), where the same filesystem error rejects the download promise, cleans up `downloading`, and lets `photoQueue` drop the failed ID from `asked` without blocking other photos.
- **Full surface:** `apps/app/test/router/forget-images.test.tsx:9-62,81-106` (import `keptImage`, add resettable `mockExistsError` in the `File.exists` getter, reset it in `afterEach`, add the two tests). `apps/app/src/api/images.ts:35-43` needs no production edit.
- **Must preserve:** All three existing tests in `apps/app/test/router/forget-images.test.tsx` (session end deletes only `images` and `gifs`, signed-out start clears leftover cached photos, and a photo or GIF arriving after sign-out is discarded and rejects); `mockExistsError` must reset to `null` in `afterEach` so a failure in one test cannot leak into the next; `localImage` must still clean up its `downloading` map entry on rejection.
- **Do not touch:** `apps/app/src/api/images.ts:35-43` (`keptImage` itself matches `keptFile`'s folder and `fileName` helper), `apps/app/src/photo-queue.ts` (`stop()` intentionally keeps `shown`; see Reviewed and Dismissed), and `apps/app/app/channels/[channelId].tsx` viewability wiring.
- **Proof:** In a scratch tree (`node scripts/scratch-tree.mjs`), mutating `keptImage` to `return null` currently leaves `pnpm --filter @phon/app test` green; after adding the two tests, that mutation must turn the new `keptImage` test red, and removing the `try / catch` in `keptImage` must turn the new cache-throw fallback test red. On the unmodified production code, `pnpm --filter @phon/app test`, `pnpm typecheck`, `pnpm lint`, and `pnpm check:private` must all pass.

### 2. Comment hygiene — LOW (aggregated)

- `apps/app/app/channels/[channelId].tsx:1043-1044` — `` `listProps` passes the rows on screen to the read marker. `` -> `` `listProps` passes the rows on screen to the read marker and the photo queue. ``

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `photoQueue.stop()` does not clear `shown` — dismissed after executing a scratch-tree Jest probe against the real `ChannelScreen` and `LegendList`: when a user scrolls to older messages (`m1..m12`), pushes another screen (such as `/channel-alerts` or `/settings`), and pops back (`router.back()`), `ChannelScreen` and `LegendList` remain mounted at that scroll position and `LegendList` does not re-emit `onViewableItemsChanged` for unchanged rows, so clearing `shown` on `stop()` would drop on-screen priority on return. Unmounting the screen creates a fresh `photoQueue` with an empty `shown`.
- `listProps.viewabilityConfigCallbackPairs` overwriting the chat library's internal viewability pair (`ROW_ON_SCREEN_CONFIG`) — dismissed after reading `@kesha-antonov/react-native-chat/lib/MessagesContainer/viewability.js:62-88` and `MessagesContainer/index.js:318`: `useViewabilityPairs` prepends `ROW_ON_SCREEN_CONFIG` before spreading `listProps.viewabilityConfigCallbackPairs` and passes the combined array after `{...listProps}`, and `'read-marker'` and `'photos'` have distinct non-empty IDs with stable callback references.
- Notification open (`?messageId=m9`) filling download slots 2 to 4 from newest (`p30, p29, p28`) before the list lays out around `m9` — dismissed as intended design: `openedAt` (`m9`) starts first immediately without blocking on layout, and once any slot finishes, `onPhotoRowsChanged` has populated `shown` around `m9` so the remaining visible photos go next.
- `show()` calling `setLocalImages` when an in-flight download resolves after `photos.stop()` — dismissed: on blur, keeping the URI readies it for return; on unmount, React 19 ignores `setState`; on sign-out, `keptFile` (`apps/app/src/api/images.ts:92-95`) deletes the file and rejects when `bearerToken() !== session`, so `show` is never called.
- `photoQueue.onScreen()` not calling `next()` — dismissed by invariant: whenever `!stopped && waiting.length > 0`, `update()` and `download`'s `finally` already keep `running === DOWNLOADS_AT_ONCE`, so no slot is free when `waiting` is non-empty.
- Stale `channelId` closure in `useState(() => photoQueue(...))` — dismissed because `download` passes `message.channelId` rather than closing over the `channelId` route param.
- `notKept` optimization in `photoQueue.update()` skipping `kept(image)` for already-waiting photos — dismissed because `stop()` clears `waiting = []` so re-focus checks `kept` again, and `localImage` -> `keptFile` still checks `file.exists` before hitting the network if a file arrived elsewhere.
- `test/photo-queue.test.ts` test 6 passing against a naive deduplicating stub — dismissed because test 6 guards the `asked` deduplication invariant of the new `photoQueue` module (and fails if deduplication is removed); the other 6 unit tests and all 6 router tests fail red at `$BASE` / pre-branch behaviour.
- PR #218 "Before and after" numbers vs `measured-claims` — dismissed: the PR states it is a model with no phone measured, names all parameters, checks out arithmetically (30.1 s vs 2.6 s / 2.9 s / 32.5 s), and states the +2.4 s full-history trade-off.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed because `CLAUDE.md` is a one-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `apps/app/app/channels/[channelId].tsx:554`: `viewableItems.map(({ item }) => String(item?._id))` puts `'undefined'` in `shown` if a token lacks `item`, unlike `onViewableItemsChanged` above it which skips `item === undefined`; harmless since no message ID is `'undefined'`.
- `apps/app/src/photo-queue.ts:91`: `waiting.unshift(...)` in the `messages` loop is O(P^2) in photo count; negligible at channel sizes, though pushing and reversing is O(P).
- `apps/app/test/photo-queue.test.ts`: no direct unit check that `PHOTO_VIEWABILITY.id` is non-empty and distinct from `READ_MARKER_VIEWABILITY.id` (covered indirectly by `test/router/channel-photos.test.tsx` running both pairs on the real `LegendList`).

## Test quality

Tests added: 13 (7 unit tests in `apps/app/test/photo-queue.test.ts`, 6 router tests in `apps/app/test/router/channel-photos.test.tsx`; 1 existing test helper updated in `apps/app/test/router/channel-opens-at-message.test.tsx`). Green against `$BASE`: 0 of 6 in `channel-photos.test.tsx` (all 6 failed red against `7d694e1`); in `photo-queue.test.ts` against a pre-branch stub with deduplication, 6 of 7 failed red and test 6 guards the new module's deduplication invariant. Tautology shapes found: 0 (no self-fulfilling expectations, no mocked unit under test, no call-shaped-only assertions, no unread snapshots, no removal tests). Coverage gap found: `keptImage` and its `catch` fallback in `apps/app/src/api/images.ts` have zero test coverage (Finding 1).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm check:private --stdin` (PR #218), `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/app test` (391 unit + 247 Jest router tests) are all green.
- **Commit hygiene:** working tree is clean on `1880e07` (`phon#212 Load the photos on screen first, a few at a time, when a channel opens`), with GitHub noreply author and committer. Only this review doc is untracked.
- **Likely reviewer asks:** confirming that `keptImage` and its `catch` fallback are covered by tests (Finding 1) before merging PR #218.

## Verdict

**Not ready to merge as-is.** One confirmed MEDIUM finding gates PR #218:

- **Must fix before merge:** Finding 1 (add tests in `apps/app/test/router/forget-images.test.tsx` covering `keptImage` returning a cached photo's URI and its `catch` fallback when `localImage` also fails, per `test-every-fallback-path`).
- **Optional cleanup:** Finding 2 (one-line comment hygiene at `apps/app/app/channels/[channelId].tsx:1043-1044`).

## Remediation — 2026-12-30

| Finding    | Commit                                                                                             | Proof                                                                                                                                                                                                                                                                                                  | Comments added | Verify verdict                            |
| ---------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | ----------------------------------------- |
| 1 (MEDIUM) | `6fac3e0` phon#212 pre-PR review 1 finding 1: test the photo already on the phone and its fallback | red→green in scratch trees with `npx jest test/router/forget-images.test.tsx` from `apps/app`: `keptImage` as `return null` fails only the first new test, `keptImage` without its `try / catch` fails only the second, and the real code passes 6 of 6. Without the new tests, both mutations passed. | 0              | proved by execution                       |
| 2 (LOW)    | skipped                                                                                            | none                                                                                                                                                                                                                                                                                                   | none           | deferred: below MEDIUM, outside this pass |
