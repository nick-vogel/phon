# Pre-PR review: phon#73 Push registration loop (adversarial)

**Branch:** `phon-73-push-registration-loop` vs `origin/main` (merge-base `5d71fdf`, Merge pull request #66 from nick-vogel/phon-65-testflight-submit)
**Reviewed at:** HEAD `087eb5c` (phon#73 pre-PR review 1) + 0 files with uncommitted changes, 5 files total, +792 / −11
**Reviewed against:** phon#73 (acceptance criteria), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                                                                                          | Method                                                                                                                                                                                                                                   | Result                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup: private terms                                                                                                                                                           | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                           | exit 0                                                                                                                                                                                                                                         |
| Setup: lint                                                                                                                                                                    | `pnpm lint` (`biome check .`)                                                                                                                                                                                                            | exit 0, 326 files checked (329 with repros)                                                                                                                                                                                                    |
| Setup: types                                                                                                                                                                   | `pnpm typecheck`                                                                                                                                                                                                                         | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                          |
| Setup: app test suite on HEAD                                                                                                                                                  | `pnpm --filter @phon/app test`                                                                                                                                                                                                           | 325 node tests and 13 Jest suites (63 tests, including all 6 new tests in `push-registration.test.tsx`) pass; `push-registration.test.tsx --detectOpenHandles` exits cleanly with no open handles                                              |
| A1: `stop()` cancelling queued and in-flight registrations across 401 session revocation, sign-out + session switch with token rotation, and pending `requestPermissionsAsync` | Jest harness against real `apps/app/src/push.ts`, `apps/app/src/api/client.ts`, `apps/app/src/api/session.ts`, and `expo-notifications` 58.1.9 JS (`docs/reviews/phon-73/repro/a1-stop-cancels-in-flight-and-queued.test.tsx`)           | **broke**: finding 1                                                                                                                                                                                                                           |
| A2: early `onDevicePushToken` event queued while initial `register()` awaits permissions, followed by device token rotation before `getDevicePushTokenAsync()`                 | Jest harness against real `apps/app/src/push.ts` and `expo-notifications` 58.1.9 JS (`docs/reviews/phon-73/repro/a2-early-event-stale-overwrite.test.tsx`)                                                                               | **broke**: finding 2                                                                                                                                                                                                                           |
| A3: failure paths (initial `getDevicePushTokenAsync` rejection, consecutive Expo 503s, `POST /devices` 503s, `SecureStore.setItemAsync` failure)                               | Jest harness in `mktemp -d` against real `apps/app/src/push.ts` and `expo-notifications` 58.1.9 JS                                                                                                                                       | held: queue never rejects, no infinite loop on repeated failures, later token event recovers cleanly, and `SecureStore.setItemAsync` failure still sends `POST /devices`                                                                       |
| A4: rapid burst and round-trip rotation (`device-1 -> device-2 -> device-2 -> device-3 -> device-1`)                                                                           | Jest harness in `mktemp -d` against real `apps/app/src/push.ts`                                                                                                                                                                          | held: duplicate consecutive `device-2` is skipped, rotating back to `device-1` still re-registers `device-1`, and `registeredPushToken()` ends on `ExponentPushToken[device-1]`                                                                |
| A5: Android platform (`Platform.OS = 'android'` on both `react-native` and `expo`) with FCM token and rotation                                                                 | Jest harness in `mktemp -d` mocking `setNotificationChannelAsync` against real `apps/app/src/push.ts`                                                                                                                                    | held: asks the phone once, sends `type: 'fcm'` to Expo, registers `device-1` once and rotated `device-2` once (Android channels are created idempotently on each queued invocation)                                                            |
| A6: edge inputs (denied permission, missing `easProjectId`, empty `""` device token rejected 400 by Expo)                                                                      | Jest harness in `mktemp -d` against real `apps/app/src/push.ts`                                                                                                                                                                          | held: denied permission and missing `projectId` make 0 native and 0 network calls; empty token is caught without crashing and a subsequent valid token registers cleanly                                                                       |
| A7: warm-launch auto-registration finishing before `getPermissionsAsync()` resolves (`permissionDelayMs = 20`)                                                                 | Jest harness in `mktemp -d` using `jest.isolateModulesAsync` with `mockRegistration.info = '{"isEnabled":true}'`                                                                                                                         | held: `expo-notifications` auto-registration and `keepRegisteredForPush` each call native once (2 native calls total), and `push.ts` sends 1 Expo token request and 1 `POST /devices` with no loop                                             |
| A8: caller and mock contract (`keepRegisteredForPush`, unexported `registerForPush`, `registeredPushToken`, `apps/app/test/router/fakes.ts`)                                   | `git grep -n "keepRegisteredForPush\|registerForPush\|registeredPushToken\|from.*push"` + `pnpm typecheck`                                                                                                                               | held: `registerForPush` has zero remaining external callers after removal from `fakes.ts`; `apps/app/app/_layout.tsx:81` is the sole production caller of `keepRegisteredForPush` and `apps/app/app/settings.tsx:156` of `registeredPushToken` |
| A9: `tests-can-go-red` against `$BASE` `apps/app/src/push.ts` and single-test isolation of `push-registration.test.tsx`                                                        | Jest run mapping `../../src/push` to `git show 5d71fdf:apps/app/src/push.ts` in `mktemp -d`, plus standalone `-t` runs of tests 1 and 6                                                                                                  | held: all 6 tests in `push-registration.test.tsx` fail against `$BASE` (hitting the 25-call loop), and standalone `-t` runs of tests 1 and 6 both pass                                                                                         |
| A10: repo rules, commit metadata, and comment accuracy (`public-repository.md`, `testing.md`, `comments-must-be-load-bearing`)                                                 | `git log --format`, `pnpm check:private`, em-dash grep on app diff, and source inspection of `expo-notifications` 58.1.9 (`PushTokenModule.swift`, `PushTokenModule.kt`, `TokenEmitter.ts`, `getDevicePushTokenAsync.js`)                | held: noreply author/committer, private check clean, zero em-dashes in app diff, and every cited library version, path, key-order difference, and `PushTokenListener` warning matches installed `expo-notifications` 58.1.9                    |
| Fix verification for findings 1 and 2                                                                                                                                          | Jest run against a `mktemp -d` patched copy of `apps/app/src/push.ts` running `a1-stop-cancels-in-flight-and-queued.test.tsx`, `a2-early-event-stale-overwrite.test.tsx`, and `apps/app/test/router/push-registration.test.tsx` together | 3 suites, 10/10 tests pass                                                                                                                                                                                                                     |

**Overall:** The branch breaks the infinite push-registration loop on both iOS and Android, handles token rotation and transient Expo/server failures cleanly, and all 6 new integration tests go red against `$BASE`. Two breaks were proved by execution: (1, MEDIUM) the `stop()` cleanup returned by `keepRegisteredForPush()` only removes the event listener, allowing already-queued follow-up registrations and in-flight registrations to continue after session end (hitting Expo and sending unauthenticated `POST /devices` after 401/sign-out, or clobbering a newly signed-in user's stored push token and registering a stale token under their session); and (2, LOW) an early `onDevicePushToken` event queued while initial `register()` awaits permissions can execute after initial `register()` already registered a newer rotated token, overwriting it with the stale token. Finding 1 blocks the merge; finding 2 can follow up.

## Confirmed Issues

### 1. `stop()` only unsubscribes the listener, leaving queued and in-flight registrations running after session end — MEDIUM

- **Location:** `apps/app/src/push.ts:54-125`
- **Attribution:** introduced. `git show 5d71fdf:apps/app/src/push.ts | grep -n -A12 'export function keepRegisteredForPush'` shows no promise queue at `$BASE`, and `git log --oneline --reverse -S'let queue' 5d71fdf..HEAD -- apps/app/src/push.ts` prints `f990f70 phon#73 Register for push once per device token, not on every token event`. (An already-in-flight `registerForPush()` continuing past its `await` points after `stop()` also existed at `5d71fdf`; `f990f70` rewrote `keepRegisteredForPush` around per-session `registered` state and a new `queue` whose already-queued follow-up tasks now start from scratch after `stop()` has already been called, and both paths are closed by the same `stopped` guard.)
- **Real-world trigger:** Two real user paths hit this. (1) Any member opens the app with an expired or admin-revoked session: `getDevicePushTokenAsync()` resolves and emits `onDevicePushToken` while `getExpoPushTokenAsync` is on the wire (queuing a second task), `POST /devices` returns `401` which calls `clearSession` and runs `RootLayout`'s cleanup `stop()`, and the queued follow-up task then starts after `stop()` to make a second Expo request and an unauthenticated `POST /devices`. (2) A member signs out (or switches accounts on a shared phone) while `getExpoPushTokenAsync` or `requestPermissionsAsync` is still pending: the stopped session's in-flight registration resumes after `stop()`, calls `pushToken.remember()` and `registerDevice()` while signed out or using the new session's bearer token, and if the device token rotated in between, overwrites `registeredPushToken()` with the stale token so the new user's later `POST /me/sign-out` fails to delete their live token on the server.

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

**Failure mode** — Proved by `docs/reviews/phon-73/repro/a1-stop-cancels-in-flight-and-queued.test.tsx` (3/3 tests fail on HEAD):

- `A1a`: With a 5 ms Expo RTT and `POST /devices` returning `401`, `clearSession` invokes `stop()`, yet the already-queued follow-up token event runs after `stop()`, producing a second `exp.host` request and a second `POST /devices` with `Authorization: null`.
- `A1b`: Session A starts with a slow Expo request for `device-1`; User A signs out (`stopA()`, `clearSession()`); device rotates to `device-2` and User B signs in (`session-b`), completing registration for `ExponentPushToken[device-2]`. When stopped Session A's Expo request resolves, it overwrites `registeredPushToken()` back to `ExponentPushToken[device-1]` and sends `POST /devices ExponentPushToken[device-1]` with `Authorization: Bearer session-b`.
- `A1c`: `stop()` is called while `requestPermissionsAsync` is pending; when the prompt resolves granted after sign-out, stopped Session A still calls `getDevicePushTokenAsync()` (`mockState.calls === 1`), `exp.host`, `pushToken.remember()`, and `POST /devices` with `Authorization: null`.

**Recommended fix** — Track `stopped` in `keepRegisteredForPush()`, set it in the returned stop function, skip queued work when `stopped` is true, and check `isStopped()` after every `await` inside `registerForPush()` before performing any further native, storage, or network side effect.

```diff
--- a/apps/app/src/push.ts
+++ b/apps/app/src/push.ts
@@ -53,36 +53,45 @@ export function registeredPushToken(): Promise<string | null> {
  */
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
+      if (isStopped()) return null
       await Notifications.setNotificationChannelAsync(URGENT_CHANNEL, {
         name: URGENT_CHANNEL_NAME,
         importance: Notifications.AndroidImportance.MAX,
         bypassDnd: true,
       })
+      if (isStopped()) return null
     }
     let permission = await Notifications.getPermissionsAsync()
+    if (isStopped()) return null
     if (!permission.granted && permission.canAskAgain) {
       permission = await Notifications.requestPermissionsAsync(NOTIFICATION_PERMISSIONS)
+      if (isStopped()) return null
     }
     if (!permission.granted) return null
 
     const projectId = easProjectId()
     if (projectId === null) return null
     // Asking the phone for its token makes it send the token event too, so the event's own token
     // is passed on rather than asked for again (the library's `PushTokenListener` warns of the
     // loop).
     const devicePushToken = given ?? (await Notifications.getDevicePushTokenAsync())
-    if (isRegistered(devicePushToken)) return null
+    if (isStopped() || isRegistered(devicePushToken)) return null
     const token = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })
+    if (isStopped()) return null
     await pushToken.remember(token.data)
+    if (isStopped()) return null
     await registerDevice(token.data)
-    return devicePushToken
+    return isStopped() ? null : devicePushToken
   } catch {
     // Expo's servers or Phon's could not be reached; the next launch, or token event, tries again.
     return null
@@ -102,6 +111,8 @@ async function registerForPush(
  * tries again.
  */
 export function keepRegisteredForPush(): () => void {
+  let stopped = false
+  const isStopped = () => stopped
   let registered: Notifications.DevicePushToken | null = null
   // The library builds the event's token and the phone's answer as objects with their keys in
   // different orders, so they are compared field by field.
@@ -111,9 +122,11 @@ export function keepRegisteredForPush(): () => void {
     deviceToken.data === registered.data
   let queue: Promise<void> = Promise.resolve()
   const register = (given?: Notifications.DevicePushToken) => {
+    if (stopped) return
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
     register(deviceToken)
   })
   return () => {
+    stopped = true
     subscription.remove()
   }
 }
```

**Remediation brief**

- **Design intent:** `keepRegisteredForPush()` is tied to one signed-in session (`apps/app/app/_layout.tsx:78-82`) and returns the cleanup function React calls when `session.token` becomes `null` or changes. Once `stop()` runs, that session owns no more push registrations: neither queued tasks waiting on `queue` nor an in-flight `registerForPush()` resuming from a native or network `await` may acquire a new token, overwrite the phone-wide `pushToken` store (`apps/app/src/push-token.ts`), or send `POST /devices` (which reads the live global `bearerToken()` in `apps/app/src/api/client.ts:76`).
- **Full surface:** `apps/app/src/push.ts:54-125` and new regression tests in `apps/app/test/router/push-registration.test.tsx`. `git grep -n "keepRegisteredForPush\|registerForPush\|registeredPushToken"` confirms `apps/app/app/_layout.tsx:81` is the only production caller of `keepRegisteredForPush`, `apps/app/app/settings.tsx:156` is the only production caller of `registeredPushToken`, and `apps/app/test/router/fakes.ts:51-52` is the only mock.
- **Must preserve:**
  - All 6 existing tests in `apps/app/test/router/push-registration.test.tsx`, plus the full `pnpm --filter @phon/app test` (325 node tests, 13 Jest suites) and `pnpm typecheck` suites stay green.
  - Stopping one session keeps `pushToken` intact for sign-out (`apps/app/src/push.ts:95-96` and `apps/app/app/settings.tsx:156`); `stop()` only prevents the stopped session from performing further writes or requests.
  - A failed registration (`503`, offline, rejected native call) while the session is still active still leaves `registered` unset so the next token event retries cleanly.
  - Failure of the fix itself: if `stop()` is called after `registerDevice(token.data)` is already on the wire, `apps/app/src/api/client.ts:76` already captured the old session's bearer token synchronously before `fetch`. Once `/me/sign-out` deletes that session on the server (`apps/server/src/church-directory.ts:1650-1665`), the server returns `401`, `checked()` refuses to clear any newer session (`token !== state.token`), and `registerForPush`'s `try/catch` drops the error while `!stopped` prevents mutating `registered`.
- **Do not touch:** `apps/app/src/push-token.ts`, `apps/app/src/api/client.ts`, `apps/app/test/router/fakes.ts`, and `isRegistered`'s field-by-field comparison (`apps/app/src/push.ts:108-111`, held under A4 and A5).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-73/repro/jest.config.cjs a1-stop-cancels-in-flight-and-queued.test.tsx --no-cache` fails all 3 tests on HEAD (`A1a` receives 4 requests instead of 2, `A1b` leaves `registeredPushToken()` at `ExponentPushToken[device-1]` instead of `device-2` and posts stale `device-1` as `Bearer session-b`, `A1c` makes 1 native call and 2 network requests after `stop()`) and must exit 0 (3/3 passed) after the fix, alongside `pnpm --filter @phon/app exec jest test/router/push-registration.test.tsx`.

### 2. An early token event queued while initial `register()` awaits permissions can overwrite a newer rotated token — LOW

- **Location:** `apps/app/src/push.ts:82,112-121`
- **Attribution:** introduced. `git show 5d71fdf:apps/app/src/push.ts | grep -n -A12 'export function keepRegisteredForPush'` shows `$BASE` never passed `given` tokens or queued them behind an initial `register()`, and `git log --oneline --reverse -S'given ??' 5d71fdf..HEAD -- apps/app/src/push.ts` prints `f990f70 phon#73 Register for push once per device token, not on every token event`.
- **Real-world trigger:** An `onDevicePushToken` event fires while the initial `register()` call is still awaiting channels or permissions (for example, `expo-notifications` auto-registration on a warm launch, or Android FCM delivering `onNewToken` while the `POST_NOTIFICATIONS` permission dialog is displayed), and the phone's push token also rotates from `device-1` to `device-2` before initial `register()` invokes `getDevicePushTokenAsync()`. Because token rotation inside that narrow window is rare in practice, consequence times attainability is LOW (follow-up, not a merge blocker).

**Evidence**

```ts
    const devicePushToken = given ?? (await Notifications.getDevicePushTokenAsync())
    if (isRegistered(devicePushToken)) return null
```
```ts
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
```

**Failure mode** — Proved by `docs/reviews/phon-73/repro/a2-early-event-stale-overwrite.test.tsx` (fails on HEAD):

- Initial `register()` (`given = undefined`) is at queue position 1, awaiting `requestPermissionsAsync()`.
- An early `onDevicePushToken('device-1')` arrives and is queued at position 2 carrying `given = device-1`.
- The phone's token rotates to `device-2` before the permission prompt resolves. Position 1 calls `getDevicePushTokenAsync()`, gets `device-2`, registers `ExponentPushToken[device-2]`, and sets `registered = device-2` (native also emits `device-2` at position 3).
- Position 2 then runs with the older `device-1`: `isRegistered(device-1)` is `false` (since `registered` is `device-2`), so it registers the superseded `ExponentPushToken[device-1]` via `POST /devices`, overwrites `pushToken.remember()` with `ExponentPushToken[device-1]`, and overwrites `registered` back to `device-1`. If position 3 then hits a transient Expo failure (503), `registeredPushToken()` stays stuck on stale `ExponentPushToken[device-1]`. On HEAD the repro receives `['ExponentPushToken[device-2]', 'ExponentPushToken[device-1]']` instead of `['ExponentPushToken[device-2]']`.

**Recommended fix** — Assign each queued registration a monotonic sequence number `queuedAt = ++seq`, snapshot `const fetchedAfter = seq` right before invoking `Notifications.getDevicePushTokenAsync()` in a `fetchDeviceToken` helper, advance `supersedeBefore = Math.max(supersedeBefore, fetchedAfter)` once `getDevicePushTokenAsync()` resolves, and skip any queued `given` event with `queuedAt <= supersedeBefore`. (Shown below against HEAD; when applied after finding 1, pass `fetchDeviceToken` alongside finding 1's `isStopped` parameter and combine the `if (stopped || ...)` check in `queue.then`.)

```diff
--- a/apps/app/src/push.ts
+++ b/apps/app/src/push.ts
@@ -53,6 +53,7 @@ export function registeredPushToken(): Promise<string | null> {
  */
 async function registerForPush(
   isRegistered: (deviceToken: Notifications.DevicePushToken) => boolean,
+  fetchDeviceToken: () => Promise<Notifications.DevicePushToken>,
   given?: Notifications.DevicePushToken,
 ): Promise<Notifications.DevicePushToken | null> {
   try {
@@ -79,7 +80,7 @@ async function registerForPush(
     // Asking the phone for its token makes it send the token event too, so the event's own token
     // is passed on rather than asked for again (the library's `PushTokenListener` warns of the
     // loop).
-    const devicePushToken = given ?? (await Notifications.getDevicePushTokenAsync())
+    const devicePushToken = given ?? (await fetchDeviceToken())
     if (isRegistered(devicePushToken)) return null
     const token = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })
     await pushToken.remember(token.data)
@@ -103,16 +104,25 @@ async function registerForPush(
  */
 export function keepRegisteredForPush(): () => void {
   let registered: Notifications.DevicePushToken | null = null
+  let seq = 0
+  let supersedeBefore = 0
   // The library builds the event's token and the phone's answer as objects with their keys in
   // different orders, so they are compared field by field.
   const isRegistered = (deviceToken: Notifications.DevicePushToken) =>
     registered !== null &&
     deviceToken.type === registered.type &&
     deviceToken.data === registered.data
+  const fetchDeviceToken = async () => {
+    const fetchedAfter = seq
+    const deviceToken = await Notifications.getDevicePushTokenAsync()
+    supersedeBefore = Math.max(supersedeBefore, fetchedAfter)
+    return deviceToken
+  }
   let queue: Promise<void> = Promise.resolve()
   const register = (given?: Notifications.DevicePushToken) => {
+    const queuedAt = ++seq
     queue = queue.then(async () => {
-      const done = await registerForPush(isRegistered, given)
+      if (given !== undefined && queuedAt <= supersedeBefore) return
+      const done = await registerForPush(isRegistered, fetchDeviceToken, given)
       if (done !== null) registered = done
     })
   }
```

**Remediation brief**

- **Design intent:** `keepRegisteredForPush()` promises that "the token kept and sent last is the newest" (`apps/app/src/push.ts:98-99`). Any listener event queued _before_ `Notifications.getDevicePushTokenAsync()` is even called is strictly older than the live token that call returns from the OS; skipping those superseded events once `getDevicePushTokenAsync()` resolves prevents an older event from clobbering a newer live token while preserving every event emitted during or after the native call.
- **Full surface:** `apps/app/src/push.ts:54-125` and a regression test in `apps/app/test/router/push-registration.test.tsx`. No other file calls `registerForPush` or constructs the queue. If finding 1 is applied first, pass both `isStopped` and `fetchDeviceToken` into `registerForPush` and check `if (stopped || (given !== undefined && queuedAt <= supersedeBefore)) return` at the start of `queue.then`.
- **Must preserve:**
  - Retrying a failed initial registration via the follow-up token event (`apps/app/test/router/push-registration.test.tsx`, test 2): because `fetchedAfter = seq` is captured _before_ `await Notifications.getDevicePushTokenAsync()`, the follow-up event emitted when `getDevicePushTokenAsync()` resolves (even if emitted synchronously in a mock) always gets `queuedAt > fetchedAfter` and is never discarded.
  - A token rotation arriving _while_ `getDevicePushTokenAsync()` or `getExpoPushTokenAsync()` is in flight (`apps/app/test/router/push-registration.test.tsx`, test 4) gets `queuedAt > fetchedAfter` and still registers in order.
  - Failure of the fix itself: if `Notifications.getDevicePushTokenAsync()` rejects, `supersedeBefore` is not advanced, so any queued listener event (`device-1`) is preserved and can still register the phone.
  - All 6 tests in `apps/app/test/router/push-registration.test.tsx` and the full `pnpm --filter @phon/app test` suite stay green.
- **Do not touch:** `apps/app/src/push-token.ts`, `apps/app/test/router/fakes.ts`, and `isRegistered`'s field-by-field comparison (`apps/app/src/push.ts:108-111`, held under A4 and A5).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-73/repro/jest.config.cjs a2-early-event-stale-overwrite.test.tsx --no-cache` fails on HEAD (receives `['ExponentPushToken[device-2]', 'ExponentPushToken[device-1]']` and leaves `registeredPushToken()` on `device-1`) and must exit 0 (1/1 passed) after the fix, alongside `pnpm --filter @phon/app exec jest test/router/push-registration.test.tsx`.

## Reviewed and Dismissed

- held: A3, failure paths on `apps/app/src/push.ts` (initial `getDevicePushTokenAsync()` rejection, consecutive Expo 503s, `POST /devices` 503s, `SecureStore.setItemAsync` failure). Queue stays healthy with no unhandled rejections, stops without looping on repeated failures, recovers on the next token event, and still sends `POST /devices` when Keychain write fails.
- held: A4, burst and round-trip rotation (`device-1 -> device-2 -> device-2 -> device-3 -> device-1`). Duplicate consecutive `device-2` is skipped, rotating back to previously-registered `device-1` re-registers `device-1`, and `registeredPushToken()` ends on `ExponentPushToken[device-1]`.
- held: A5, Android platform (`Platform.OS = 'android'` on both `react-native` and `expo`). Calls native once, sends `type: 'fcm'` to Expo, creates the two Android notification channels, registers `device-1` once, and registers rotated `device-2` once.
- held: A6, edge inputs (denied permission, missing `easProjectId`, empty `""` device token rejected 400 by Expo). Denied permission and missing `projectId` make zero native and zero network calls; empty token is caught cleanly and a subsequent valid token registers.
- held: A7, warm-launch `DevicePushTokenAutoRegistration` resolving before `getPermissionsAsync()` finishes (`permissionDelayMs = 20`). Auto-registration and `keepRegisteredForPush` each issue one native call (2 total), and `push.ts` sends 1 Expo request and 1 `POST /devices` with no loop, satisfying `phon#73` Done-when #1's `POST /devices` bound.
- held: A8, caller and mock contract (`apps/app/src/push.ts`, `apps/app/app/_layout.tsx:81`, `apps/app/app/settings.tsx:156`, `apps/app/test/router/fakes.ts:51-52`). `registerForPush` has zero remaining external callers across the repository and `pnpm typecheck` passes across all 3 packages.
- held: A9, `tests-can-go-red` and test isolation for `apps/app/test/router/push-registration.test.tsx`. All 6 new tests fail against `$BASE`'s `apps/app/src/push.ts` (hitting the 25-call loop), and standalone `-t` runs of test 1 and test 6 pass.
- held: A10, repository rules and comment accuracy (`public-repository.md`, `testing.md`, `comments-must-be-load-bearing`). Private terms check exits 0, commit metadata uses a GitHub noreply address, app diff contains zero em-dashes, and every comment in `apps/app/src/push.ts` and `apps/app/test/router/push-registration.test.tsx` matches installed `expo-notifications` 58.1.9.
- cleared: `apps/app/src/push.ts:108-111`, reference equality on `deviceToken.data` for `WebDevicePushToken` objects. `apps/app/app.json:6` restricts `expo.platforms` to `["ios", "android"]`, where both `PushTokenModule.swift:56` and `PushTokenModule.kt:61` emit string device tokens.
- cleared: `apps/app/test/router/fakes.ts:50-55`, concurrency and failure-path angles. The file registers static Jest module mocks (`keepRegisteredForPush: () => () => {}`) with no runtime state for `push.ts`.
- not run: live physical iPhone one-minute open check (`phon#73` Done-when #3: "On a real iPhone, one open minute shows no repeated `POST /devices`"). Neither a plain script nor Jest can execute it because it requires a physical iPhone with APNs credentials and a live Worker.

## Verdict

Two proven breaks: 1 MEDIUM (merge blocker) and 1 LOW (follow-up). Finding 1 (`stop()` leaving queued and in-flight push registrations running after session end) blocks the merge; finding 2 (an early token event queued while awaiting permissions overwriting a newer rotated token) can ship as a follow-up.

## Remediation, 2026-12-23

Scope: finding 1 only, per the fix brief (findings below MEDIUM stay out of this pass). Finding 2 (LOW) is deferred.

| Finding    | Commit                                                                                                     | Proof                                                                                                                                                                                                                                                                                                                   | Comments added | Verify verdict                                                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 (MEDIUM) | `5e712ca` phon#73 pre-PR review 2 finding 1: stop() leaves queued and in-flight push registrations running | red→green: `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-73/repro/jest.config.cjs a1-stop-cancels-in-flight-and-queued.test.tsx --no-cache` (3 failed on `564e8f8`, 3 passed after), and three new tests in `apps/app/test/router/push-registration.test.tsx` (3 failed before, 9/9 passed after) | 0              | proved by execution (MEDIUM, executed proof, preserve suites green: `pnpm --filter @phon/app test` 325 node tests and 13 Jest suites / 66 tests, `pnpm typecheck`, `pnpm lint`) |
| 2 (LOW)    | — deferred                                                                                                 | —                                                                                                                                                                                                                                                                                                                       | —              | out of scope this round                                                                                                                                                         |

The "fix itself fails" case from the brief's Must preserve (stop after `registerDevice` is already on the wire) has no new test: the fix adds no catch or fallback path there, and that request still carries the old session's bearer token, as before.

### Known regressions, deferred

None.

## Approach decisions

- Ending a session's push registration: a per-session `stopped` flag set by the stop that `keepRegisteredForPush` returns, checked before queueing, at the start of each queued task, and after every `await` in `registerForPush` before the next native call, store write or request. This is the recorded fix from the brief. It cancels cooperatively and leaves the phone-wide kept token in place for sign-out.
- Regression tests reuse the existing harness in `push-registration.test.tsx` (real `src/push`, real `src/api/client`, real expo-notifications JS). They extend it with a 401 counter, Expo answers held on a promise, and a held permission prompt, and add no second harness.
