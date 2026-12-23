# Pre-PR review: phon#75 Tell the sender when a message is not stored, and keep its text (re-check)

**Branch:** `phon-75-lost-message-notice` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `228734d` (phon#75 format pre-PR review 1) + 0 files with uncommitted changes, 15 files total on branch (+1558 / −49); re-check scope: 2 fix commits (`c9c7b24`, `75b561b`), 3 files, +42 / −1
**Re-checked doc:** `docs/reviews/phon-75/pre-pr-review-1.md` (added at `383d74e`, phon#75 pre-PR review 1)
**Scope:**

- `c9c7b24` (phon#75 pre-PR review 1 finding 1: a send echoed before the member is read stays pending)
- `75b561b` (phon#75 pre-PR review 1 finding 2: three settlement tests pass without a pending send)

**Reviewed against:** `docs/reviews/phon-75/pre-pr-review-1.md` (confirmed findings 1 and 2, approach decisions, and remediation closure table), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                     | Method                                                                                                                                                                       | Result                                                                                                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and closure-table match             | `git log --reverse --format='%H %s' 383d74e..HEAD --grep "pre-PR review 1 finding"` and `git show --stat 91b7429 228734d`                                                    | Exact match: `c9c7b24` and `75b561b` match the closure table in `pre-pr-review-1.md`; `91b7429` and `228734d` edit only `docs/reviews/phon-75/pre-pr-review-1.md` |
| Finding 1 preserved repro                 | `pnpm --filter @phon/app exec jest --roots ../../docs/reviews/phon-75/repro . --testMatch '<rootDir>/../../docs/reviews/phon-75/repro/me-after-echo.test.tsx' --runInBand`   | Pass (1/1 passed)                                                                                                                                                 |
| Finding 1 & 2 router test suite           | `pnpm --filter @phon/app exec jest test/router/channel-send-delivery.test.tsx --runInBand`                                                                                   | Pass (11/11 passed, including the promoted regression test from `c9c7b24` and all 3 strengthened tests from `75b561b`)                                            |
| Regression check: parent vs HEAD behavior | Side-by-side Node run importing `git show c9c7b24^:apps/app/src/pending-sends.ts` (in `mktemp -d`) and HEAD `apps/app/src/pending-sends.ts` across 9 `settleByHistory` cases | Pass: all 9 cases return identical elements, and HEAD preserves exact array identity when `pending` is empty or no `clientId` matches                             |
| Full app test suite                       | `pnpm --filter @phon/app test`                                                                                                                                               | Pass: 326 `node --test` unit tests and 14 Jest router suites (77 tests) pass                                                                                      |
| Server test suite (`@phon/server`)        | not run                                                                                                                                                                      | Neither fix commit touches `apps/server/` or `packages/api-types/` (passed in `pre-pr-review-1.md` at `ab9b224`)                                                  |
| Typecheck                                 | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                       | Pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                             |
| Lint                                      | `pnpm lint` (`biome check .`)                                                                                                                                                | Exit 0, 338 files checked                                                                                                                                         |
| Private terms and commit hygiene          | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, commit author/committer check, em-dash grep on `383d74e..75b561b`                                      | Exit 0; GitHub noreply author/committer on all commits since `383d74e`; zero em-dashes in fix diffs                                                               |

**Overall:** Both MEDIUM findings from `pre-pr-review-1.md` are closed by `c9c7b24` and `75b561b`, and no regressions were introduced. The preserved repro and the promoted regression test both pass, all three strengthened settlement tests assert the pending state before settlement, and the full `@phon/app` suite, typecheck, lint, and private-terms check are green. Finding 3 (LOW) from `pre-pr-review-1.md` was intentionally deferred and can ship as a follow-up ticket.

## Prior-review closure

Checking `docs/reviews/phon-75/pre-pr-review-1.md` (3 confirmed findings: 2 MEDIUM, 1 LOW):

- **Finding 1 (MEDIUM) — Closed** (`c9c7b24`, phon#75 pre-PR review 1 finding 1: a send echoed before the member is read stays pending): `settleByHistory` now returns the input `pending` reference unchanged when empty or when no pending send matches `stored`, and `ChannelScreen` reconciles `pending` against `messages` in a `useEffect` on `[me, messages]` guarded by `if (me === null) return`. This closes the stated trigger for both a live echo and a history read arriving before `getMe()` resolves (whether `getMe()` succeeds slowly or recovers via Reconnect, and even after the 15-second timeout marks the row `'not-sent'`), while keeping `settleByFrame` and `settleByHistory` inline for same-commit settlement when `me` is already loaded and preserving `message.authorId === meId` isolation. Both `docs/reviews/phon-75/repro/me-after-echo.test.tsx` (1/1) and the promoted test in `apps/app/test/router/channel-send-delivery.test.tsx:204-230` pass.
- **Finding 2 (MEDIUM) — Closed** (`75b561b`, phon#75 pre-PR review 1 finding 2: three settlement tests pass without a pending send): All three tests in `apps/app/test/router/channel-send-delivery.test.tsx` (`:177-180`, `:251`, `:265-266`) now assert the pending state (`frame.clientId` + `'Not sent'`, `'Sending'`, and `BODY` + `'Not sent'`) before their settling event, matching the brief verbatim so none can pass against `$BASE` (`16946e8`) where pending sends do not exist. All 11 tests in the suite pass.
- **Finding 3 (LOW) — Untouched (deferred):** Pre-client-ID server fallback ordering in `apps/app/src/pending-sends.ts:44-45` was explicitly scoped out of this remediation pass in `pre-pr-review-1.md`'s closure table and remains open as an optional follow-up.

Summary: 2 of 2 remediated MEDIUM findings fully closed; 0 partially closed; 1 LOW finding intentionally deferred; 0 regressions.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-75/pre-pr-review-1.md`:

- Pending-send reconciliation on late `/me` resolution reuses `settleByHistory(sends, messages, me.personId)` in a `useEffect` on `[me, messages]`, with `settleByHistory` returning the input `pending` reference unchanged when nothing settles (matching `apps/app/app/channels/[channelId].tsx:475-481`).
- Every settlement router test in `apps/app/test/router/channel-send-delivery.test.tsx` asserts the visible pending row (`Sending` or `Not sent`) before the settling frame or history read.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Re-render loop or extra render churn from the new `useEffect` on `[me, messages]` (`apps/app/app/channels/[channelId].tsx:483-486`) — dismissed: the effect only updates `pending` (not `me` or `messages`), and `settleByHistory` (`apps/app/src/pending-sends.ts:66-73`) returns the exact `pending` array reference when `pending.length === 0`, `stored.size === 0`, or no pending send matches `stored`, so React bails out with no extra render when nothing settles.
- Cross-author settlement or behavioral divergence in `settleByHistory` (`apps/app/src/pending-sends.ts:61-74`) — dismissed: side-by-side execution against `c9c7b24^` across 9 input cases (empty pending, null `meId`, mismatched `authorId`, mismatched `clientId`, missing `clientId`, partial and full settlement) produced identical output arrays, and `apps/app/test/router/channel-send-delivery.test.tsx:190-202` continues to pass.
- Test-only regression from `75b561b` (`apps/app/test/router/channel-send-delivery.test.tsx`) — dismissed: the commit touches no production files, preserves all existing post-settlement assertions, and passes all 11 tests in `channel-send-delivery.test.tsx` and all 77 router tests across 14 suites.

## Minor / nits

None.

## Test quality

Re-check scope adds 1 regression test (`a send echoed before the member is read is settled once the read lands, not shown twice as not sent` in `apps/app/test/router/channel-send-delivery.test.tsx:204-230`) and strengthens 3 existing settlement tests in the same file (`:177-180`, `:251`, `:265-266`) · green against `$BASE`: 0 of the 4 added/modified tests · removal tests: 0 · tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @phon/app test` (326 unit tests + 14 Jest router suites, 77 tests) all pass on HEAD `228734d`. (`@phon/server` tests were untouched by the fix commits and passed in `pre-pr-review-1.md` at `ab9b224`.)
- **Commit hygiene:** Working tree had 0 uncommitted changes on `228734d` with GitHub noreply author/committer across all commits. This re-check adds only `docs/reviews/phon-75/pre-pr-review-2.md`. `docs/reviews/phon-75/repro/me-after-echo.test.tsx` is still in the repo after being promoted into `apps/app/test/router/channel-send-delivery.test.tsx`.
- **Likely reviewer asks:** Deferred Finding 3 (LOW, pre-client-ID server fallback ordering in `apps/app/src/pending-sends.ts:44-45`) can be tracked as a follow-up ticket if desired.

## Verdict

**Ready to open a PR** (with optional follow-up for deferred Finding 3 LOW from `pre-pr-review-1.md`). Both MEDIUM blockers from `pre-pr-review-1.md` are closed with executed proof, and no regressions were introduced.
