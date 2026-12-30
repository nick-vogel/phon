# Pre-PR review: phon#207 Load the channel list's names and mention total at once

**Branch:** `phon-207-channel-list-together` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)  
**Reviewed at:** HEAD `048783671dab6362644292b6eee61d8993aab1dc` (phon#207 ask for the channel list's names and mention total at once), 0 files with uncommitted changes, 0 untracked files, 2 files total, +62 / −14  
**Reviewed against:** [phon#207](https://github.com/nick-vogel/phon/issues/207) (parent epic [phon#204](https://github.com/nick-vogel/phon/issues/204)), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`, and the global review rules  
**Date:** 2026-12-30  
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon high) + verify pass

## What was verified and how

| Check                                         | Method                                                                                                                                                                                                                                                                                                                                                                                                             | Result                                                                                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working surface, SHAs and source              | Ran `review-source`, `git merge-base origin/main HEAD`, `git diff --name-status "$BASE"`, `git status --porcelain`, `git cat-file -t`, and `gh issue view 207`                                                                                                                                                                                                                                                     | Clean tree, 1 commit, 2 modified files (`apps/server/src/read-markers.ts`, `apps/server/test/badge.test.ts`), +62 / −14                                                                                    |
| Lint                                          | Ran `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                                                                                                                  | Passed (0 errors; 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`)                                                                                                               |
| Workspace typecheck                           | Ran `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                                                                                                         | Passed across `packages/api-types`, `apps/app`, and `apps/server`                                                                                                                                          |
| Server build                                  | Ran `pnpm --filter @phon/server build` (`wrangler deploy --dry-run`)                                                                                                                                                                                                                                                                                                                                               | Passed (294.36 KiB / gzip 67.54 KiB)                                                                                                                                                                       |
| Server test suite                             | Ran `pnpm --filter @phon/server test` (47 Vitest files + 14 `node --test` suites)                                                                                                                                                                                                                                                                                                                                  | Passed: 1,010 Vitest tests + 30 unit/config tests, 0 failures                                                                                                                                              |
| App and script suites                         | Not run                                                                                                                                                                                                                                                                                                                                                                                                            | Out of surface: diff touches only `apps/server/src/read-markers.ts` and `apps/server/test/badge.test.ts`                                                                                                   |
| Base-checkout tautology oracle (Phase 4.5)    | Copied HEAD's `apps/server/test/badge.test.ts` into a scratch tree (`node scripts/scratch-tree.mjs --at 7d694e1726ec67367b4737b4ab56a645fbf014a4`) and ran the new test                                                                                                                                                                                                                                            | Red at `$BASE`: failed at `test/badge.test.ts:270:26` (`expected false to be true`)                                                                                                                        |
| Concurrency and failure-path probes (Phase 5) | Ran 5 execution probes in a scratch tree on HEAD: `setMentionTotal` rejection (Probe A), `authorNames` rejection while `setMentionTotal` is held and later fails (Probe B), reverse-sequential `authorNames` then `setMentionTotal` mutation (Probe C), fire-and-forget `setMentionTotal` mutation (Probe D), and failed channel summary skipping `setMentionTotal` while resolving healthy author names (Probe E) | Probes A, B, D, E held; Probe C passed green on sequential `authorNames` followed by `setMentionTotal` (Confirmed Finding 1, LOW)                                                                          |
| Whole-surface and DO storage safety audit     | Read `apps/server/src/read-markers.ts`, `apps/server/src/church-directory.ts` (`setMentionTotal`, `authorNames`), `apps/server/src/worker.ts` (`GET /channels`, `GET /channels/:id/messages`), and grepped `setMentionTotal`, `authorNames`, `channelList`, `CHURCH_DIRECTORY`                                                                                                                                     | Disjoint Durable Object tables (`mention_totals` / `pending_*evictions` vs read-only `people` / `avatars`); both DO methods are synchronous; no other call site pairs `setMentionTotal` with `authorNames` |
| Privacy check                                 | Ran `pnpm check:private --range origin/main..HEAD` and `pnpm check:private` on the written review doc                                                                                                                                                                                                                                                                                                              | Passed                                                                                                                                                                                                     |

**Overall:** The production change in `apps/server/src/read-markers.ts` meets every requirement of phon#207: `GET /channels` now launches `setMentionTotal` and `directory.authorNames` together in `Promise.all`, waits for both before answering, leaves the mention total untouched when any channel summary failed, skips `authorNames` when there are no last-message authors, and preserves `setMentionTotal`'s own error handling. There are zero CRITICAL, HIGH, or MEDIUM blockers. One LOW test-strength finding was confirmed: the new test in `apps/server/test/badge.test.ts` holds only `setMentionTotal`, so it would still pass if a future refactor ran `authorNames` sequentially before `setMentionTotal`.

## Confirmed Issues

### 1. The new concurrency test still passes when `authorNames` runs sequentially before `setMentionTotal` — LOW

- **Location:** `apps/server/test/badge.test.ts:244-286`
- **Attribution:** Introduced by `048783671dab6362644292b6eee61d8993aab1dc` (phon#207 ask for the channel list's names and mention total at once). `git show 7d694e1726ec67367b4737b4ab56a645fbf014a4:apps/server/test/badge.test.ts` has no `authorNames` stub or concurrency test.
- **Real-world trigger:** None on HEAD: `channelList` starts both calls together in `Promise.all`. This gap surfaces only if a future refactor rewrites `channelList` to `await directory.authorNames(...)` followed sequentially by `await setMentionTotal(...)`, restoring two round trips while the regression test stays green. Rated LOW because production code is correct today and the test already goes red on `$BASE` (`setMentionTotal` then `authorNames`) and on fire-and-forget `setMentionTotal`.

**Evidence**

```ts
let namesAsked = false
const held = passThrough(directory, {
  setMentionTotal: async (...args: Parameters<ChurchDirectory['setMentionTotal']>) => {
    reachTotal()
    await opened
    return directory.setMentionTotal(...args)
  },
  authorNames: async (...args: Parameters<ChurchDirectory['authorNames']>) => {
    namesAsked = true
    const names = await directory.authorNames(...args)
    answerNames()
    return names
  },
})
```

**Failure mode**

Because `authorNames` is never held, sequential code that awaits `directory.authorNames(...)` first and then awaits `setMentionTotal(...)` sets `namesAsked = true` and resolves `named` before `setMentionTotal` is even called. When `await storing` later resolves, `expect(namesAsked).toBe(true)`, `await named`, the 50 ms `'still waiting'` race, and the final JSON assertion all pass. Proved by mutating `apps/server/src/read-markers.ts` in a scratch tree (Probe C) to `await directory.authorNames(...)` before `await setMentionTotal(...)`: `pnpm --filter @phon/server exec vitest run test/badge.test.ts -t "asks for the authors' names while the total is being stored"` exited 0 (1 passed).

**Recommended fix**

Hold `authorNames` on a second gate (`naming` / `namesOpened`) alongside `setMentionTotal`, wait for whichever starts first via `Promise.race([storing, naming])`, assert both `totalAsked` and `namesAsked` are true while both are held, then release `authorNames` before checking that `/channels` still waits for `setMentionTotal`:

```ts
const { promise: storing, resolve: reachTotal } = Promise.withResolvers<void>()
const { promise: opened, resolve: storeTotal } = Promise.withResolvers<void>()
const { promise: naming, resolve: reachNames } = Promise.withResolvers<void>()
const { promise: namesOpened, resolve: releaseNames } = Promise.withResolvers<void>()
const { promise: named, resolve: answerNames } = Promise.withResolvers<void>()
let totalAsked = false
let namesAsked = false
const held = passThrough(directory, {
  setMentionTotal: async (...args: Parameters<ChurchDirectory['setMentionTotal']>) => {
    totalAsked = true
    reachTotal()
    await opened
    return directory.setMentionTotal(...args)
  },
  authorNames: async (...args: Parameters<ChurchDirectory['authorNames']>) => {
    namesAsked = true
    reachNames()
    await namesOpened
    const names = await directory.authorNames(...args)
    answerNames()
    return names
  },
})

