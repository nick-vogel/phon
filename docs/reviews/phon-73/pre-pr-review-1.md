# Pre-PR review: phon#73 Register for push once per device token, not on every token event

**Branch:** `phon-73-push-registration-loop` vs `origin/main` (merge-base `5d71fdf`, Merge pull request #66 from nick-vogel/phon-65-testflight-submit)
**Reviewed at:** HEAD `f990f70` (phon#73 Register for push once per device token, not on every token event) + 0 files with uncommitted changes, 3 files total, +315 / −11
**Reviewed against:** phon#73 (acceptance criteria), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how

| Check                                                            | Method                                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Private terms                                                    | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                      | exit 0                                                                                                                                                                                                                                                                                                                                                       |
| Lint                                                             | `pnpm lint` (`biome check .`)                                                                                                                                                                                       | exit 0                                                                                                                                                                                                                                                                                                                                                       |
| Typecheck                                                        | `pnpm typecheck` (all 3 workspace packages)                                                                                                                                                                         | pass (`@phon/api-types`, `@phon/server`, `@phon/app` incl. `test/router`)                                                                                                                                                                                                                                                                                    |
| App unit & router suites on HEAD                                 | `pnpm --filter @phon/app test`                                                                                                                                                                                      | pass: 325 node tests (73 suites), 13 Jest suites (63 tests, incl. 6 new push-registration tests)                                                                                                                                                                                                                                                             |
| Open-handle check on new suite                                   | `pnpm --filter @phon/app exec jest test/router/push-registration.test.tsx --detectOpenHandles --verbose`                                                                                                            | pass: 6/6 tests pass, no open handles reported                                                                                                                                                                                                                                                                                                               |
| Phase 4.5 tautology audit against `$BASE`                        | Ran HEAD's `apps/app/test/router/push-registration.test.tsx` against `git show 5d71fdf:apps/app/src/push.ts` via temp Jest `moduleNameMapper` (no worktree mutation)                                                | held: all 6 new tests fail with real assertion failures (`nativeCalls: 26` / `27`, looping `requests`), 0 pass at `$BASE`, 0 removal or tautology shapes                                                                                                                                                                                                     |
| Installed `expo-notifications` 58.1.9 JS & native contract check | Read `getDevicePushTokenAsync.js`, `getExpoPushTokenAsync.js`, `TokenEmitter.js`, `DevicePushTokenAutoRegistration.fx.js`, `utils/updateDevicePushTokenAsync.js`, `PushTokenModule.swift`, and `PushTokenModule.kt` | held: native `didRegister` (iOS) and `getDevicePushTokenAsync` -> `onNewToken` (Android) emit `onDevicePushToken`; passing `devicePushToken` to `getExpoPushTokenAsync` skips `getDevicePushTokenAsync`; field-by-field comparison matches `{ type, data }` vs `{ data, type }`; `AutoRegistration` calls `getDevicePushTokenAsync` only once on module load |
| Call-site surface audit (`whole-surface-of-a-change`)            | `git grep` for `keepRegisteredForPush`, `registerForPush`, `registeredPushToken`, `registerDevice`, `expo-notifications`, `Notifications.` across the repo                                                          | held: `registerForPush` has no remaining callers after unexporting and removing from `apps/app/test/router/fakes.ts`; `keepRegisteredForPush` is called only by `apps/app/app/_layout.tsx:81`                                                                                                                                                                |
| `stop()` cancellation probe (Finding 1)                          | `sh docs/reviews/phon-73/repro/stop-cancels-queued-registration.sh` on HEAD and on a temp patched `push.ts`                                                                                                         | **confirmed** on HEAD: 3 extra requests sent after `stop()` (unauthenticated `POST /devices`, then queued `Expo token` + second unauthenticated `POST /devices`); passes on patched copy with all 6 existing tests green                                                                                                                                     |
| Test 6 timing-race probe (Finding 2)                             | Ran temp copy of `push-registration.test.tsx` with a 5 ms delay before `startSession(push)`, and 3 cold `--no-cache` runs on idle local machine                                                                     | **confirmed**: passes 3/3 locally on idle CPU, fails with `nativeCalls: 2` (expected `1`) under a 5 ms stall; deterministic `mockNative.hold` gate passes even with a 20 ms stall                                                                                                                                                                            |
| Cross-test mock state probe (Finding 3)                          | Inspected `beforeEach`, `afterEach`, and `jest.isolateModulesAsync` in `push-registration.test.tsx`, plus reordered run (Test 6 before Tests 1–5)                                                                   | **confirmed**: `mockRegistration.info` stays dirty after Test 1 (`{"isEnabled":true,...}`) and Test 6 leaves an unremoved listener in `mockNative.listeners`; passes in reversed order today only while the 1 ms race holds                                                                                                                                  |
| Server and `@phon/server` suites                                 | Not run                                                                                                                                                                                                             | No files under `apps/server/` or `packages/` changed; verified `apps/server/src/worker.ts` `/devices` auth handling by read                                                                                                                                                                                                                                  |
| Real iPhone live check (phon#73 criterion 3)                     | Not run                                                                                                                                                                                                             | Requires a physical iPhone build and Worker request logs over one open minute; cannot run in this environment                                                                                                                                                                                                                                                |

**Overall:** The core fix for phon#73 is sound and well-tested: passing `devicePushToken` from `addPushTokenListener` straight into `getExpoPushTokenAsync`, deduplicating per session by `(type, data)` only after `POST /devices` succeeds, and serializing registrations through a per-session promise queue breaks the push registration loop cleanly while preserving token rotation, retry on failure, and multi-account sign-in on the same phone. All six new router tests fail on `$BASE` with real loop assertions and pass on HEAD. Three LOW findings surfaced: `stop()` does not cancel in-flight or already-queued registrations, Test 6 relies on a 1 ms wall-clock race that can flake on busy CI runners, and `push-registration.test.tsx` does not reset `mockRegistration.info` or clean up Test 6's isolated listener. No MEDIUM or higher defects were found, so the branch is ready to open a PR as-is with these as optional cleanups or follow-ups, plus the real-iPhone verification before the core group test.

## Confirmed Issues

### 1. `stop()` in `keepRegisteredForPush()` does not cancel in-flight or already-queued registrations — LOW

- **Location:** `apps/app/src/push.ts:54-126`
- **Attribution:** introduced. `git show 5d71fdf:apps/app/src/push.ts | grep -n -A8 'keepRegisteredForPush'` shows no promise queue at `$BASE`, and `git log --oneline --reverse -S'let queue' 5d71fdf..HEAD -- apps/app/src/push.ts` prints `f990f70 phon#73 Register for push once per device token, not on every token event`. (An already-in-flight `registerForPush()` continuing after `stop()` existed at `5d71fdf`; the new `queue` in `f990f70` introduces a queued follow-up token-event registration that starts and runs after `stop()` has already been called.)
- **Real-world trigger:** A signed-in member opens the app on a slow or flaky connection; `getDevicePushTokenAsync()` resolves and its native `onDevicePushToken` event queues a follow-up `register(deviceToken)` entry behind the in-flight `getExpoPushTokenAsync` call; the member taps Sign out before the first request completes. The server rejects unauthenticated `POST /devices` with 401 (`apps/server/src/worker.ts:209-210`) and `client.ts:109` skips `clearSession` when `token === null`, so no wrong alerts or session corruption occur; if another member signs in immediately on the same phone before the old queue drains, the stopped session sends duplicate requests under the new session's bearer token. Also diverges from `nearest-in-repo-precedent` (`apps/app/src/read-marker.ts:41,79`, `apps/app/src/channel-messages.ts:129,170,258,290`, `apps/app/src/channel-reconnect.ts:45,71`), which all guard async continuations with `let stopped = false`.

**Evidence**

```ts
  let queue: Promise<void> = Promise.resolve()
  const register = (given?: Notifications.DevicePushToken) => {
    queue = queue.then(async () => {
      const done = await registerForPush(isRegistered, given)
      if (done !== null) registered = done
    })
  }
  register()
  const subscription = Notifications.addPushTokenListener((deviceToken) => {
    register(deviceToken)
  })
  return () => {
    subscription.remove()
  }
```

**Failure mode** — `stop()` only removes the native event subscription. When `clearSession('session-a')` and `stop()` run while the initial registration is awaiting `getExpoPushTokenAsync` (after `getDevicePushTokenAsync()` already emitted the native event into `queue`), the in-flight call still invokes `pushToken.remember` and sends `POST /devices ExponentPushToken[device-1] as null` (401 -> `registered` stays `null`), and then the already-queued follow-up entry starts after `stop()`, sending a second `Expo token for device-1` request and a second unauthenticated `POST /devices ExponentPushToken[device-1] as null`. Running `sh docs/reviews/phon-73/repro/stop-cancels-queued-registration.sh` fails on HEAD with those three extra requests after `stop()`.

**Recommended fix**

```diff
 async function registerForPush(
   isRegistered: (deviceToken: Notifications.DevicePushToken) => boolean,
+  isStopped: () => boolean,
   given?: Notifications.DevicePushToken,
 ): Promise<Notifications.DevicePushToken | null> {
   try {
+    if (isStopped()) return null
     if (Platform.OS === 'android') {
       await Notifications.setNotificationChannelAsync(MESSAGES_CHANNEL, {
         name: 'Messages',
         importance: Notifications.AndroidImportance.HIGH,
       })
       await Notifications.setNotificationChannelAsync(URGENT_CHANNEL, {
         name: URGENT_CHANNEL_NAME,
         importance: Notifications.AndroidImportance.MAX,
         bypassDnd: true,
       })
     }
+    if (isStopped()) return null
     let permission = await Notifications.getPermissionsAsync()
+    if (isStopped()) return null
     if (!permission.granted && permission.canAskAgain) {
       permission = await Notifications.requestPermissionsAsync(NOTIFICATION_PERMISSIONS)
     }
-    if (!permission.granted) return null
+    if (isStopped() || !permission.granted) return null
 
     const projectId = easProjectId()
     if (projectId === null) return null
     const devicePushToken = given ?? (await Notifications.getDevicePushTokenAsync())
-    if (isRegistered(devicePushToken)) return null
+    if (isStopped() || isRegistered(devicePushToken)) return null
     const token = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })
+    if (isStopped()) return null
     await pushToken.remember(token.data)
+    if (isStopped()) return null
     await registerDevice(token.data)
     return devicePushToken
   } catch {
     return null
   }
 }
```

```diff
 export function keepRegisteredForPush(): () => void {
+  let stopped = false
   let registered: Notifications.DevicePushToken | null = null
   const isRegistered = (deviceToken: Notifications.DevicePushToken) =>
     registered !== null &&
     deviceToken.type === registered.type &&
     deviceToken.data === registered.data
+  const isStopped = () => stopped
   let queue: Promise<void> = Promise.resolve()
   const register = (given?: Notifications.DevicePushToken) => {
     queue = queue.then(async () => {
-      const done = await registerForPush(isRegistered, given)
-      if (done !== null) registered = done
+      if (stopped) return
+      const done = await registerForPush(isRegistered, isStopped, given)
+      if (!stopped && done !== null) registered = done
     })
   }
   register()
   const subscription = Notifications.addPushTokenListener((deviceToken) => {
+    if (stopped) return
     register(deviceToken)
   })
   return () => {
+    stopped = true
     subscription.remove()
   }
 }
```

**Remediation brief**

- **Design intent:** `keepRegisteredForPush()` owns one signed-in session's push registration lifecycle in `apps/app/app/_layout.tsx:79-82`. Its promise queue serializes initial registration and subsequent `onDevicePushToken` events so the newest token wins, while `registered` suppresses duplicate registrations for the same `(type, data)` within that session. Once `stop()` runs on sign-out or unmount, no queued entry should start and no in-flight registration should advance past its current `await` into Expo or `POST /devices`, matching the `let stopped = false` stop pattern in `read-marker.ts`, `channel-messages.ts`, and `channel-reconnect.ts`.
- **Full surface:** `apps/app/src/push.ts:54-126` and a regression test in `apps/app/test/router/push-registration.test.tsx`. `git grep -n 'keepRegisteredForPush\|registerForPush'` confirms `apps/app/app/_layout.tsx:81` is the only production caller and `apps/app/test/router/fakes.ts:51` is the only mock.
- **Must preserve:**
  - All 6 existing tests in `apps/app/test/router/push-registration.test.tsx` (`pnpm --filter @phon/app test`).
  - `registeredPushToken()` still keeps the phone's token across sign-out (`apps/app/test/push-token.test.ts`), and `stop()` does not clear `pushToken`.
  - If `stop()` is called while `registerDevice(token.data)` is already on the wire, that in-flight HTTP call is still bounded by the server's `/me/sign-out` session revocation (401) and caught by `registerForPush`'s `try/catch`; `!stopped` ensures `registered` is not mutated afterwards.
- **Do not touch:** `apps/app/src/push-token.ts` and `apps/app/src/api/client.ts` (cleared under Reviewed and Dismissed: `signOut` and `checked` already isolate sessions on 401).
- **Proof:** `sh docs/reviews/phon-73/repro/stop-cancels-queued-registration.sh` exits 1 now with 3 extra requests after `stop()` and exits 0 after the fix; `pnpm --filter @phon/app test` stays green.

### 2. Test 6 in `push-registration.test.tsx` relies on a 1 ms wall-clock race (`setTimeout(..., 1)`) — LOW

- **Location:** `apps/app/test/router/push-registration.test.tsx:46-52, 251-273`
- **Attribution:** introduced. `git show 5d71fdf:apps/app/test/router/push-registration.test.tsx` does not exist; added in `f990f70 phon#73 Register for push once per device token, not on every token event`.
- **Real-world trigger:** Running `pnpm --filter @phon/app test` on a saturated CI runner or busy laptop where the async work between `realPush()` (which starts `DevicePushTokenAutoRegistration.fx`'s `getDevicePushTokenAsync()` on a 1 ms timer) and `startSession(push)` reaching `getDevicePushTokenAsync()` takes more than 1 ms. No app-user path; developer/CI reliability impact only, violating `.claude/rules/testing.md` rule 4 ("never shrink real async settle, rate-limit period, or negative-assertion windows to margins that flake under saturated CI runners").

**Evidence**

```ts
      return new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve(token)
          // A later task on the JavaScript thread, as a native event is.
          setTimeout(() => mockNative.emit(token), 0)
        }, 1)
      })
```

```ts
  mockRegistration.info = JSON.stringify({ isEnabled: true })
  await jest.isolateModulesAsync(async () => {
    const push = realPush()
    // Loading `expo` again puts its own `fetch` back.
    installFetch()
    await jest.requireActual<typeof Session>('../../src/api/session').saveSession('session-a')
    startSession(push)
  })
  await settle(2)

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({
    nativeCalls: 1,
```

**Failure mode** — When `realPush()` loads `expo-notifications` inside `jest.isolateModulesAsync`, `DevicePushTokenAutoRegistration.fx` calls `getDevicePushTokenAsync()` on a microtask during `await saveSession('session-a')`, arming the 1 ms `setTimeout`. If that 1 ms timer fires before `startSession(push)` advances through `queue.then` and `await Notifications.getPermissionsAsync()` into `getDevicePushTokenAsync()`, `expo-notifications`'s `nativeTokenPromise` has already cleared to `null`, so `push` issues a second native call (`mockNative.calls === 2`) and the assertion `nativeCalls: 1` fails. Verified by adding a 5 ms delay before `startSession(push)` in a temp copy of the test: Test 6 failed with `nativeCalls: 2` (expected `1`).

**Recommended fix**

```diff
 const mockNative = {
   token: 'device-1',
   calls: 0,
+  hold: null as Promise<void> | null,
   listeners: new Set<(event: { devicePushToken: string }) => void>(),
```

```diff
       return new Promise<string>((resolve) => {
-        setTimeout(() => {
+        const deliver = () => {
           resolve(token)
           setTimeout(() => mockNative.emit(token), 0)
-        }, 1)
+        }
+        if (mockNative.hold !== null) {
+          void mockNative.hold.then(deliver)
+          return
+        }
+        setTimeout(deliver, 1)
       })
```

```diff
 beforeEach(() => {
   requests.length = 0
   failingRegistrations = 0
   slowExpoAnswers.clear()
   mockNative.token = 'device-1'
   mockNative.calls = 0
+  mockNative.hold = null
   installFetch()
 })
```

```diff
   mockRegistration.info = JSON.stringify({ isEnabled: true })
+  let releaseNative!: () => void
+  mockNative.hold = new Promise<void>((resolve) => {
+    releaseNative = resolve
+  })
   await jest.isolateModulesAsync(async () => {
     const push = realPush()
     installFetch()
     await jest.requireActual<typeof Session>('../../src/api/session').saveSession('session-a')
+    await waitFor(() => expect(mockNative.calls).toBe(1))
     startSession(push)
+    await new Promise((resolve) => setTimeout(resolve, 0))
+    releaseNative()
   })
```

**Remediation brief**

- **Design intent:** Test 6 verifies that when `expo-notifications`'s persisted auto-registration starts `getDevicePushTokenAsync()` at launch, the app's `keepRegisteredForPush()` shares that in-flight native request (`nativeTokenPromise` in `getDevicePushTokenAsync.js`) and registers once despite the token event. Holding `mockNative.hold` until after `AutoRegistration` has called `getDevicePushTokenAsync` (`mockNative.calls === 1`) and `startSession(push)` has yielded through its microtasks into `getDevicePushTokenAsync()` makes the overlap deterministic regardless of CI CPU load.
- **Full surface:** `apps/app/test/router/push-registration.test.tsx:21-55, 129-136, 251-273`.
- **Must preserve:** All 6 tests in `apps/app/test/router/push-registration.test.tsx` still fail against `5d71fdf`'s `apps/app/src/push.ts` and pass against HEAD (`pnpm --filter @phon/app test`), including when a 20 ms delay is inserted before `startSession(push)`. Note: if `startSession(push)` throws before `releaseNative()` is called, release in a `finally` block so the promise never hangs.
- **Do not touch:** `apps/app/src/push.ts` (production code does not depend on the 1 ms timer; even when `AutoRegistration` resolves before `keepRegisteredForPush()` starts, `push.ts` still registers once).
- **Proof:** Adding a 5 ms `setTimeout` before `startSession(push)` in Test 6 fails today with `nativeCalls: 2`; with `mockNative.hold` (verified with a 20 ms pause), `pnpm --filter @phon/app exec jest test/router/push-registration.test.tsx` passes all 6 tests.

### 3. `push-registration.test.tsx` leaks `mockRegistration.info` and Test 6's isolated listener across tests — LOW

- **Location:** `apps/app/test/router/push-registration.test.tsx:21-31, 129-136, 251-263`
- **Attribution:** introduced. `git show 5d71fdf:apps/app/test/router/push-registration.test.tsx` does not exist; added in `f990f70 phon#73 Register for push once per device token, not on every token event`.
- **Real-world trigger:** Adding a future test after Test 6 or running tests in a different order (`--randomize`). No app-user path; violates `.claude/rules/testing.md` rule 4 ("Reset router fakes and public session state between tests so related router flows share a suite").

**Evidence**

```ts
/** The library's persisted auto-registration state, kept by its native module. */
const mockRegistration = { info: null as string | null }
```

```ts
beforeEach(() => {
  requests.length = 0
  failingRegistrations = 0
  slowExpoAnswers.clear()
  mockNative.token = 'device-1'
  mockNative.calls = 0
  installFetch()
})
```

**Failure mode** — Test 1 calls `getExpoPushTokenAsync`, which calls `setAutoServerRegistrationEnabledAsync(true)` and mutates `mockRegistration.info` to `'{"isEnabled":true}'`. Because `beforeEach` does not reset `mockRegistration.info = null`, Tests 2–5 run with persisted auto-registration already enabled (causing `DevicePushTokenAutoRegistration.fx` to dispatch background `POST /push/updateDeviceToken` requests on every event). In Test 6, `jest.isolateModulesAsync` loads a second copy of `expo-notifications` whose module-scope `DevicePushTokenAutoRegistration.fx` attaches a permanent listener to `mockNative.listeners` that is never removed when Test 6 finishes, so any test added after Test 6 fires every `mockNative.emit` into that leaked isolated instance as well.

**Recommended fix**

```diff
 beforeEach(() => {
   requests.length = 0
   failingRegistrations = 0
   slowExpoAnswers.clear()
   mockNative.token = 'device-1'
   mockNative.calls = 0
+  mockRegistration.info = null
   installFetch()
 })
```

```diff
   mockRegistration.info = JSON.stringify({ isEnabled: true })
+  const listenersBefore = new Set(mockNative.listeners)
+  try {
     await jest.isolateModulesAsync(async () => {
       const push = realPush()
       installFetch()
       await jest.requireActual<typeof Session>('../../src/api/session').saveSession('session-a')
       startSession(push)
     })
     await settle(2)
+  } finally {
+    for (const listener of mockNative.listeners) {
+      if (!listenersBefore.has(listener)) mockNative.listeners.delete(listener)
+    }
+  }
```

**Remediation brief**

- **Design intent:** Each test in `push-registration.test.tsx` should start from a clean fake native state (`mockRegistration.info = null`) and leave `mockNative.listeners` containing only the outer module registry's listener, per `.claude/rules/testing.md` rule 4. (Remove Test 6's isolated listener in `finally` after `settle(2)` so Test 6's own auto-registration listener stays active during Test 6 and is torn down before any subsequent test.)
- **Full surface:** `apps/app/test/router/push-registration.test.tsx:129-136, 251-273`.
- **Must preserve:** All 6 tests in `apps/app/test/router/push-registration.test.tsx` remain green under `pnpm --filter @phon/app test` in both declaration order and reversed order.
- **Do not touch:** `apps/app/test/router/reset.ts` and `apps/app/test/router/fakes.ts` (`mockRegistration` and `mockNative` are local to `push-registration.test.tsx`).
- **Proof:** Asserting `expect(mockRegistration.info).toBeNull()` at the start of Test 2 fails on HEAD (it holds `{"isEnabled":true,...}`) and passes after resetting in `beforeEach`; checking `mockNative.listeners.size` before and after Test 6 shows it growing from 1 to 2 on HEAD and returning to 1 after the `finally` cleanup.

## Reviewed and Dismissed

- `apps/app/src/push.ts:119-122` (`register()` called before `Notifications.addPushTokenListener`) — `register()` schedules work via `queue.then(...)` (microtask), so `addPushTokenListener` always attaches synchronously before `registerForPush` starts.
- `apps/app/src/push.ts:106-111` (field-by-field comparison in `isRegistered`) — verified in `expo-notifications` 58.1.9: `getDevicePushTokenAsync.js:23` returns `{ type, data }` while `TokenEmitter.js:46` emits `{ data, type }`; comparing `.type` and `.data` handles both shapes and resets cleanly if a token rotates `device-1` -> `device-2` -> `device-1`.
- `apps/app/src/push.ts:81-86` (`devicePushToken` passed to `getExpoPushTokenAsync` and `pushToken.remember` before `registerDevice`) — verified in `getExpoPushTokenAsync.js:48` (`options.devicePushToken || await getDevicePushTokenAsync()`) that passing `devicePushToken` skips the native request; remembering before `registerDevice` is an intentional invariant pinned by `apps/app/test/push-token.test.ts:34`.
- `apps/app/src/push.ts:87-90` (`try/catch` returning `null` inside `queue.then`) — `registerForPush` catches all errors and returns `null`, so `queue` can never enter a permanently rejected state and `registered` is updated only after `registerDevice` succeeds.
- `apps/app/src/push.ts:1-149` and `apps/app/test/router/push-registration.test.tsx:1-273` (`comments-must-be-load-bearing`, `public-repository.md`, em-dash check) — all comments are accurate and load-bearing, cited `expo-notifications` 58.1.9 paths and method names match installed source, author/committer uses a GitHub noreply address, `pnpm check:private` exits 0, and zero em-dashes appear in the diff.
- `apps/app/test/router/fakes.ts:51` (removal of `registerForPush` mock) — `registerForPush` is now module-private with zero external callers across the repository.
- `apps/app/src/api/client.ts:106-116, 443-460` and `apps/server/src/worker.ts:208-216` (`signOut` and 401 session isolation) — `checked()` passes the request's captured `token` to `clearSession(token)` and skips clearing when `token === null`, and the server requires a valid session on `POST /devices`, so an unauthenticated or revoked post-sign-out `POST /devices` cannot sign out a newer user or re-register a signed-out session.

## Minor / nits

- `apps/app/src/push.ts:60-83`: When `given` is already registered (`given !== undefined && isRegistered(given)`), `registerForPush` still awaits `setNotificationChannelAsync` (twice on Android) and `getPermissionsAsync()` before returning `null`. Checking `if (given !== undefined && isRegistered(given)) return null` at the top of `registerForPush` (or before entering it) skips those redundant native bridge calls on every launch's follow-up token event.

## Test quality

Tests added: 6 (`apps/app/test/router/push-registration.test.tsx`) · green against `$BASE` (assert nothing new): 0 (all 6 fail on `5d71fdf` with 26–27 native calls and looping requests) · tautology shapes found: 0 (no removal tests, no self-fulfilling expectations, real `src/push`, `src/api/client`, and `expo-notifications` JS under test, limits stated in the file header). Two test-hygiene LOW findings: Test 6's 1 ms wall-clock overlap assumption (Finding 2) and unreset `mockRegistration.info` / isolated listener (Finding 3).

## Before opening the PR

- **CI readiness:** `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/app test`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD `f990f70`.
- **Commit hygiene:** Working tree had zero uncommitted changes at review time; commit this review doc (`docs/reviews/phon-73/pre-pr-review-1.md` and `docs/reviews/phon-73/repro/stop-cancels-queued-registration.sh`) if keeping review artifacts on the branch, or remediate the optional LOW findings first.
- **Likely reviewer asks:** Confirm phon#73 criterion 3 on a physical iPhone (one open minute with no repeated `POST /devices` in Worker logs) before the core group test.

## Verdict

**Ready to open a PR with follow-ups.** Zero CRITICAL, zero HIGH, and zero MEDIUM defects were found; the three confirmed findings are all LOW (`stop()` not cancelling queued/in-flight work, Test 6's 1 ms wall-clock race, and unreset mock state in `push-registration.test.tsx`) and do not block opening or merging the PR. Note that phon#73's real-iPhone verification criterion could not be run in this environment and still needs a manual device check.
