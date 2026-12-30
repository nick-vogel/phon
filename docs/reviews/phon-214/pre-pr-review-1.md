# Pre-PR review: phon#214 Ask for the channel list while the oversight notice is checked

**Branch:** `phon-214-launch-together` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)
**Reviewed at:** HEAD `fdd13732d4cff6203168fc3bd1bfbc807a7629ec` (phon#214 ask for the channel list while the oversight notice is checked), 0 uncommitted files, 0 untracked files, 7 files total, +189 / −19
**Reviewed against:** [phon#214](https://github.com/nick-vogel/phon/issues/214), parent epic [phon#204](https://github.com/nick-vogel/phon/issues/204), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`, and the global review rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (gemini-4-neon) + verify pass

## What was verified and how

| Check                                     | Method                                                                                                                                                                                                                                              | Result                                                                                                                                                                                             |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working surface and git state             | Ran `~/.claude/bin/review-source`, `git merge-base origin/main HEAD`, `git diff --name-status`, `git status --porcelain`, and `git cat-file -t` on both cited SHAs                                                                                  | Clean tree, 1 commit (`fdd13732d4cff6203168fc3bd1bfbc807a7629ec`), 7 files in `apps/app/` (+189 / -19)                                                                                             |
| Typecheck (workspace)                     | Ran `pnpm typecheck` (`packages/api-types`, `apps/app` including `test/router`, `apps/server`)                                                                                                                                                      | Passed (exit 0)                                                                                                                                                                                    |
| App unit and router test suites           | Ran `pnpm --filter @phon/app test`                                                                                                                                                                                                                  | Passed: 384/384 `node --test` cases and 28/28 Jest router suites (250/250 tests)                                                                                                                   |
| Open handles on modified router suite     | Ran `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx --detectOpenHandles --verbose`                                                                                                                                             | Passed: 38/38 tests with zero open handles                                                                                                                                                         |
| Lint                                      | Ran `pnpm lint` (`biome check .`)                                                                                                                                                                                                                   | Passed (exit 0; 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`, 0 issues in touched files)                                                                              |
| Privacy and public-repo check             | Ran `pnpm check:private` and `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                         | Passed (exit 0)                                                                                                                                                                                    |
| Base-checkout tautology audit (Phase 4.5) | Built a throwaway scratch tree at `$BASE` (`7d694e1726ec67367b4737b4ab56a645fbf014a4`) via `node scripts/scratch-tree.mjs --at`, copied `slow-network.test.tsx` and `update-required-call.test.tsx`, ran Jest on both, and deleted the scratch tree | All 9 new `phon#214` tests failed at `$BASE` (`[0, 0]` instead of `[1, 1]` for `/me` and `/channels`); the updated pre-existing `update-required-call.test.tsx` test passed at `$BASE` as expected |
| Live Simulator / device launch check      | Not run (no Simulator or live Worker started in this review)                                                                                                                                                                                        | Not run; startup visual gating and native splash timing are covered by the Simulator walk noted in `apps/app/test/router/start-app.ts`                                                             |

**Overall:** Every acceptance criterion and invariant in phon#214 holds across the production code and its 9 new router tests. On a signed-in start, `/me/oversight-notice`, `/me`, and `/channels` launch together behind the splash screen, nothing renders until the notice settles, `ChannelList` consumes the early channel list once and falls back to fresh loads thereafter, and unseen/failed notices, session changes, pushes, channel changes, and the 10-second `NOTICE_LIMIT_MS` window all drop it. There are zero confirmed defects, so the branch is ready to open a PR once the PR description carries the before-and-after local measurement required by epic phon#204.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Unhandled rejection from `void getMe()` in `apps/app/src/oversight-notice.ts:48` when the notice is unseen/failed or the session returns 401: `getMe()` in `apps/app/src/api/client.ts:177-185` attaches `loading.catch(...)` directly to the returned promise `loading` to clear `me` on failure, which marks that promise handled; `slow-network.test.tsx` also exercises 401 on `/me` before the notice answers with zero unhandled rejections.
- `getMe()` not cleared by `settle(false)` in `apps/app/src/oversight-notice.ts:52-55` when the oversight notice is unseen or fails: `getMe()` is already session-scoped across the app (kept for the whole session until `forgetMe()`, `readMeAgain()`, or session change, and failures are never kept). Nothing from `me` is rendered on `/oversight-notice`, and `subscribeSession` clears `me` if the session ends or changes; keeping a succeeded `me` until the member accepts the notice does not break any invariant.
- Tapped notification reusing the early channel list on a cold start: `apps/app/src/open-tapped-push.ts:52` calls `getChannels()` directly (and `readMeAgain()` on line 50) and never imports `early-channels.ts`, so a tapped notification always opens from a fresh member record and a fresh channel list.
- `atStart: !launched` misfiring on a fresh sign-in after a signed-out start (`apps/app/app/_layout.tsx:85-88,116-120`): on a signed-out start, `launching` becomes `false` as soon as `appearance.loaded` and `session.loaded` resolve, which runs `setLaunched(true)` before the sign-in screen can be interacted with; cold-start auth return URLs rewrite to `/sign-in` in `apps/app/app/+native-intent.ts:40` without saving a session.
- Reusing the early list across concurrent or repeated `ChannelList` loads (`apps/app/app/index.tsx:153`): `takeEarlyChannels()` nulls `early` synchronously before returning the promise, and `loads.current` discards any overtaken load, so a focus return, pull, push, foreground reload, or `channelsChanged` event always issues a fresh `getChannels()`.
- Dropping early channels on `AppState` `'active'` in `apps/app/app/_layout.tsx`: not adding an `AppState` listener to drop `early` avoids accidentally dropping the early fetch during an iOS `'inactive' -> 'active'` cold-start transition, while `NOTICE_LIMIT_MS` (10 seconds), `subscribePushReceived`, `subscribeChannelsChanged`, and `subscribeSession` bound staleness if the app opened on another screen such as `/urgent-setup` or `/settings`.
- `Date.now()` vs monotonic clock in `apps/app/src/early-channels.ts:19,35`: mirrors the in-repo precedent in `apps/app/src/api/socket-heartbeat.ts:31,34` (`nearest-in-repo-precedent`), works with Jest's fake timers in `waitOutTheLimit`, and fails safe on a brief backward clock adjustment during startup.
- `CLAUDE.md` alongside `AGENTS.md` at the repository root: pre-existing and intentional (`CLAUDE.md` contains only `@AGENTS.md`, pointing Claude Code at `AGENTS.md`).

## Minor / nits

- `apps/app/app/_layout.tsx:86-88`: putting `launched` in the `loadOversightNotice` effect dependency array runs the effect one extra time when `launched` flips from `false` to `true` after launch; `loadOversightNotice` exits immediately because `loadingFor === token`, so it is a harmless no-op.
- `apps/app/test/router/tapped-push.test.tsx` and `apps/app/test/router/tapped-push-cold-start.test.tsx` both use the same `CHANNELS` response for the whole test, so while production code in `apps/app/src/open-tapped-push.ts:52` clearly bypasses `early-channels.ts`, no test currently mutates `/channels` between cold start and notification open to pin that boundary directly.

## Test quality

Tests added: 9 (in `apps/app/test/router/slow-network.test.tsx` under `describe('phon#214: the list asked for while the notice is checked', ...)`) · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests found: 0.

- All 9 new tests failed on the `$BASE` scratch tree (`expect([asked('/me'), asked('/channels')]).toEqual([1, 1])` received `[0, 0]`) and pass on HEAD.
- Reading each test confirms its body also depends on its own branch-specific guard: single-use consumption and re-fetch on focus back, drop on unseen and failed notice, drop on sign-out and no early fetch on post-launch sign-in, drop after `NOTICE_LIMIT_MS`, drop on `receivePush`, drop on `channelsChanged`, error surfacing and pull retry on early failure, and 401 sign-out before the notice answers.
- The 1 modified pre-existing test in `apps/app/test/router/update-required-call.test.tsx` was updated to stub 426 on `/me` and `/channels` alongside `/me/oversight-notice` to match the three concurrent start requests; it remains a live guard for phon#46.

## Before opening the PR

- **CI readiness:** `pnpm typecheck`, `pnpm --filter @phon/app test` (384 unit + 250 router tests), `pnpm lint`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD. Run `pnpm gate` before pushing if any further edits are made.
- **Commit hygiene:** Single clean commit `fdd13732d4cff6203168fc3bd1bfbc807a7629ec`, no untracked scratch files, clean commit message with no AI attribution.
- **Likely reviewer asks:**
  - Epic [phon#204](https://github.com/nick-vogel/phon/issues/204) asks every child PR to include before-and-after numbers from a local run and state what they were measured on (scoped per `measured-claims`).
  - Per phon#214's risk note, Nick merges this PR because a user who has not yet accepted the oversight notice now has their channel list fetched (unseen) at signed-in start.

## Verdict

Ready to open a PR as-is. Zero CRITICAL, HIGH, MEDIUM, or LOW defects were found; include the epic phon#204 local before-and-after measurement in the PR body and route the merge to Nick per phon#214's risk note.
