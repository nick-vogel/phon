# Pre-PR review: phon#47 GlitchTip crash reports (adversarial)

**Branch:** `phon-47-glitchtip-crash-reports` vs `origin/main` (merge-base `1e19002`, Merge pull request #60 from nick-vogel/phon-54-rollback-workflow)
**Reviewed at:** HEAD `cf18612` (phon#47 pre-PR review 1) + 0 files with uncommitted changes, 15 files total, +877 / −5
**Reviewed against:** phon#47 (its "What to build" and acceptance criteria), `AGENTS.md`, `.claude/rules/public-repository.md`, and the global rules in `~/.claude/rules/`
**Date:** 2026-12-07
**Reviewer:** Claude Fable 5.2 (high), adversarial pass

## What was verified and how

| Check                                                                                                                    | Method                                                                                                                                       | Result                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup: private terms                                                                                                     | `pnpm check:private --range origin/main..HEAD`                                                                                               | exit 0                                                                                                                                                |
| Setup: types                                                                                                             | `pnpm --filter @phon/app typecheck`                                                                                                          | pass                                                                                                                                                  |
| Setup: the app's suite on HEAD                                                                                           | `pnpm --filter @phon/app test`                                                                                                               | 420 node tests pass, 32 Jest suites and 61 tests pass                                                                                                 |
| Setup: the release bundle builds with the new Metro config and the `.ts` import in `app/+native-intent.ts`               | `expo export:embed --platform ios --dev false` into a temp folder                                                                            | exit 0, 4998 sources, both new modules in the map                                                                                                     |
| A1: real client calls (`setRole('4821')`, `searchGifs("it's Jamie's (birthday) cake!")`) fail and are reported           | Jest, real `src/api/client` and real SDK, report read from the request it sent                                                               | held: `/people/:id/role answered 500` and `/gifs could not be reached: … https://phon.example/gifs`                                                   |
| A2: a crash whose `Error.message` is a number                                                                            | Jest, `Object.defineProperty(error, 'message', { value: 503 })`                                                                              | held: one report sent                                                                                                                                 |
| A3: a DSN pasted with a leading space, a trailing newline, quotes, or as the word `undefined`                            | Jest, `startCrashReporting()` on each                                                                                                        | held: none throws; three start a client that sends nothing, the trailing newline still reports                                                        |
| A4: a module the root layout imports throws while it loads                                                               | Jest through `startApp()`, `src/push` mocked to throw, plus the order of `require` calls in the release bundle                               | **broke**: finding 1                                                                                                                                  |
| A5: the drill link in 12 spellings, cold and warm, with the variable unset, `on`, `ON`, `true`, `1`                      | plain `node` script on `app/+native-intent.ts`, 120 rows                                                                                     | held: only `on` crashes, on `crash-drill` with any scheme, slashes, query or fragment; every other row passes the link through                        |
| A6: which platform builds of each profile carry the drill                                                                | `node` with the EAS CLI's own reader (`@expo/eas-json`, eas-cli 27.11.0)                                                                     | **broke**: finding 2                                                                                                                                  |
| A7: the `preview` and `production` profiles name no `environment`, so do they load the EAS environments the README names | the same reader, with the rule eas-cli 27.11.0 applies when a profile names none (`build/build/evaluateConfigWithEnvVarsAsync.js`)           | held: `preview` resolves `preview`, `production` (distribution `store`) resolves `production`                                                         |
| A8: the plugin writes `defaults.url=https://sentry.io/` into `sentry.properties`, so do the source maps go to sentry.io  | `getSentryProperties(undefined)` from the plugin, then `sentry-cli info` (3.8.0, the version the SDK resolves) with and without `SENTRY_URL` | held: `Sentry Server: https://glitchtip.example` with the variable, `https://sentry.io` without                                                       |
| A9: the debug ID through the release bundle, Hermes and the composed map                                                 | `export:embed`, then `sentry-cli` 3.8.0 in its Xcode wrap mode around `hermesc` and `compose-source-maps.js`                                 | held: the bundle, the packager map and the final map all carry `6e8099bf-…`. A plain `compose-source-maps.js` drops it; the CLI's wrap copies it back |
| A10: crash reporting started twice                                                                                       | Jest, two `startCrashReporting()` calls, one crash                                                                                           | held: one report, scrubbed                                                                                                                            |
| A11: an error whose `cause` chain names a person and a search                                                            | Jest, three linked errors                                                                                                                    | held: `["the screen could not load","/gifs answered 500","/people/:id/role answered 500"]`                                                            |
| A12: a fatal error through React Native's global handler, the path the drill takes, with a user set                      | Jest, `ErrorUtils.getGlobalHandler()(error, true)`                                                                                           | held: one report, `level: fatal`, `handled: false`, no user, `/people/:id/role answered 500`                                                          |
| Fix check for finding 1                                                                                                  | the repro with crash reporting started from an earlier import; `biome check --write` on the layout with the new first import                 | the repro goes green; Biome leaves the import first                                                                                                   |
| Fix check for finding 2                                                                                                  | the same reader on a copy of `eas.json` with the variable under `ios.env`                                                                    | iOS carries both variables, Android carries only the API address                                                                                      |

**Overall:** The scrub held against every input a real source can produce: the app's own client errors, linked errors, the fatal handler, and a second start. The upload wiring held too: the EAS variables win over the properties file the plugin writes, and the debug ID survives Hermes. Two things broke, both LOW: a crash while the root layout loads its imports happens before crash reporting starts, and an Android build of the `preview-simulator` profile is a phone build with the crash drill on. Neither blocks the pull request.

## Confirmed Issues

### 1. A crash while the root layout loads its imports happens before crash reporting starts — LOW

- **Location:** `apps/app/app/_layout.tsx:9` (the import) and `apps/app/app/_layout.tsx:19` (the call)
- **Attribution:** introduced. `git show 1e19002:apps/app/app/_layout.tsx | grep -n startCrashReporting` prints nothing, and `git log --oneline --reverse -S'startCrashReporting()' 1e19002..HEAD -- apps/app/app/_layout.tsx` prints `977bd93 phon#47 Report app crashes to GlitchTip through the Sentry React Native SDK`.
- **Real-world trigger:** none known today. No module the root layout imports is known to throw while it loads, and a build that threw there on every phone would be caught the first time anyone opened it. LOW, capped for no user path. Upgrade to MEDIUM if a module in the root layout's import graph can throw at load on some phones only (a platform API missing on an old OS version, a native module absent on one platform). Check with `git grep -n "throw " -- apps/app/src` for a throw at module scope, outside every function.

**Evidence**

```ts
import { loadSession, useSession } from '../src/api/session'
import { startCrashReporting } from '../src/crash-reporting'
import { loadOversightNotice, useOversightNotice } from '../src/oversight-notice'
import { keepRegisteredForPush } from '../src/push'
…
import { loadUrgentSetup, useUrgentSetup } from '../src/urgent-setup'

startCrashReporting()
```

**Failure mode** — Imports are evaluated before the importing module's own code, in order. A throw while any of the seventeen imports loads stops the app before line 19 runs, so no client exists and nothing reports the crash. The native SDK does not catch it either: it starts from the same `Sentry.init` call. The release bundle keeps the order: in the output of `expo export:embed --platform ios --dev false --minify false`, the root layout's module holds eighteen `require(_dependencyMap[n])` lines and then `(0, _srcCrashReporting.startCrashReporting)();`. The preserved repro makes `src/push` throw while it loads and reads whether crash reporting had started by then: `Expected: true, Received: false`.

**Recommended fix** — Start crash reporting from the root layout's first import, so it runs before any other import loads.

New file `apps/app/src/start-crash-reporting.ts`:

```ts
import { startCrashReporting } from './crash-reporting'

startCrashReporting()
```

`apps/app/app/_layout.tsx`:

```diff
+import '../src/start-crash-reporting'
 import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
 …
 import { loadSession, useSession } from '../src/api/session'
-import { startCrashReporting } from '../src/crash-reporting'
 import { loadOversightNotice, useOversightNotice } from '../src/oversight-notice'
 …
 import { loadUrgentSetup, useUrgentSetup } from '../src/urgent-setup'
 
-startCrashReporting()
-
 // The launch screen stays up until the layout below has something to show, so the app opens on it
```

Land the repro as `apps/app/test/router/crash-reporting-start.test.tsx`, with its three import paths pointed at `./start-app`, `../../src/crash-reporting` and `../../src/push`.

**Remediation brief**

- **Design intent:** Crash reporting starts once, when the root layout's module loads, and only in a build that carries `EXPO_PUBLIC_GLITCHTIP_DSN`. Everything that runs after the start is covered by the SDK's fatal error handler. The fix moves the start to the earliest point the app's own code reaches, and changes nothing about what a report carries. A side-effect import is the only way to run code before a module's other imports: a call in the module body always runs after all of them.
- **Full surface:** `apps/app/app/_layout.tsx:1` (the new first import), `apps/app/app/_layout.tsx:9` (the import to remove), `apps/app/app/_layout.tsx:19-20` (the call and its blank line to remove), the new `apps/app/src/start-crash-reporting.ts`, and the new test. `git grep -n startCrashReporting -- apps/app` finds no other caller outside `apps/app/test/router/crash-reporting.test.tsx`.
- **Must preserve:**
  - `startCrashReporting` stays exported from `apps/app/src/crash-reporting.ts` with its unset and empty DSN guard: `apps/app/test/router/crash-reporting.test.tsx` calls it directly in every test.
  - The start still runs exactly once per launch and still before `SplashScreen.preventAutoHideAsync()`, as it does today.
  - Every router test runs with no DSN, so the start does nothing there. Keep it that way: a router test that sets a DSN and then starts the app hangs, because `renderRouter` turns fake timers on and the SDK, outside Hermes, swaps the global `Promise` for a polyfill that settles through `setImmediate` (8.28.1, `patchGlobalPromise`). That is why the repro spies on `startCrashReporting` instead of starting the SDK.
  - The import stays first. `biome check --write` leaves a side-effect import where it is (checked on the fixed file through `--stdin-file-path`), so `pnpm lint` passes with it there.
  - The failure of the fix itself: if `startCrashReporting()` throws, the app now stops one step earlier than today, with the same result, since the call already sits at module scope. A malformed DSN does not throw in JavaScript (A3).
- **Do not touch:** the scrub in `apps/app/src/crash-reporting.ts`, which held under A1, A2, A10, A11 and A12, and `app/+native-intent.ts`, which loads after the root layout.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-47/repro/jest.config.cjs a4-crash` fails now with `Expected: true, Received: false` and must pass after. The preserved repro is `docs/reviews/phon-47/repro/a4-crash-while-loading.test.tsx`. It was seen green with crash reporting started from an earlier import of the layout.

### 2. An Android build of the `preview-simulator` profile is a phone build with the crash drill on — LOW

- **Location:** `apps/app/eas.json:9-17`, and the test that states the rule at `apps/app/test/release-config.test.ts:57-64`
- **Attribution:** introduced. `git show 1e19002:apps/app/eas.json | grep -n "CRASH_DRILL\|preview-simulator"` prints nothing, and `git log --oneline --reverse -S'EXPO_PUBLIC_CRASH_DRILL' 1e19002..HEAD -- apps/app/eas.json` prints `977bd93 phon#47 Report app crashes to GlitchTip through the Sentry React Native SDK`.
- **Real-world trigger:** the maintainer runs `eas build --profile preview-simulator` with `--platform android` or `--platform all`. Only the maintainer can make that build, and a member meets it only if its install link is shared. LOW, capped for no user path.

**Evidence**

```json
"preview-simulator": {
  "distribution": "internal",
  "environment": "preview",
  "ios": { "simulator": true },
  "env": {
    "EXPO_PUBLIC_PHON_API_URL": "https://api.phon.chat",
    "EXPO_PUBLIC_CRASH_DRILL": "on"
  }
},
```

**Failure mode** — `simulator` sits under `ios`, and the drill variable sits in the profile's common `env`, which both platforms read. EAS resolves the profile for Android as an internal distribution build with the drill on and no Simulator limit: an APK that installs on any phone and crashes on `phon://crash-drill`. `src/crash-drill.ts:7-9` says no one can crash a member's app with a link, the README says the profile makes a build for the iOS Simulator, and the test named "turns the crash drill on in the Simulator build of the preview only" passes, because it reads only the common `env` and `ios.simulator`. The repro prints `preview-simulator android: drill on, simulator false, distribution internal` and exits 1.

**Recommended fix** — Put the drill variable in the profile's `ios.env`, which only the iOS build reads, and make the test resolve each platform's variables the way EAS does.

`apps/app/eas.json`:

```diff
     "preview-simulator": {
       "distribution": "internal",
       "environment": "preview",
-      "ios": { "simulator": true },
-      "env": {
-        "EXPO_PUBLIC_PHON_API_URL": "https://api.phon.chat",
-        "EXPO_PUBLIC_CRASH_DRILL": "on"
-      }
+      "ios": { "simulator": true, "env": { "EXPO_PUBLIC_CRASH_DRILL": "on" } },
+      "env": { "EXPO_PUBLIC_PHON_API_URL": "https://api.phon.chat" }
     },
```

`apps/app/test/release-config.test.ts`:

```diff
-  it('turns the crash drill on in the Simulator build of the preview only', () => {
+  it('turns the crash drill on in the iOS Simulator build of the preview only', () => {
     const eas = appFile('eas.json')
-    const drilling = Object.entries<{ env?: Record<string, string> }>(eas.build)
-      .filter(([, config]) => config.env?.EXPO_PUBLIC_CRASH_DRILL === 'on')
-      .map(([profile]) => profile)
-    assert.deepEqual(drilling, ['preview-simulator'])
+    type Variables = { env?: Record<string, string> }
+    const drilling = Object.entries<Variables & { ios?: Variables; android?: Variables }>(
+      eas.build,
+    ).flatMap(([profile, config]) =>
+      (['ios', 'android'] as const)
+        .filter(
+          (platform) =>
+            ({ ...config.env, ...config[platform]?.env }).EXPO_PUBLIC_CRASH_DRILL === 'on',
+        )
+        .map((platform) => `${profile} ${platform}`),
+    )
+    assert.deepEqual(drilling, ['preview-simulator ios'])
     assert.equal(eas.build['preview-simulator'].ios?.simulator, true)
   })
```

**Remediation brief**

- **Design intent:** Only a build that cannot reach a member's phone answers the crash drill link. The drill is a build-time variable, so the guard is which builds carry it, and the test in `release-config.test.ts` is that guard. EAS merges a profile's common `env` with the `env` under the platform it builds, and the platform's value wins. The test has to read the same merged view for each platform, or it guards only half of the builds a profile makes.
- **Full surface:** `apps/app/eas.json:12-16` and `apps/app/test/release-config.test.ts:57-64`. `git grep -n EXPO_PUBLIC_CRASH_DRILL` finds the variable in those two files, in `apps/app/src/crash-drill.ts:12` (the read, unchanged) and in `apps/app/test/native-intent.test.ts` (sets it on `process.env`, unchanged). No profile uses `extends`, so the test does not resolve it. If one ever does, the test must follow the chain.
- **Must preserve:**
  - The iOS build of `preview-simulator` keeps both variables. Checked with the EAS CLI's reader on the fixed file: iOS resolves `EXPO_PUBLIC_PHON_API_URL` and `EXPO_PUBLIC_CRASH_DRILL`, Android resolves only `EXPO_PUBLIC_PHON_API_URL`.
  - `EXPO_PUBLIC_PHON_API_URL` stays in the profile's common `env`: the test "points the preview and production builds at the production Worker" (`apps/app/test/release-config.test.ts:45-54`) reads `eas.build[profile].env`.
  - `"environment": "preview"` and `"distribution": "internal"` stay on the profile, and `ios.simulator` stays `true`, which the test's last line pins.
  - The first assertion the diff removes, that `preview-simulator` is the only profile with the drill, is kept by the new one, which lists every profile and platform pair.
- **Do not touch:** `crashDrillOn()` in `apps/app/src/crash-drill.ts`, which held under A5, and the README's crash drill paragraph, which is true once the Android build carries no drill.
- **Proof:** `node docs/reviews/phon-47/repro/a6-drill-profile-platforms.cjs` exits 1 now with `FAIL: the crash drill is on in a build that is not for the iOS Simulator: preview-simulator android` and must print `PASS` after. It needs `eas` on the `PATH`. Then `pnpm --filter @phon/app test` must pass with the rewritten test, and the rewritten test must be seen red first against the unfixed `eas.json`, where it lists `preview-simulator android` too.

## Reviewed and Dismissed

- held: A1, real client calls with a person's ID and a typed GIF search, failing and reported. Jest with the real client and SDK: neither the ID nor the words reached the report.
- held: A2, a crash whose `Error.message` is a number. Jest: one report sent, so the scrub does not throw the report away.
- held: A3, four malformed DSNs. Jest: `startCrashReporting()` never throws.
- held: A5, 12 spellings of the drill link against five values of the variable. Plain `node` script, 120 rows: only `on` crashes, and no value but `on` changes any answer.
- held: A7, the EAS environment of the `preview` and `production` profiles. The EAS CLI's reader plus eas-cli 27.11.0's own rule: `preview` and `production`.
- held: A8, the upload address. `sentry-cli info` 3.8.0 against the properties file the plugin writes: `SENTRY_URL` wins.
- held: A9, the debug ID through Hermes. `export:embed`, `hermesc` and `compose-source-maps.js` under `sentry-cli`'s Xcode wrap: the final map carries the bundle's ID.
- held: A10, crash reporting started twice. Jest: one report per crash.
- held: A11, a three-deep `cause` chain. Jest: every linked error's text is scrubbed.
- held: A12, a fatal error through React Native's global handler. Jest: reported as fatal, scrubbed, with no user.
- held: the Jest config's wider `transformIgnorePatterns`. The app's 32 router suites pass on HEAD.
- held: the callers of `redirectSystemPath`. The node suite's link rewrite tests pass on HEAD, and A5 shows every link that is not the drill passes through unchanged.
- cleared: `node_modules/@sentry/react-native/dist/js/integrations/expoconstants.js:30-46`, the Expo constants context could carry the device's name. It copies named fields only, and `session_id` changes on every launch.
- cleared: `apps/app/src/crash-reporting.ts:44-57`, a real fetch breadcrumb could carry more than a synthetic one. The kept breadcrumb is rebuilt from the method, the status and the scrubbed URL, and the SDK always records the URL as a string.
- cleared: `apps/app/src/api/client.ts:326`, a search with a space could leave words after the query. The client encodes the query, so it holds no space.
- cleared: `apps/server/src/channel.ts:724` and `apps/server/src/roster-sync.ts:24`, an ID with no digit would stay in a path. IDs are UUIDs, which always hold the version digit, or `team-<number>` and `group-<number>`. `team-leads` names no one.
- cleared: `node_modules/@sentry/react-native/scripts/sentry-xcode-debug-files.sh`, a failed debug symbol upload to GlitchTip could fail the build. Its failure branch prints an error line and sets no exit code.
- cleared: `apps/app/app/_layout.tsx:19`, a second start from a module reload. The layout's module loads once per launch in a release build, and A10 covers two starts.
- not run: a crash in native code, or an app hang, carries only what the native SDK records and skips the scrub. It needs a phone. A plain script cannot load the React Native SDK, and Jest has no native SDK. The README says so.
- not run: the Android SDK's install ID as `contexts.device.id` on a JavaScript report, which the scrub does not remove. It needs an Android phone or the `sentry-android` sources, and `node_modules` holds neither.
- not run: fetch breadcrumbs under Expo's real `fetch`. A plain script cannot load the SDK, and under Jest the SDK left the fake `fetch` unwrapped even with Expo's `expo.builtin` mark set.
- not run: the release on a report (the app's version and build). The SDK reads it from the native app, which Jest does not have. The crash drill in a preview build covers it (acceptance criterion 4).
- not run: GlitchTip accepting the source maps and resolving a trace by debug ID. It needs the maintainer's GlitchTip and an EAS build (acceptance criteria 3 and 4).
- not run: the native half of a malformed DSN, where iOS or Android starts the native SDK with it. It needs a phone.
- not run: the EAS variables reaching the build. It needs the maintainer's EAS account.

## Verdict

Two proven breaks, both LOW, both follow-ups: crash reporting starts after the root layout's imports (finding 1), and the drill profile's Android build is a phone build with the drill on (finding 2). No MEDIUM or higher break, so nothing here blocks the merge.