const load = requestWith(envWithDirectory(churchId, held), churchId, 'cy', '/channels')
try {
  await Promise.race([storing, naming])
  expect({ totalAsked, namesAsked }).toEqual({ totalAsked: true, namesAsked: true })
  releaseNames()
  await named
  const first = await Promise.race([
    load.then(() => 'answered'),
    new Promise((resolve) => setTimeout(() => resolve('still waiting'), 50)),
  ])
  expect(first).toBe('still waiting')
} finally {
  releaseNames()
  storeTotal()
}
```

**Remediation brief**

- **Design intent:** The `phon#207` regression test must prove that `setMentionTotal` and `directory.authorNames` overlap in flight regardless of which starts first, while still proving that `GET /channels` does not answer until `setMentionTotal` finishes. Using `Promise.race([storing, naming])` before checking both flags avoids any wall-clock timeout before `channelsFor` and `summaryFor` complete, and fails immediately on either sequential ordering (`total -> names` or `names -> total`).
- **Full surface:** Update the test block in `apps/server/test/badge.test.ts:244-286`. No production file changes.
- **Must preserve:** Keep `releaseNames()` and `storeTotal()` both inside `finally` so a failed assertion never leaves a held Durable Object stub open across Miniflare's isolated storage boundary; keep the post-`named` 50 ms `'still waiting'` check (which catches fire-and-forget `setMentionTotal`, verified by Probe D); keep the final `channels` assertion checking `mentions: 1` and `lastMessage: { authorFirstName: 'Ana' }`; keep `pnpm --filter @phon/server test` green.
- **Do not touch:** `apps/server/src/read-markers.ts` (already uses `Promise.all` cleanly) and the other tests in `apps/server/test/badge.test.ts`.
- **Proof:** In a scratch tree (`node scripts/scratch-tree.mjs`), replace the `Promise.all` block in `apps/server/src/read-markers.ts:48-60` with `await directory.authorNames(...)` followed by `await setMentionTotal(...)` and run `pnpm --filter @phon/server exec vitest run test/badge.test.ts -t "asks for the authors' names while the total is being stored"`. It passes on HEAD and must fail (`expected { totalAsked: false, namesAsked: true } to deeply equal { totalAsked: true, namesAsked: true }`) after the fix, while passing against unmodified `read-markers.ts`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/src/read-markers.ts:48-60` `setMentionTotal` failure inside `Promise.all` — dismissed: `setMentionTotal` (lines 78-88) catches and logs errors from `directory.setMentionTotal` and resolves `undefined`, so a failed mention total never rejects `Promise.all`. Proved in Probe A: `GET /channels` logged `"Setting cy's unread mention total failed"` and answered 200 with `mentions: 1` and `authorFirstName: 'Ana'`.
- `apps/server/src/read-markers.ts:48-60` `authorNames` rejecting while `setMentionTotal` is in-flight — dismissed: Probe B held `setMentionTotal` and rejected it after `authorNames` rejected; `GET /channels` rejected cleanly with `authorNames`'s error and `setMentionTotal`'s internal `try/catch` logged the late error with no unhandled rejection. Both calls also target the same `ChurchDirectory` Durable Object, and `setMentionTotal` is already best-effort drift correction.
- `apps/server/src/church-directory.ts:1026-1059,1484-1501` concurrent Durable Object table interaction — dismissed: both `setMentionTotal` and `authorNames` are synchronous SQLite methods on `ChurchDirectory` touching disjoint tables (`mention_totals`, `pending_evictions`, `pending_oversight_evictions` vs read-only `people`, `avatars`), so execution order inside the Durable Object cannot alter either result.
- `apps/server/src/read-markers.ts:49-59` empty `authorIds` or failed channel summary branch — dismissed: when `summaries.some(({ failed }) => failed)` is true, `Promise.all` receives `undefined` (skipping `setMentionTotal`) while still resolving `authorNames` for healthy channels (proved by Probe E and existing `badge.test.ts:229`, `channel-preview.test.ts:32`); when `authorIds.length === 0`, `Promise.all` receives `[]` without calling `directory.authorNames`.
- `apps/server/test/badge.test.ts:243` `// phon#207: ...` comment — dismissed: matches the established issue-reference regression comment style across `apps/server/test/` (e.g., `badge.test.ts:229`, `send-delivery.test.ts:199`).
- `apps/server/test/badge.test.ts:272-276` 50 ms `Promise.race` negative-assertion window — dismissed: `await named` has already resolved before the 50 ms race starts, matching `email-sign-in.test.ts:401-405` and `registry-load.test.ts:126`; a slow runner cannot flake it red when the code correctly awaits `setMentionTotal`.
- `apps/server/src/read-markers.ts` whole-surface check — dismissed: `git grep` across `apps/server/src/` confirms `channelList` is the only caller of `setMentionTotal`, and the only other caller of `authorNames` (`apps/server/src/worker.ts:447`) depends on `channel.history` with no independent companion call.

