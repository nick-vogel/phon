# Pre-PR review: phon#160 Give sign out a time limit

**Branch:** `phon-160-sign-out-limit` vs `origin/main` (merge-base `a0aee0c`, Merge pull request #165 from nick-vogel/phon-158-keep-unsent-message)
**Reviewed at:** HEAD `a0c98d1` (`phon#160 give sign out and the member's read a time limit`) + 0 files with uncommitted changes, 6 files total, +353 / −24
**Reviewed against:** `nick-vogel/phon#160` (acceptance criteria, invariants, and High risk designation), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                                                         | Method                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                                                                 | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Lint                                                                                                          | `pnpm lint` (`biome check .`) and `pnpm exec biome check docs/reviews/phon-160/repro/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | exit 0, 430 files checked (0 errors; 1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`); preserved repro checked with 0 errors and 0 warnings                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Typecheck                                                                                                     | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| App test suite                                                                                                | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 80 `node --test` suites (360 tests) and 20 Jest router suites (169 tests, including all 20 in `test/router/slow-network.test.tsx` and 13 in `test/router/channel-notices.test.tsx`) pass                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Server and script test suites                                                                                 | not run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | branch touches only `apps/app/`; `@phon/server` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Commit metadata and public-repo rules                                                                         | `git log -1 --format='%H%nAuthor: %an <%ae>%nCommitter: %cn <%ce>%n%n%B' HEAD`, em-dash grep on `git diff a0aee0c`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | GitHub noreply author/committer on `a0c98d1`, invented fixture names only, zero em-dashes in the diff, no secrets or private paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Whole-surface audit (`getMe`, `signOut`, `withinLimit`, `useSigningOut`, `useAnnounced`, server `endSession`) | `git grep` across `apps/app/` and `apps/server/`; read `apps/app/app/settings.tsx`, `apps/app/app/_layout.tsx`, `apps/app/app/index.tsx`, `apps/app/app/channels/[channelId].tsx`, `apps/app/app/new-channel.tsx`, `apps/app/app/roles.tsx`, `apps/app/app/birthdate.tsx`, `apps/app/src/api/client.ts`, `apps/app/src/api/time-limit.ts`, `apps/app/src/api/session.ts`, `apps/app/src/api/app-version.ts`, `apps/app/src/sign-out.ts`, `apps/app/src/push.ts`, `apps/app/src/push-token.ts`, `apps/app/src/oversight-notice.ts`, `apps/app/src/channel-messages.ts`, `apps/app/src/ui/list-row.tsx`, `apps/app/src/ui/button.tsx`, `apps/app/src/use-announced.ts`, `apps/app/test/router/fakes.ts`, `apps/app/test/router/reset.ts`, `apps/server/src/session.ts`, `apps/server/src/church-directory.ts` | every caller of `getMe()` (`index.tsx`, `settings.tsx`, `channels/[channelId].tsx`, `new-channel.tsx`) handles a non-`ServerError` timeout rejection; `postImage` and other uploads/reads keep no time limit; `ListRow` `busy` disables presses and renders the spinner; `sign-out.ts` is the only session-scoped store in `apps/app/src/` that does not subscribe to `subscribeSession`                                                                                                                                                                                                                                                 |
| Base checkout oracle (`$BASE` = `a0aee0c`)                                                                    | Executed `pnpm --filter @phon/app exec jest` on `test/router/slow-network.test.tsx` and `test/router/channel-notices.test.tsx` (`-t "phon#160"`) with a temporary `babel-jest` wrapper under `mktemp -d` substituting `git show a0aee0c:...` for `app/settings.tsx`, `src/api/client.ts`, and `src/api/time-limit.ts` (no `git worktree add`; verified `[OVERRIDE_APPLIED]` for all 3 files)                                                                                                                                                                                                                                                                                                                                                                                                                | **10 failed, 0 passed** (all 10 new `phon#160` tests go red against `$BASE`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Targeted mutation checks (Phase 4.5)                                                                          | Executed the same temporary `babel-jest` wrapper under `mktemp -d` with 2 mutations on `apps/app/src/api/client.ts` against `test/router/slow-network.test.tsx -t "phon#160: sign out"`: (1) drop `const authorization = authorizationHeader()` and read `authorizationHeader()` inside `serverFetch`; (2) drop `.catch(() => null)` on `withinLimit(PUSH_TOKEN_LIMIT_MS, readDeviceToken)`                                                                                                                                                                                                                                                                                                                                                                                                                 | **Mutation 1:** 7/7 passed green even though request 0 sent `Authorization: Bearer newer-session` (Confirmed Issue 1); **Mutation 2:** `signs out when the phone's push token cannot be read` passed green with 0 `POST /me/sign-out` requests sent (only the 2s timeout test caught Mutation 2; Confirmed Issue 1)                                                                                                                                                                                                                                                                                                                      |
| Edge-case execution probes and preserved repro (Phase 5)                                                      | Executed temporary probes under `mktemp -d` and preserved repro `docs/reviews/phon-160/repro/sign-out-session-reset.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Held:** `getMe()` slow response body (`response.json()` hangs) times out and aborts `signal` at 10,000 ms (Probe 2); `signOut()` total budget is 10,000 ms for 1,500 ms token read + hung server (Probe 3); HEAD sends `Authorization: Bearer test-session` on request 0 in the overlapping-session race (Probe 4). **Broke:** `useSigningOut()` stays stale `true` after `clearSession` while mounted, and an in-flight sign-out leaks across `reset.ts` `afterEach(clearSession)` to poison subsequent tests using `'test-session'` (2/3 failed in `docs/reviews/phon-160/repro/sign-out-session-reset.test.tsx`, Confirmed Issue 2) |
| Tautology and removal-test audit (Phase 4.5)                                                                  | Read all 10 new tests in `apps/app/test/router/slow-network.test.tsx:303-514` and `apps/app/test/router/channel-notices.test.tsx:280-300`, plus `$BASE` oracle and Mutations 1 and 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 10 tests added, 0 green against `$BASE`, 0 removal tests, 0 fixed-copy tests, 2 tests with unasserted server-side outcomes (Confirmed Issue 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Overall:** The production implementation satisfies every acceptance criterion and invariant of `nick-vogel/phon#160`: sign-out finishes within 10 s (with at most 2 s for the push token read), `Settings` shows a spinner, announces to the screen reader, and blocks duplicate taps even across double-alerts and screen re-entry, `getMe()` shares one in-flight request, fails after 10 s, and retries on the next call, and uploads and other reads are untouched. One MEDIUM test-coverage gap was proved by mutation: two new sign-out tests never assert the server-side request they exercise (`Authorization` header on the overlapping-session race, and `POST /me/sign-out` dispatch when reading the push token fails), so reverting the hoisted `authorizationHeader()` capture leaves all 7 sign-out tests green while revoking the newer session on the server. One LOW defect was also proved by execution: `apps/app/src/sign-out.ts` does not subscribe to `subscribeSession`, leaving `useSigningOut()` stale on session change and breaking `reset.ts` test isolation when a test fails mid-sign-out. Fix Finding 1 (MEDIUM) before opening the PR; Finding 2 (LOW) is a 4-line companion fix or follow-up.

## Approach decisions

- Session-scoped module state in `apps/app/src/` subscribes to `subscribeSession` from `apps/app/src/api/session.ts` so state clears automatically when the session changes and `apps/app/test/router/reset.ts` resets every session-scoped module via `clearSession()` without eagerly importing native modules (precedent: `apps/app/src/api/client.ts:146-148`, `apps/app/src/oversight-notice.ts:26-30`).
- Server-request assertions in router tests read `serverRequests` from `apps/app/test/router/fakes.ts:116` for headers/routes and `sentBodies()` in `apps/app/test/router/slow-network.test.tsx:338-341` for request bodies.

## Confirmed Issues

### 1. Two new sign-out tests leave the server-side half of their rule unasserted (`Authorization` header on overlapping session; `POST /me/sign-out` on push-token error) — MEDIUM

- **Location:** `apps/app/test/router/slow-network.test.tsx:425-462`
- **Attribution:** **Introduced** by `a0c98d1` (`phon#160 give sign out and the member's read a time limit`), verified via `git show a0aee0c:apps/app/test/router/slow-network.test.tsx` (which ends at line 301 before the `describe('phon#160: sign out', ...)` block).
- **Real-world trigger:** A future refactor of `signOut` (`apps/app/src/api/client.ts:481-504`) that reads `authorizationHeader()` inline inside `serverFetch` (as `$BASE` did) instead of hoisting `const authorization = authorizationHeader()` before `await readDeviceToken` would send `POST /me/sign-out` with the newly signed-in user's bearer token, immediately revoking their new session on the server (`apps/server/src/session.ts:98`, `endSession`), while every test in the repository stays green. Likewise, a regression that breaks push-token read rejection fallback without breaking the 2 s timeout fallback would skip `POST /me/sign-out` on a keychain error while `"signs out when the phone's push token cannot be read"` stays green. Rated MEDIUM per `tautology-audit.md`, `tests-can-go-red`, and `test-every-fallback-path` on a High-risk auth change.

**Evidence** — `apps/app/test/router/slow-network.test.tsx:425-433`, `453-462`:

```tsx
test("signs out when the phone's push token cannot be read", async () => {
  phoneToken.mockRejectedValue(new Error('keychain locked'))
  answerServer('POST', SIGN_OUT_PATH, { status: 204 })
  await openSettings()

  await confirmSignOut()

  expect(await findSignInButton()).toBeOnTheScreen()
})
```

```tsx
await act(async () => tokenComes(null))
expect(await row()).toBeEnabled()
await request.answer(0, { status: 204 })

expect(bearerToken()).toBe('newer-session')
await confirmSignOut()
expect(request.count).toBe(2)
await request.answer(1, { status: 204 })
expect(await findSignInButton()).toBeOnTheScreen()
```

**Failure mode** — Proved by execution against HEAD `a0c98d1`:

1. **Mutation 1** (remove `const authorization = authorizationHeader()` at `apps/app/src/api/client.ts:484` and call `authorizationHeader()` at lines 491-492): all 7/7 tests in `phon#160: sign out` passed green even though request 0 sent `Authorization: Bearer newer-session` to `/me/sign-out`.
2. **Mutation 2** (remove `.catch(() => null)` at `apps/app/src/api/client.ts:487`): `"signs out when the phone's push token cannot be read"` passed green even though `readDeviceToken` threw straight to the outer `catch {}` and sent 0 `POST /me/sign-out` requests to the server.

**Recommended fix** — Assert `sentBodies()` equals `[undefined]` in the rejected-push-token test (proving `POST /me/sign-out` was sent once with no body) and assert via `serverRequests` that the two `POST /me/sign-out` requests in the overlapping-session test carried `Bearer test-session` and `Bearer newer-session` in order:

```diff
--- a/apps/app/test/router/slow-network.test.tsx
+++ b/apps/app/test/router/slow-network.test.tsx
@@ -13,7 +13,7 @@ import { bearerToken, saveSession } from '../../src/api/session'
 import type * as Push from '../../src/push'
 import { markUrgentSetupSeen } from '../../src/urgent-setup'
 import { installChannelSocket } from './channel-socket'
-import { alertAnswers, answerServer, holdServer, planningCenterAnswers } from './fakes'
+import { alertAnswers, answerServer, holdServer, planningCenterAnswers, serverRequests } from './fakes'
 import { startApp } from './start-app'
 import { findSignInButton } from './steps'
 
@@ -430,6 +430,7 @@ describe('phon#160: sign out', () => {
     await confirmSignOut()
 
     expect(await findSignInButton()).toBeOnTheScreen()
+    expect(sentBodies()).toEqual([undefined])
   })
 
   test('leaves a sign-in made while it waited, and that session can sign out', async () => {
@@ -459,6 +460,11 @@ describe('phon#160: sign out', () => {
     expect(request.count).toBe(2)
     await request.answer(1, { status: 204 })
     expect(await findSignInButton()).toBeOnTheScreen()
+    expect(
+      serverRequests
+        .filter(({ route }) => route === `POST ${SIGN_OUT_PATH}`)
+        .map(({ headers }) => headers.get('authorization')),
+    ).toEqual(['Bearer test-session', 'Bearer newer-session'])
   })
 })
```

**Remediation brief**

- **Design intent:** `signOut` (`apps/app/src/api/client.ts:481-504`) binds both the `POST /me/sign-out` `Authorization` header and the trailing `clearSession(token)` to the session active when `signOut` was called, and treats a push-token read rejection as `deviceToken === null` so the server still receives `POST /me/sign-out` without a `deviceToken` body. The router tests must assert both halves (local session state and the outgoing server request).
- **Full surface:** `apps/app/test/router/slow-network.test.tsx:16`, `apps/app/test/router/slow-network.test.tsx:432`, and `apps/app/test/router/slow-network.test.tsx:462`. No other test file tests `signOut` with a rejected push token or an overlapping session (`git grep -n 'signOut\|SIGN_OUT_PATH' apps/app/test/`).
- **Must preserve:** All 20 tests in `apps/app/test/router/slow-network.test.tsx` continue to pass on HEAD; `serverRequests` and `globalThis.fetch` are cleared by `resetFakes()` in `apps/app/test/router/fakes.ts:224-232`, so adding assertions on them must not leak across tests.
- **Do not touch:** `apps/app/src/api/client.ts:481-504` (HEAD already hoists `const authorization = authorizationHeader()` and catches `readDeviceToken` rejections; Probe 4 confirmed `["Bearer test-session"]`).
- **Proof:** After adding the assertions, temporarily applying Mutation 1 (inlining `authorizationHeader()` at `apps/app/src/api/client.ts:491-492`) must fail `"leaves a sign-in made while it waited, and that session can sign out"` with `Received: ["Bearer newer-session", "Bearer newer-session"]`, and temporarily applying Mutation 2 (removing `.catch(() => null)` at `apps/app/src/api/client.ts:487`) must fail `"signs out when the phone's push token cannot be read"` with `Received: []`; with HEAD restored, `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx` must pass 20/20.

### 2. `apps/app/src/sign-out.ts` does not subscribe to session changes (`subscribeSession`), leaving `useSigningOut` stale across session changes and breaking `reset.ts` test isolation — LOW

- **Location:** `apps/app/src/sign-out.ts:11-43` (and `apps/app/test/router/reset.ts:8-10`)
- **Attribution:** **Introduced** by `a0c98d1` (`phon#160 give sign out and the member's read a time limit`), which created `apps/app/src/sign-out.ts` (`git show a0aee0c:apps/app/src/sign-out.ts` fails: file did not exist on `$BASE`).
- **Real-world trigger:** No known production user path today, because `Settings` only mounts inside `<Stack.Protected guard={ready}>` (`apps/app/app/_layout.tsx:117-120`), which unmounts `Settings` when `clearSession` sets `token: null`, and server-issued session tokens (`apps/server/src/session.ts:16-19`) are random 32-byte values that do not repeat across sign-ins. However, it violates the React `useSyncExternalStore` contract (`getSnapshot` reads `bearerToken()` without subscribing to `session.ts`), departs from the repo's session-store precedent (`apps/app/src/api/client.ts:146-148`, `apps/app/src/oversight-notice.ts:26-30`; `nearest-in-repo-precedent`), and breaks `apps/app/test/router/reset.ts` isolation: if any router test fails or exits while a `POST /me/sign-out` request is held for `'test-session'`, `signingOut` stays `'test-session'` across `afterEach(clearSession)` and permanently disables the Sign out row for every subsequent test in the same file using `'test-session'`. Capped at LOW (no production user path; upgrade to MEDIUM if any future screen outside `Stack.Protected` calls `useSigningOut()` while mounted across a session change).

**Evidence** — `apps/app/src/sign-out.ts:11-42`:

```ts
let signingOut: string | null = null
const listeners = new Set<() => void>()

function set(next: string | null): void {
  signingOut = next
  for (const listener of listeners) listener()
}
...
export function useSigningOut(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => signingOut !== null && signingOut === bearerToken(),
  )
}
```

**Failure mode** — Proved by execution (`docs/reviews/phon-160/repro/sign-out-session-reset.test.tsx`, 2/3 failed on HEAD `a0c98d1`):

1. A mounted component calling `useSigningOut()` receives `true` after `signOutOnThisPhone()` starts, and still renders `"true"` after `await clearSession('token-1')` ends the active session because `useSigningOut()` never subscribed to `session.ts`.
2. When a test leaves `POST /me/sign-out` held for `'test-session'` and finishes, `reset.ts`'s `afterEach` runs `clearSession()`, yet the next test in the same file calling `saveSession('test-session')` opens Settings to a Sign out row already rendered with `accessibilityState: { busy: true, disabled: true }` and `confirmSignOut()` sends `0` requests.

**Recommended fix** — Subscribe `apps/app/src/sign-out.ts` to `subscribeSession` so `signingOut` clears and notifies listeners whenever the active session changes away from it (mirroring `apps/app/src/oversight-notice.ts:26-30` and `apps/app/src/api/client.ts:146-148`):

```diff
--- a/apps/app/src/sign-out.ts
+++ b/apps/app/src/sign-out.ts
@@ -1,6 +1,6 @@
 import { useSyncExternalStore } from 'react'
 import { signOut } from './api/client'
-import { bearerToken } from './api/session'
+import { bearerToken, subscribeSession } from './api/session'
 import { registeredPushToken } from './push'
 
 /**
@@ -17,6 +17,10 @@ function set(next: string | null): void {
   for (const listener of listeners) listener()
 }
 
+subscribeSession(() => {
+  if (signingOut !== null && signingOut !== bearerToken()) set(null)
+})
+
 /** Signs out on this phone, within `SIGN_OUT_LIMIT_MS`. Does nothing while that already runs. */
 export async function signOutOnThisPhone(): Promise<void> {
   const token = bearerToken()
```

**Remediation brief**

- **Design intent:** `signingOut` tracks whether the currently active session has a sign-out in flight. Once `session.ts` moves away from that token (via `401`, under-13 sign-out, normal `clearSession(token)` completion, or `reset.ts`), that token is no longer active, so `signingOut` must clear to `null` and notify all `useSigningOut()` subscribers immediately.
- **Full surface:** `apps/app/src/sign-out.ts:3` and `apps/app/src/sign-out.ts:20`; also update the comment in `apps/app/test/router/reset.ts:8-10` to list `sign-out.ts` alongside `client.ts` and `oversight-notice.ts` as session-subscribed stores cleared by `clearSession()`.
- **Must preserve:** Leaving and re-entering Settings while the same session is still signing out keeps `signingOut === token` and `busy === true`; an overlapping sign-in (`saveSession('newer-session')` after `401`) shows `busy === false` and can sign out; when the older session's `signOut` finishes its `finally`, `if (signingOut === token)` stays false and never clears a newer session's in-flight `signingOut`. Pinned by `apps/app/test/router/slow-network.test.tsx` (`phon#160: sign out`) and `apps/app/test/router/auth-routing.test.tsx`.
- **Do not touch:** `apps/app/src/api/client.ts:481-504` (`signOut` already captures `token` and `authorization` locally and checks `clearSession(token)` safely). Do not add a test-only reset helper to `apps/app/src/sign-out.ts` (`.claude/rules/testing.md` rule 4 forbids test hooks in shipped code; `subscribeSession` solves both runtime and test teardown cleanly).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-160/repro/jest.config.cjs sign-out-session-reset.test.tsx` (fails 2/3 on HEAD `a0c98d1`, must pass 3/3 after fix), plus `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Stale `getMe()` response overwriting a newer read on a platform that ignores `AbortSignal` — cleared: `withinLimit` discards late resolutions after `Promise.race` settles, `loading.catch(() => { if (me === loading) me = null })` is registered synchronously before `getMe()` returns `loading` (so `me` resets before any caller's `.catch` runs), and `slow-network.test.tsx:488-513` covers the late-answer path.
- Stalled `GET /me` response body after headers arrive — cleared by execution (Probe 2): `withinLimit(MEMBER_LIMIT_MS, (signal) => get<Member>('/me', signal))` wraps both `call()` and `.json()`, timing out and aborting `signal` at 10,000 ms.
- Total sign-out wall-clock budget when the push-token read is slow but under `PUSH_TOKEN_LIMIT_MS` — cleared by execution (Probe 3): `withinLimit(PUSH_TOKEN_LIMIT_MS, readDeviceToken)` runs inside `withinLimit(SIGN_OUT_LIMIT_MS, ...)`, so a 1,500 ms token read leaves 8,500 ms for `POST /me/sign-out` and signs out at 10,000 ms total.
- Overlapping `signOut` sending the newer session's `Authorization` header on HEAD — cleared by execution (Probe 4): `const authorization = authorizationHeader()` at `apps/app/src/api/client.ts:484` sends `Bearer test-session` on request 0 even after `saveSession('newer-session')` (only the test assertion was missing; see Confirmed Issue 1).
- Overlapping `signOutOnThisPhone()` for session A followed by session B while A is still waiting — cleared: `token === signingOut` is `false` for B, B overwrites `signingOut`, and A's `finally` checks `if (signingOut === token)` before clearing.
- Two more dismissed items are left out of this public copy.
- `expect(announce).toHaveBeenCalledTimes(1)` at `apps/app/test/router/slow-network.test.tsx:362` — cleared: `'Signing out'` is not rendered visually on Settings, so asserting the call count respects `.claude/rules/testing.md` rule 2 (no fixed-copy tests) while confirming `useAnnounced` runs once.
- Root `CLAUDE.md` alongside `AGENTS.md` — cleared: `CLAUDE.md` is a 1-line `@AGENTS.md` include shim, untouched by this branch.

## Minor / nits

- `apps/app/src/sign-out.ts:34-40` passes a fresh inline subscribe function to `useSyncExternalStore` on each render (same pattern as `oversight-notice.ts` and `appearance.ts`, unlike module-level `subscribeSession` in `session.ts`); negligible on `Settings` since it rarely re-renders.
- `apps/app/test/router/slow-network.test.tsx:491` calls `jest.useFakeTimers()` without restoring real timers in a `try/finally` (harmless today as the last test in the file and because earlier tests call `startApp`, which also enables fake timers).
- `apps/app/test/router/channel-notices.test.tsx:15` file header comment lists `(phon#94, phon#96, phon#97)` and does not mention `phon#160`.

## Test quality

tests added: 10 · green against `$BASE` (assert nothing new): 0 · removal tests: 0 · tautology/weak-assertion shapes found: 2 (Confirmed Issue 1: `slow-network.test.tsx:425-433` does not assert `POST /me/sign-out` was sent with no body on push-token read failure, and `slow-network.test.tsx:435-462` does not assert `Authorization` headers on `serverRequests` to pin hoisted `authorizationHeader()`). All 10 new tests fail against `$BASE` (`a0aee0c`) and assert real rendered or network outcomes with no fixed-copy tests.

## Before opening the PR

- **CI readiness:** `pnpm typecheck`, `pnpm lint`, `pnpm check:private --range origin/main..HEAD`, and `pnpm --filter @phon/app test` (360 Node tests + 169 Jest router tests) all pass on HEAD `a0c98d1`.
- **Commit hygiene:** Clean working tree before review; `a0c98d1` carries GitHub noreply author/committer addresses and a clear commit message with zero private terms. Remember to drop or commit `docs/reviews/phon-160/` per repo workflow before PR merge.
- **Likely reviewer asks:** Pinning the `Authorization` header and `POST /me/sign-out` dispatch assertions in `apps/app/test/router/slow-network.test.tsx` (Confirmed Issue 1), subscribing `apps/app/src/sign-out.ts` to `subscribeSession` (Confirmed Issue 2), and verifying the Simulator walk (confirm Sign out on a blackholed/throttled network, observe spinner + VoiceOver announcement + 10 s redirect to sign-in).

## Verdict

**Not ready to open a PR yet.** Fix Confirmed Issue 1 (MEDIUM — add the missing server-side request assertions in `apps/app/test/router/slow-network.test.tsx`) before opening the PR. Confirmed Issue 2 (LOW — subscribe `apps/app/src/sign-out.ts` to `subscribeSession`) is a small, clean companion fix or can ship as a follow-up ticket.

## Remediation — 2026-12-27

| Finding    | Commit                                                   | Proof                                                                                                                         | Comments added | Verify verdict                       |
| ---------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------ |
| 1 (MEDIUM) | `899a7f6` two sign out tests did not look at the request | red under each of the two mutations, green on the code: `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx` | 0              | proved by execution                  |
| 2 (LOW)    | not fixed                                                |                                                                                                                               |                | deferred: no screen reaches it today |

The recommended check for finding 1 used `toEqual([undefined])`, which also accepts an empty list, so it stayed green with no request sent. The commit uses `toStrictEqual`.
