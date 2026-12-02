# Pre-PR review: phon#13 Reactions as pills under the message, and a double tap to react

**Branch:** `phon-13-reaction-pills` vs `origin/main` (merge-base `fc159baa38b75760fc02f9e923b0a0b580b160c2`, "Merge pull request #12 from nick-vogel/phon-5-send-always-visible")
**Reviewed at:** HEAD `388fafd` (phon#13 close-out fix 1: double-tap gesture callbacks are not worklets) + 0 files with uncommitted changes, 0 untracked files, 31 files total, +2946 / −17
**Delta under review:** since `8e01b29` (phon#13 pre-PR review 1), which `pre-pr-review-1.md` reviewed at `836ff86`: 1 commit, 3 files, +197 / −5 (`apps/app/test/chat-patch-worklets.test.ts` new, `patches/@kesha-antonov__react-native-chat@7.2.0.patch`, `pnpm-lock.yaml`)
**Reviewed against:** the close-out brief and report for fix 1 (the Simulator found every message hidden: Reanimated threw "Passed handlers that are not worklets ... onBegin, onActivate, onTouchesDown" from the patched `PressableBubbleRow.js`); `pre-pr-review-1.md`; the epic phon#13 and its sub-issues as recorded there; the global rules
**Date:** 2026-12-01
**Reviewer:** 1 code-review agent + verify pass

## What was verified and how

| Check                                                  | Method                                                                                                                                                           | Result                                                                                                                                                                                                                             |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed packages match the lockfile                  | `pnpm install --frozen-lockfile`; `readlink apps/app/node_modules/@kesha-antonov/react-native-chat`                                                              | "Already up to date"; the install is the `patch_hash=2bb6b8319ad1...` directory, and its `lib/Bubble/PressableBubbleRow.js` holds the 3 `"worklet"` directives                                                                     |
| Lint                                                   | `pnpm lint`                                                                                                                                                      | pass                                                                                                                                                                                                                               |
| Typecheck                                              | `pnpm typecheck`                                                                                                                                                 | pass                                                                                                                                                                                                                               |
| Tests                                                  | `pnpm test`                                                                                                                                                      | pass: app node tests 403 / 403 (the new suite 8 / 8), app Jest 44 / 44, server 39 files / 923, root 7 files / 89                                                                                                                   |
| Build                                                  | `pnpm build` (Worker dry run and the Expo export)                                                                                                                | pass                                                                                                                                                                                                                               |
| Public repository terms                                | `pnpm check:private --range origin/main..HEAD`                                                                                                                   | pass                                                                                                                                                                                                                               |
| The new test goes red without the fix                  | copy of the installed patched package with the three `"worklet";` lines deleted, the test pointed at it (scratchpad)                                             | red on exactly `useTapGesture(message-double-tap).onBegin`, `.onTouchesDown`, `.onActivate`; the close-out worker also showed it red at `8e01b29` with a real reinstall                                                            |
| The patch file is valid                                | finder agent: hunk arithmetic for all 28 hunks, each `index` line's post-image blob id against the installed file, sha256 of the patch against the lockfile hash | all consistent; `@@ -100,14 +133,87 @@` adds up; the lockfile hash is the patch's sha256                                                                                                                                           |
| What the new worklets capture                          | finder agent, compiled output                                                                                                                                    | closures `[runOnJS, measureBubble]`, `[runOnJS, holdPendingPress]`, `[runOnJS, openOnDoubleTap]`; `runOnJS` is a worklet and a plain function becomes a remote function, so `runOnJS(fn)()` is valid in react-native-worklets 0.13 |
| The test's blind spots                                 | finder agent harness of 11 mutants over the installed source; finding 1's mutant re-run here and kept as `repro/worklet-direct-call.sh`                          | a worklet that calls a JS function directly stays green (finding 1); `Gesture.Tap().onBegin`, `useAnimatedReaction` and a `withTiming` callback built outside the call are not inspected; none is used that way today              |
| Messages render, and the double tap works, on a device | not run                                                                                                                                                          | needs the Simulator; the walk Nick is running. The running Metro on 8081 may still serve the old module from its cache (Needs Further Investigation A)                                                                             |

**Overall:** The close-out fix is right and minimal: the three double-tap callbacks now carry a `"worklet"` directive, the root cause (the Worklets plugin cannot see through `useMemo`) is confirmed in the plugin's source, and every check is green. The new test is a real guard that goes red on the defect it was written for, but it checks only that a callback is a worklet, not what the worklet calls, and only for the APIs the patch uses today (finding 1, LOW). Nothing in the delta gates the PR; the gate is the Simulator walk, which must now show messages at all before it can settle round 1's open questions.

## Approach decisions

- Carried from round 1: one flag (`reactions.isEnabled`, set to `!overseeing`) gates the double tap, the in-bubble wait and the React action; a reactor is named by `authorName`; the who-reacted sheet is a transparent `Modal`; pill colours are token names in `REACTION_PILL_COLOURS`.
- The library change is one pnpm patch of the compiled `lib/` output. Round 1 said it is regenerated with `pnpm patch` / `pnpm patch-commit`, never by hand-editing. Close-out fix 1 hand-edited it, with the brief's leave, and the result is byte-identical to a regeneration: every `index` line matches the installed file's blob id, the hunk counts add up, and `pnpm install --frozen-lockfile` applies it. The rule is now: regenerate with `pnpm patch`, or hand-edit only when the `index` post-image ids, the hunk counts and the lockfile hash are each checked afterwards.
- Every callback the patch hands to a Gesture Handler hook or the UI thread is a worklet. Where the Worklets plugin cannot resolve the config statically (a config built inside `useMemo`), the callback carries an explicit `"worklet";` directive, and it reaches the JS thread through `runOnJS(fn)()`. `apps/app/test/chat-patch-worklets.test.ts` pins this by compiling each patched file with `babel-preset-expo`, the preset Metro uses, because Jest does not enforce worklets.

## Confirmed Issues

### 1. The worklet test checks only that a callback is a worklet, not what it calls, and only for the APIs the patch uses today — LOW

- **Location:** `apps/app/test/chat-patch-worklets.test.ts:101-110` (`isWorklet`), `:30-40` (`UI_THREAD_CALLS`)
- **Attribution:** introduced, `388fafd` (phon#13 close-out fix 1: double-tap gesture callbacks are not worklets). The file is new. Measured against `$LAST_REVIEWED` (`8e01b29`) as well as `$BASE`: not a known regression, the prior doc names no closure table.
- **Real-world trigger:** none today; the shipped callbacks are correct. It bites when someone edits the patch: a handler changed from `runOnJS(measureBubble)()` to `measureBubble()` throws "[Worklets] Tried to synchronously call a Remote Function" on the UI thread at the first gesture, and the test stays green, which is the same class of miss that hid every message from Jest this time. Capped at LOW: no user path on this branch. Upgrade to MEDIUM if the patch is extended, or offered upstream, before the test is broadened.

**Evidence**

```ts
function isWorklet(path: NodePath) {
  if (!path.isCallExpression() || !path.get('callee').isFunctionExpression()) return false
  let hasHash = false
  path.get('callee').traverse({
    enter: (name: NodePath) => {
      if (name.isIdentifier({ name: '__workletHash' })) hasHash = true
```
`UI_THREAD_CALLS` holds 8 names, each checked at argument 0. The Worklets plugin's own list (`reanimatedFunctionArgsToWorkletize` in the installed `react-native-worklets/plugin/index.js`) also workletizes `withTiming` and `withSpring` (arguments 2 and 3), `withDecay` (1), `withRepeat` (3), `useAnimatedReaction` (0 and 1), `useAnimatedScrollHandler`, and the `runOnRuntime*` / `scheduleOnRuntime*` calls (1), and the Gesture Handler builder methods (`Gesture.Tap().onBegin(...)`).
**Failure mode** — `sh docs/reviews/phon-13/repro/worklet-direct-call.sh` copies the installed patched package, rewrites both `runOnJS(measureBubble)();` calls in `PressableBubbleRow.js` to `measureBubble();`, points a copy of the test at it, and prints `ℹ pass 8`, `ℹ fail 0`, exit 0. At runtime that worklet's `measureBubble` is a remote function (`cloneNonWorkletFunction`, `react-native-worklets/src/memory/serializable.native.ts:173`), and calling one on the UI runtime throws (`src/memory/remoteFunctionUnpacker.native.ts:13`). The finder's harness also kept green a `useMemo`-built callback passed to `Gesture.Tap().onBegin`, to `useAnimatedReaction`, and as `withTiming`'s third argument; none of those shapes is in the patch today.
**Recommended fix**

1. In `uiThreadCallbacks`, for each callback that is a worklet, walk the inner worklet function in the compiled factory (the function assigned the `__closure`). For every call in its body whose callee is a bare identifier listed in that function's `__closure`, other than `runOnJS` and `scheduleOnRN`, resolve the same name in the component's scope with `possibleValues` and require `isWorklet` of each value. Push a failing `Callback` named `<gesture>.<key> calls <name> directly` otherwise. A call whose callee is itself `runOnJS(x)` or `scheduleOnRN(x, ...)` is allowed.
2. Replace `UI_THREAD_CALLS` with a `Map<string, number[]>` of call name to argument positions, copied from the plugin's `reanimatedFunctionArgsToWorkletize` table, and check every listed position present in the call. Add the builder method names (`onBegin`, `onStart`, `onUpdate`, `onChange`, `onEnd`, `onFinalize`, `onTouchesDown`, `onTouchesMove`, `onTouchesUp`, `onTouchesCancelled`) when called on a chain rooted at `Gesture.<X>()`.

**Remediation brief**

- **Design intent:** Gesture Handler 3 and Reanimated 4 run gesture and animation callbacks on the UI runtime and throw for any that is not a worklet; a worklet may call another worklet directly, and reaches a plain JS function only through `runOnJS(fn)()` or `scheduleOnRN(fn, ...)`. The Worklets Babel plugin converts callbacks it can find statically at the call sites in its table, and gives up at a `useMemo` call. The test compiles each `.js` file the patch touches from the installed patched package with `babel-preset-expo` (the preset Metro uses; the app has no Babel config) and reads the output, because Jest never enforces worklets. A sanity case (`:164`) proves the per-file checks are not empty.
- **Full surface:** `apps/app/test/chat-patch-worklets.test.ts:28-40` (the table and its comment, which must name Worklets and Reanimated), `:101-110` (`isWorklet` or a new closure check beside it), `:113-160` (`uiThreadCallbacks`, which collects the callbacks), `:163-174` (the sanity case should also assert the direct-call check found the double tap's `runOnJS` calls, so it cannot pass with nothing to check).
- **Must preserve:** all 8 cases green on HEAD (`pnpm --filter @phon/app test`); red on exactly the three double-tap callbacks when their `"worklet";` lines are removed (the same copy-and-point method as the repro, with `sed -i.bak '/^ *"worklet";$/d'`); the loud failures for a config Babel turns into `_objectSpread` or a helper call (`assert.ok(config.isObjectExpression(), ...)`), which keep a config the test cannot read from passing silently; `BubbleMenu.js`'s two `runOnUI` worklets, the `runOnJS: true` single tap's `onDeactivate` and `TouchableOpacity.js`'s `useAnimatedStyle` staying green.
- **Do not touch:** the patch's three `"worklet";` directives and the comment above `doubleTapConfig` (correct, see Reviewed and Dismissed); `runOnJS` in the patch (deprecated in Reanimated 4.7.1 in favour of `scheduleOnRN`, still working, and upstream's long press uses it).
- **Proof:** `sh docs/reviews/phon-13/repro/worklet-direct-call.sh` exits 0 with `ℹ fail 0` now and must exit non-zero, failing `lib/Bubble/PressableBubbleRow.js` on the double tap's `onBegin`, after the fix. Then `pnpm --filter @phon/app test` green.

### 2. Comment hygiene — LOW (aggregated)

- `apps/app/test/chat-patch-worklets.test.ts:30` — "Reanimated's calls and hooks that run their first argument on the UI thread." → "The Worklets and Reanimated calls and hooks that run their first argument on the UI thread." (`scheduleOnUI`, `runOnUISync` and `runOnUIAsync` come from react-native-worklets.)
- Carried from round 1 finding 8, unchanged: the five entries there still apply at the same lines (the patch entry at `patches/@kesha-antonov__react-native-chat@7.2.0.patch:103-104` did not move).

## Needs Further Investigation

### A. The fix on a device — confirm in the Simulator walk, after restarting Metro with a cleared cache

The test proves the compiled output; only the Simulator proves Reanimated accepts it. The close-out install moved `node_modules/@kesha-antonov/react-native-chat` to the `patch_hash=2bb6b8319ad1...` directory, and the Metro already running on 8081 may still serve the old module from its transform cache. **Confirm:** restart Metro with `--clear`, open a channel with reactions on, and check that messages render, a double tap opens the reaction bar, and a long press still opens bar and menu. **If messages are still hidden:** read the red box's handler names; any not in the three fixed here is a coverage gap in finding 1's test as well.

### B. Round 1's A, B and C are still open

The walk that was to settle them stopped at the hidden messages. Each stands as written in `pre-pr-review-1.md`: A, VoiceOver and the grouped message hiding its links (MEDIUM if confirmed); B, double-tap ordering between the bubble gesture and the photo button; C, the who-reacted sheet's card edge in light mode.

## Reviewed and Dismissed

- The fix itself — three `"worklet";` directives, the smallest change; the closures capture only `runOnJS` and the one JS function each, and the root-cause comment above `doubleTapConfig` matches the plugin (`findReferencedWorklet` follows an identifier to an object literal, including the React Compiler's `t7 = {...}`, and stops at a `useMemo` call).
- The hand-edited patch — `index` post-image ids match all 11 installed files, the hunk counts add up, the lockfile hash is the patch's sha256, and the frozen install applies it. See Approach decisions.
- `event_1.absoluteX` — `TapHandlerData` carries `absoluteX` and `absoluteY` in Gesture Handler 3.3.0, and the long press reads the same field.
- The test reads the installed package, not the patch — CI and every full-check run install with `--frozen-lockfile` first, and the lockfile hash is the patch's sha256, so a patch edit without an install fails the lockfile check before the test runs.
- The test reports a conditional `undefined` callback or a `useCallback`-built worklet as a non-worklet — both fail loudly, never silently, and neither shape is in the patch.
- The test's `$[n]` branch returning nothing — the React Compiler's cache only holds a value another write in the same function made, and those writes are checked.

## Minor / nits

- `apps/app/test/chat-patch-worklets.test.ts:164` — "finds the patched files and the double tap" says what it does, not the rule: "the per-file checks find the patched files and the double-tap and long-press callbacks, so none passes empty".
- `:129` — "A visitor named for the node type reads to Biome as a React component" was not reproduced; `biome check` is clean either way.
- `:42` — the `biome-ignore` reason says the package has no types; `@types/babel__traverse` exists but is not an app dependency, and `createRequire` returns `any` regardless.
- A `useMemo` factory with a block body and no `return` yields no values to check; only an `undefined` config does that, which is harmless.

## Test quality

Tests added in the delta: 8 node cases in 1 file (`apps/app/test/chat-patch-worklets.test.ts`). Red against `$LAST_REVIEWED` (`8e01b29`, real reinstall by the close-out worker, and an in-memory mutant here): 1, the `PressableBubbleRow.js` case, on exactly the three handlers the Simulator named. Green there: the sanity case (a guard that the checks are not empty) and the 6 other per-file cases (the same rule over files with no defect). Against `$BASE` (`fc159ba`) the whole file is red by construction, because the patch file does not exist there. Tautology shapes found: 0; the test reads the real plugin's output, with nothing mocked. To strengthen: finding 1.

Round 1's test-quality items are untouched: the `deepEqual` pin in `apps/app/test/reaction-pill-colours.test.ts:43-51`, the registry identity check, and the two multi-rule cases.

## Prior-review closure

Round 1 confirmed 8 findings, all LOW: fully fixed 0, partially fixed 0, untouched 8. The delta claims none of them, and no remediation ran. Their briefs in `pre-pr-review-1.md` still hold, with one line shift: finding 4's patch line `:250` is now `:258`, after the 8 lines this fix added above it. No prior finding was MEDIUM or higher, and the prior doc has no closure table or deferred list.

Round 1 missed a CRITICAL: `6e9c0c9` (phon#15 A double tap on a bubble opens the reaction bar) built the double-tap config in `useMemo`, which hid every message on a device. Round 1 could not see it: Jest does not enforce worklets, and the device checks were recorded as not run. The new test closes that class for the shapes in finding 1's limits.

## Before opening the PR

- **CI readiness:** lint, typecheck, test, build and `check:private` all green at `388fafd`, plus this doc and its repro.
- **Commit hygiene:** nothing uncommitted besides this review's doc and `repro/`. Nothing pushed.
- **Likely reviewer asks:** the Simulator walk result (A above, then round 1's A, B and C); why the server changed (round 1); whether the patch is ready to offer upstream (round 1 finding 4, and finding 1 here).

## Verdict

Ready to open the PR with follow-ups, gated on the Simulator walk: no confirmed finding in the delta is above LOW, and round 1's eight LOWs stay as round 1 placed them (3 and 4 follow-up tickets, the rest fix in branch or ticket). The gate before the PR opens is the walk, with Metro restarted on a cleared cache: messages render and the double tap works (A), then round 1's VoiceOver, ordering and sheet-edge questions (B). Finding 1 can be fixed in this branch or ticketed; it should land before the patch grows or goes upstream. The round shrank from 8 findings to 2, and both are about the guard, not the shipped code.