## Minor / nits

- Pre-existing coverage note: `setMentionTotal`'s failure-handling path (`apps/server/src/read-markers.ts:78-88`, untouched by this branch) has no unit/integration test in `apps/server/test/` where `directory.setMentionTotal` throws. Probe A verified the behaviour holds on HEAD, and adding a test is optional follow-up hygiene rather than a defect introduced here.

## Test quality

Tests added: 1 (`apps/server/test/badge.test.ts:244-286`) · green against `$BASE` (assert nothing new): 0 (failed at line 270 with `expected false to be true`) · removal tests: 0 · tautology shapes found: 0 · one LOW strength gap: holding only `setMentionTotal` lets sequential `authorNames` followed by `setMentionTotal` pass (Finding 1).

## Before opening the PR

- **CI readiness:** `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/server build`, `pnpm --filter @phon/server test` (1,010 Vitest + 30 unit/config), and `pnpm check:private --range origin/main..HEAD` all pass on HEAD.
- **Commit hygiene:** Working tree is clean at `048783671dab6362644292b6eee61d8993aab1dc` (only this review doc is untracked).
- **Likely reviewer asks:** Parent epic [phon#204](https://github.com/nick-vogel/phon/issues/204) requires each child PR to include before-and-after numbers from a local run and state what they were measured on.

## Verdict

**Ready to open a PR as-is** (with 1 optional LOW follow-up). Zero CRITICAL, zero HIGH, and zero MEDIUM merge blockers; Finding 1 is LOW and does not gate the PR.
