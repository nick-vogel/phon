# Pre-PR review: phon#220 Ask for trending GIFs as soon as the GIF keyboard opens

**Branch:** `phon-220-trending-at-once` vs `origin/main` (merge-base `150c6ff6454e9868dd6bc325da79064189f30a48`, "Merge pull request #211 from nick-vogel/phon-208-reports-together")
**Reviewed at:** HEAD `c32f7ebb17b6659857fa686e8d009eeeb3ccd7e6` ("phon#220 ask for trending GIFs as soon as the GIF keyboard opens"), 2 files total, +52 / -3, 0 uncommitted and 0 untracked files
**Reviewed against:** [phon#220](https://github.com/nick-vogel/phon/issues/220), the GIF keyboard contract in `README.md`, `AGENTS.md`, `CLAUDE.md`, the global review rules and `.claude/rules/`. Fresh review (`--fresh`). No separate brief or prior review for this ticket.
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon (High)) + verify pass

## What was verified and how

| Check                               | Method                                                                                                                                                                                                                                                                                                                                                   | Result                                                                                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and caller trace            | Compared the working tree against local merge-base `150c6ff6454e9868dd6bc325da79064189f30a48`, checked `git diff --check`, and traced the sole caller of `GifPicker` in `apps/app/app/channels/[channelId].tsx:206,498-502,740-745,1065-1071`.                                                                                                           | Clean. `GifPicker` mounts with `visible={choosingGif}` (`false` initially), `turnOffGifs` has an empty `useCallback` dependency list, and `closeSheets` resets `choosingGif` on blur.                 |
| App unit and router tests           | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                                                                           | Passed. 384 Node tests (78 suites) and 243 Jest router tests (28 suites), including the 2 new fake-clock tests in `apps/app/test/router/channel-composer.test.tsx`.                                   |
| Type checks and lint                | `pnpm typecheck` and `pnpm lint`                                                                                                                                                                                                                                                                                                                         | Passed. The single lint warning, unused `syncCalls` in `docs/reviews/phon-192/repro/process-async.cjs:34`, is pre-existing at the merge-base.                                                         |
| Public repository check             | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                                                                           | Passed.                                                                                                                                                                                               |
| Server and script suites            | Not run.                                                                                                                                                                                                                                                                                                                                                 | Branch touches only `apps/app/src/gif-picker.tsx` and `apps/app/test/router/channel-composer.test.tsx`; no server, shared-package, or script files changed.                                           |
| New tests vs base (tautology audit) | In a temporary tree from `node scripts/scratch-tree.mjs`, substituted only `git show 150c6ff6454e9868dd6bc325da79064189f30a48:apps/app/src/gif-picker.tsx` and ran `pnpm --filter @phon/app exec jest test/router/channel-composer.test.tsx -t 'on the fake clock'`.                                                                                     | Both new tests failed red (`Expected: 1, Received: 0` after `wait(0)`).                                                                                                                               |
| Mutation sensitivity                | In the scratch tree, mutated `apps/app/src/gif-picker.tsx` in two ways: (1) `delay = 0` unconditionally, and (2) `wasVisible.current` never reset on close (`if (visible) wasVisible.current = true`). Re-ran the 2 new tests for each.                                                                                                                  | Mutation (1) failed the typing/clearing test (`Expected: 0, Received: 1` at 299 ms). Mutation (2) failed the reopen test (`Expected: 2, Received: 1` after Cancel and reopen).                        |
| Adversarial edge-case probes        | Executed 6 probes in the scratch tree covering: search then Cancel then reopen; search then pick GIF then reopen; whitespace-only input and type-then-clear within 300 ms; `ChannelScreen` + `GifPicker` under `React.StrictMode`; direct mount `<GifPicker visible={true} />` under `React.StrictMode`; stale trending response after close and reopen. | All 6 probes passed on the real screen flow. Direct mount with `visible={true}` under `StrictMode` fell back to 300 ms on the second effect run while still sending only 1 request (dismissed below). |
| Real device / Simulator check       | Not run.                                                                                                                                                                                                                                                                                                                                                 | No simulator run is required for this timer-delay change; `apps/app/test/router/channel-composer.test.tsx` already states router-test limits at lines 17-21.                                          |

**Overall:** Opening the GIF keyboard now requests trending GIFs immediately (`delay = 0`) and sends only one request per opening, while typing and clearing the search field still wait 300 ms. Both new fake-clock tests fail against the base implementation and catch regressions to reopening and debounce timing. No defects were found.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **`setTimeout(..., 0)` instead of invoking `gifsFor` synchronously on open** — Keeping the 0 ms branch inside `setTimeout` preserves `clearTimeout(timer)` on immediate close, text change, or StrictMode cleanup so no duplicate KLIPY request goes out, while removing the 300 ms wait.
- **Direct mount of `<GifPicker visible={true} />` under `React.StrictMode`** — Under `StrictMode` double-invocation of a mount effect when `visible` starts `true`, the first cleanup clears the 0 ms timer while `wasVisible.current` stays `true`, so the second effect falls back to 300 ms (still 1 request, never 2). `apps/app` does not use `StrictMode`, its sole caller (`apps/app/app/channels/[channelId].tsx:206,1066-1071`) always mounts `GifPicker` with `visible={false}`, and our `StrictMode` probe through `ChannelScreen` fired at 0 ms on both open and reopen.
- **Reopening after a non-empty search (Cancel or picking a GIF)** — Closing runs the `!visible` effect, resetting `wasVisible.current = false`, `results = { state: 'idle' }`, and `query = ''`; reopening enters with `text === ''` and `!wasVisible.current`, sending one trending request at 0 ms and zero extra searches (verified by Probes A and B).
- **Stale trending response after close/reopen, whitespace-only typing, and clearing within 300 ms** — `searchRef` drops stale answers, `query.trim()` suppresses whitespace-only re-runs, and clearing after 100 ms cancels the pending search and waits 300 ms for trending (verified by Probes C and E).
- **`renderRouter` fake-clock comment in `apps/app/test/router/channel-composer.test.tsx:172`** — Verified in `apps/app/node_modules/expo-router/build/testing-library/index.js:67` that `renderRouter` calls `jest.useFakeTimers()`, so the comment is accurate and explains why no local `jest.useFakeTimers()` call is needed.
- **Root `CLAUDE.md` and `AGENTS.md` coexist** — `CLAUDE.md` contains only `@AGENTS.md`, so both resolve to the same rules.

## Minor / nits

None in the changed files.

## Test quality

Tests added: 2 · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0. Both new tests in `apps/app/test/router/channel-composer.test.tsx` (`on the fake clock`) fail red against `$BASE`, catch separate mutations (dropping the 300 ms wait and failing to reset `wasVisible` on close), drive the real router and `GifPicker` against `holdServer`, and are not removal tests or tautologies. Keep both.

## Before opening the PR

- **CI readiness:** `@phon/app` tests (384 Node + 243 Jest), `pnpm typecheck`, `pnpm lint`, and `pnpm check:private --range origin/main..HEAD` all passed.
- **Commit hygiene:** Working tree had 0 uncommitted changes before this review doc; commit the review doc separately if tracking reviews on the branch, or keep the branch at `c32f7ebb17b6659857fa686e8d009eeeb3ccd7e6`.
- **Likely reviewer asks:** None anticipated; the diff is small, matches the issue criteria, and covers reopen, typing, and clearing on the fake clock.

## Verdict

Ready to open a PR as-is. Zero critical, high, medium, or low findings. No remediation or follow-up tickets required.
