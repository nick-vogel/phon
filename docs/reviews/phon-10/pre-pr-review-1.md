# Pre-PR review: phon#10 one helper for the app's module-level stores

**Branch:** `phon-10-shared-store` vs `origin/main` (merge-base `f8b85707dcc72c6ab51cc785c046eeba63cfdb57`, Merge pull request #175 from nick-vogel/phon-163-app-tests-2)
**Reviewed at:** HEAD `72d5a24c61b03f6a11ea0922707969600f4d16fd` (phon#10 follow the session while a sign-out runs) + 0 files with uncommitted changes, 0 untracked, 11 files total, +185 / −134
**Reviewed against:** phon#10, `.claude/rules/`, the global review rules, and phon-160's pre-PR review 1 finding 2 (the same hook, deferred there). No brief and no plan docs found.
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents (Claude Opus 5.6) + verify pass, `--fresh`

## What was verified and how

Every change to the source ran in scratch worktrees outside the repository, now removed.

| Check                                        | Method                                                                                                          | Result                                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Types                                        | `pnpm --filter ./apps/app typecheck`                                                                            | Pass                                                                                          |
| Lint                                         | `pnpm lint`                                                                                                     | Pass, 455 files                                                                               |
| Private terms                                | `pnpm check:private`, and with `--range origin/main..HEAD`                                                      | Pass                                                                                          |
| App Node tests                               | `node --test 'test/*.test.ts'` in `apps/app`                                                                    | 332 pass                                                                                      |
| Router tests                                 | `pnpm exec jest` in `apps/app`                                                                                  | 180 pass in 20 suites                                                                         |
| Each store against its base version          | Line by line: the notify order, equal values, the async timing, the snapshot's identity, exports, import cycles | Behaviour kept, except the session change the second commit names                             |
| New tests at the base                        | Run in a worktree at the merge-base, `store.test.ts` against a stub that never notifies                         | 4 red, 3 green (see Test quality)                                                             |
| New tests against broken source              | One change at a time, each against both full suites                                                             | Each new test goes red when its rule breaks. Four breaks passed every test (see Test quality) |
| Settings while the phone deletes the session | Router probe with the delete held, on HEAD and with the base `sign-out.ts`                                      | Same on both: Settings does not render again                                                  |
| phon-160's sign-out repro                    | Its own config, at HEAD and with finding 2's fix                                                                | HEAD: 1 of 3 fails. With the fix: 3 pass                                                      |
| Other packages, build, device                | Not run. The branch changes `apps/app` only, and no check here covers a Simulator or a real phone               | Not run                                                                                       |

**Overall:** The helper is small and correct, and all four stores the issue names use it, with session, update-required and sign-out as well. No existing test was edited. Nothing here blocks the PR. The two LOW findings are a gap in one test and the half of an earlier sign-out finding that is still open.

## Approach decisions

- **A module that depends on the session subscribes to it and drops its own state**, as `apps/app/src/oversight-notice.ts:20` and `apps/app/src/api/client.ts:147` do. phon-160's review 1 finding 2 recorded this for `sign-out.ts`. Finding 2 below keeps to it, in place of the `useSession` read in `72d5a24`.
- **The helper always notifies, and each store decides when to call `set`.** The guards stay in the callers.

## Confirmed Issues

### 1. No test notices if the app stops following the appearance choice — LOW

- **Location:** `apps/app/test/router/auth-routing.test.tsx:195-211`, for `apps/app/src/theme/appearance.ts:57-59`
- **Attribution:** pre-existing, untouched. No test at the merge-base names `setAppearance` or `useAppearance` (`git grep -nE "setAppearance|useAppearance" f8b8570 -- apps/app/test` finds nothing). The branch rebuilds the hook and adds the first test that changes the choice, which leaves this half open.
- **Real-world trigger:** none today, since the code is right. Capped at LOW: it is a gap in what the tests hold.

**Evidence**

```ts
await choose(2)
await choose(0)

const styles = setStyle.mock.calls.flat()
setStyle.mockRestore()

expect(styles).toEqual(['dark', 'auto'])
```

**Failure mode:** With `useAppearance` returning `state.get()` and no subscription, a person who picks Dark would see the control stay on System and the screens stay light. All 180 router tests still pass. The test below goes red under that change (`selected` is `[0, 0]`) and is green on HEAD.

**Recommended fix**

```diff
@@ -201,11 +201,15 @@
     fireEvent(control, 'change', { nativeEvent: { selectedSegmentIndex } })
   setStyle.mockClear()
 
+  const shown = () => screen.getByTestId('appearance').props.selection
+
   await choose(2)
+  const selected = [shown()]
   await choose(0)
+  selected.push(shown())
 
   const styles = setStyle.mock.calls.flat()
   setStyle.mockRestore()
 
-  expect(styles).toEqual(['dark', 'auto'])
+  expect({ styles, selected }).toEqual({ styles: ['dark', 'auto'], selected: [2, 0] })
```

Widen the test's name to match, for example "a choice of Dark in Settings shows there and sets the app's own style, and System gives it back to the phone".

**Remediation brief**

- **Design intent:** the appearance store holds the member's choice. `set` in `appearance.ts` sets the phone's interface style, then the store. Settings, the root layout and `useTheme` follow the store through `useAppearance`, so a choice shows at once.
- **Full surface:** `apps/app/test/router/auth-routing.test.tsx:195-211` only. The hook's readers are `apps/app/app/settings.tsx:32`, `apps/app/app/_layout.tsx:44` and `apps/app/src/theme/use-theme.ts:14`.
- **Must preserve:** the `styles` half of the assertion, which goes red when `set` no longer calls `Appearance.setColorScheme`. The comment above the test stays true.
- **Do not touch:** `apps/app/src/theme/appearance.ts`. Its order, the style before the store, is right.
- **Proof:** change `return useStore(state)` to `return state.get()` at `apps/app/src/theme/appearance.ts:58`, run `pnpm --filter @phon/app exec jest test/router/auth-routing.test.tsx` and see the test fail. Restore the line and see it pass.

### 2. A sign-out left running still marks the next session with the same token as signing out — LOW

- **Location:** `apps/app/src/sign-out.ts:12` and `:27-31`, `apps/app/test/router/slow-network.test.tsx:531-532`
- **Attribution:** pre-existing, untouched. The base module also cleared `signingOut` only when its own request ended (`git show f8b8570:apps/app/src/sign-out.ts`). phon-160's review 1 finding 2 recorded two failures. `72d5a24` closes the first, a mounted hook that misses a session change. This is the second.
- **Real-world trigger:** none on a phone. A session token holds 32 random bytes (`apps/server/src/session.ts:17-20`), so a new sign-in never gets the old one. It happens in router tests, which reuse `test-session`. LOW even though it touches sign-out, because no user, operator or deploy path reaches it.

**Evidence**

```ts
const signingOut = store<string | null>(null)
...
export function useSigningOut(): boolean {
  const { token } = useSession()
  const leaving = useStore(signingOut)
  return leaving !== null && leaving === token
}
```

**Failure mode:** A test ends with `POST /me/sign-out` held. `reset.ts` clears the session, but `signingOut` keeps `test-session`. The next test in that file signs in with the same token and finds the Sign out row busy and disabled, so one failing test can break later ones. The repro in `docs/reviews/phon-160/repro/` fails on HEAD for this. The branch's new test works around it by answering its request before it asserts.

**Recommended fix:** the approach phon-160 recorded, on the new helper.

```diff
--- a/apps/app/src/sign-out.ts
+++ b/apps/app/src/sign-out.ts
@@ -1,5 +1,5 @@
 import { signOut } from './api/client'
-import { bearerToken, useSession } from './api/session'
+import { bearerToken, subscribeSession } from './api/session'
 import { registeredPushToken } from './push'
 import { store, useStore } from './store'
@@ -11,6 +11,10 @@
 const signingOut = store<string | null>(null)
 
+subscribeSession(() => {
+  if (signingOut.get() !== null && signingOut.get() !== bearerToken()) signingOut.set(null)
+})
+
@@ -25,7 +29,5 @@
 export function useSigningOut(): boolean {
-  const { token } = useSession()
-  const leaving = useStore(signingOut)
-  return leaving !== null && leaving === token
+  return useStore(signingOut) !== null
 }
```

In `slow-network.test.tsx`, the comment at line 531 is then no longer true. Delete it with `await request.answer(0, { status: 204 })` below it, and drop the unused `const request =`.

**Remediation brief**

- **Design intent:** `signingOut` holds the token of the session being signed out, outside Settings, so Settings opened again still shows it. It must never mark another session. The value is only meaningful while that token is the current one, so it goes when the session changes.
- **Full surface:** `apps/app/src/sign-out.ts:2`, `:12` and `:27-31`, and `apps/app/test/router/slow-network.test.tsx:524` and `:531-532`. The hook's only reader is `apps/app/app/settings.tsx:34`.
- **Must preserve:** no second sign-out while one runs for the same token. The `finally` check that a finished sign-out clears only its own token. A newer session can sign out while the old request waits. The "phon#160: sign out" tests in `slow-network.test.tsx` hold these.
- **Do not touch:** `apps/app/test/router/reset.ts`, whose `clearSession()` is enough once the module subscribes, and `signOut` in `apps/app/src/api/client.ts`.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-160/repro/jest.config.cjs` fails 1 of 3 now and passed 3 of 3 with the fix. `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx` passed 29 of 29 with the fix and the test edit.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The Sign out row turns idle before the phone has deleted the session: dismissed by execution. With the delete held, Settings does not render again on HEAD or with the base module, because the root layout takes it down on the same change.
- `channelListeners` in `apps/app/src/api/client.ts:179` is still its own listener set: an event with no value, so it is not the shape the issue names.
- The guards in `clearSyncAccountConnected` and `requireUpdate` have no test: with them removed, both suites pass. Neither store is exported, its only listener is `useStore`, and React skips a render for an equal boolean, so nobody can see the difference. The code keeps both guards.
- `clearSession` on an empty session still notifies, and no test holds it: neither module that listens does anything visible with it.
- `subscribeSession` is now a `const`, which is not hoisted: `session.ts` imports only `expo-secure-store` and `store.ts`, and `store.ts` only React, so no import cycle reaches it.
- `Store` is exported and no other file imports it: it is the return type of an exported function.
- Three stores beyond the four in the issue moved to the helper: they had the same shape, and the commits say so.
- The three new tests that pass at the merge-base: the issue asks that each store keep its rule, and each one goes red when its rule is broken.
- "The same session saved again" is a case no screen appears to reach, by reading the four `saveSession` callers: it is the only test that holds the guard in `oversight-notice.ts:21`.

## Minor / nits

- `auth-routing.test.tsx:93`: "before the phone has stored it" is not what the test sees, since the fake secure store writes at once. It shows that listeners hear a change without waiting for the storage promise.
- `auth-routing.test.tsx:208`: the spy is restored inside the test, so a failure before that line leaves it in place. It is the last test in the file. The describe above restores its spy in `afterEach`.
- `session.ts:23` and `:29`: "store" means secure storage in both comments, and is now also the name of an imported helper. "Secure storage" would be clearer.
- `72d5a24` changes nothing a person can see today: Settings, the hook's only reader, is taken down on a session change. The PR should not call it a user-facing fix.

## Test quality

Tests added: 7 · green against the merge-base: 3 · removal tests: 0 · tautology shapes found: 0.

| New test                                                    | At the merge-base  | Goes red when                                                           |
| ----------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------- |
| store: has the new value by the time a listener hears of it | red against a stub | listeners run before the value is set                                   |
| store: tells an unsubscribed listener nothing               | red against a stub | unsubscribe does nothing                                                |
| store: tells its listeners of every set                     | red against a stub | an equal value skips the notify                                         |
| the same session saved again                                | green              | the guard at `oversight-notice.ts:21` goes                              |
| a session saved, saved again and cleared                    | green              | `saveSession` or `clearSession` waits for storage first                 |
| a choice of Dark in Settings                                | green              | `Appearance.setColorScheme` is not called (finding 1 is the other half) |
| stops showing as running once a newer session               | red                | the hook stops following the session, or `signingOut`                   |

The four breaks that passed every test: `useAppearance` without a subscription (finding 1), the two boolean guards, and `clearSession` on an empty session (all three dismissed above). Swapping the style and the store in `appearance.ts` also passes, as the test's own comment says.

## Prior-review closure

phon-160's review 1 finding 2 (LOW, deferred there): partially fixed. The mounted hook now follows the session. The state left for the next session with the same token stays, as finding 2 here.

## Before opening the PR

- **CI readiness:** types, lint, the private check, and the app's Node and router suites pass on HEAD.
- **Commit hygiene:** the tree was clean. Both commits use the GitHub noreply address. This doc is the only new file.
- **Likely reviewer asks:** why seven stores and not four, and why `channelListeners` stays.

## Verdict

**Ready to open a PR as-is.** No finding is MEDIUM or higher, so nothing gates it. Findings 1 and 2 are small and can go in this branch or in a follow-up.
