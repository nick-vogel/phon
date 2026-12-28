# Pre-PR review: phon#10 One helper for the app's module-level stores (adversarial)

**Branch:** `phon-10-shared-store` vs `origin/main` (merge-base `f8b8570`, Merge pull request #175 from nick-vogel/phon-163-app-tests-2)
**Reviewed at:** HEAD `3060331` (phon#10 pre-PR review 1) + 0 files with uncommitted changes, 0 untracked, 12 files total, +380 / −134 (+185 / −134 outside `docs/reviews/`)
**Reviewed against:** phon#10 and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

Every attack ran in scratch copies outside the repository, on Node 26.3.0. "Old" is the code or the test at `f8b8570`, "new" is HEAD.

| Check                                                                                | Method                                                                                                                              | Result                                                                                         |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Setup: app Node tests                                                                | `node --test 'test/*.test.ts'` at HEAD                                                                                              | 332 pass                                                                                       |
| Setup: router tests                                                                  | Jest at HEAD                                                                                                                        | 180 pass                                                                                       |
| Setup: lint, app types, privacy                                                      | `biome check .`, `tsc --noEmit` for the app and `test/router`, `pnpm check:private --range origin/main..HEAD`                       | Pass                                                                                           |
| Attack 1: a store tells its listeners at a different time, or with a different value | The old and new modules side by side on 400 random sequences of 120 steps, with failing and out-of-order storage and server answers | Held: 0 of 400 differ                                                                          |
| Attack 2: Settings while the phone is still deleting the session                     | The real app, with the storage delete held open after the server answered                                                           | Held: old and new give the same screens and one request                                        |
| Attack 3: the sign-out hook across sessions                                          | `useSigningOut` in StrictMode through 4 sessions, overlapping sign-outs and a failed storage delete                                 | Held                                                                                           |
| Attack 4: the existing tests pass unchanged                                          | The old test files on the new source                                                                                                | Held: 329 Node and 176 router tests pass                                                       |
| Attack 5: the new tests cannot fail                                                  | Eight edits that each break one rule of the helper or a store                                                                       | Held: a new or an existing test fails on all eight                                             |
| Attack 6: the two stores with a guard                                                | The guard removed from `clearSyncAccountConnected`, then from `requireUpdate`, each run against the full app suites                 | Held in the source; no test notices (see Reviewed and Dismissed)                               |
| Attack 7: the new tests lean on their neighbours                                     | The new router tests one at a time, and `auth-routing.test.tsx` shuffled with six seeds, old and new                                | Held for the new tests                                                                         |
| Attack 8: Metro loads two copies of the helper, from `./store` and `./store.ts`      | `expo export` for iOS and Android                                                                                                   | Held: both bundles hold one copy                                                               |
| Not run                                                                              | A phone or Simulator run                                                                                                            | Not needed to settle an attack: the bundles build, and the router tests drive the real screens |

**Overall:** Nothing broke. The rebuilt stores behave as the old ones did on every sequence tried, and the one intended change, that a newer session is never shown as signing out, holds.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: attack 1, notify timing and values. The log covered each listener call, each value read in it, the order of the listeners, the appearance style against the notify, a listener that leaves while it is told, and one that saves again from inside. The comparison can fail: with the helper changed to skip an equal value, 54 of 60 sequences differ. `useSigningOut` was compared by its value after each step, since its listeners change on purpose.
- held: attack 2, Settings with the delete pending. The app is on sign-in, with no Sign out row, as soon as the token is cleared, and a second call sends no request.
- held: attack 3, the hook across sessions. It is true only while the current session is the one signing out, in every frame. The old hook stayed true on a newer session until something else re-rendered it.
- held: attack 4, the third acceptance criterion.
- held: attack 5. The eight edits: skip an equal value, notify before the value is kept, never unsubscribe (`test/store.test.ts` fails on each), skip a save of the same session, store before notifying, reset the notice on the same session, the old sign-out hook, and no interface style (a router test fails on each).
- held: attack 6, the guards. Both are in the source and attack 1 shows they keep the old rule. With either one removed, all 332 Node and 180 router tests still pass, so no test pins them. It is no break: the extra notify carries the same boolean, React skips the re-render, and neither store exports its subscribe, so nothing in the app can see it.
- held: attack 7. Each new router test passes alone. Shuffled, one older test fails on some seeds, "a member who opened the sync account screen before signing in lands on the sign-in screen after signing out": 4 of 6 seeds on the old tree and 4 of 6 on the new. The likely reason, not measured apart: it needs an urgent setup screen that no earlier test has marked as seen. The branch did not make that.
- held: attack 8, one copy of the helper per bundle.
- cleared: `subscribeSession` as a `const` cannot be read before it is set. `apps/app/src/api/session.ts` imports only `expo-secure-store` and `apps/app/src/store.ts`, which imports only React, so no import cycle reaches it.
- cleared: a listener that throws. `apps/app/src/store.ts:18-21` keeps the value and runs the same plain loop each old store had, so a throw stops the later listeners exactly as before.
- cleared: the callers. Every exported function and hook keeps its name and its return type, and the types pass for the app and the router tests.
- cleared: the first acceptance criterion. `git grep` finds `useSyncExternalStore` in `apps/app` only in `apps/app/src/store.ts`. The one other module-level listener set, `channelListeners` in `apps/app/src/api/client.ts:179`, announces an event and holds no value.
- cleared: edge inputs to the helper. It never reads the value it holds, so null, an empty string and an equal value all take the one path attack 1 ran.

## Verdict

**No proven break.** Nothing here blocks the merge.
