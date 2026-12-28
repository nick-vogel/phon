# Pre-PR review: phon#163 Cut the rest of the app source nothing needs

**Branch:** `phon-163-app-source-2` vs `origin/main` (merge-base `b45c98e`, Merge pull request #172 from nick-vogel/phon-163-app-tests)
**Reviewed at:** HEAD `fdb5969` (Merge remote-tracking branch 'origin/main' into phon-163-app-source-2) + 0 files with uncommitted changes, 0 untracked, 36 files total, +372 / −420. A fresh review of the whole branch. Reviews 1 to 5 in this folder cover PRs #170, #171 and #172.
**Reviewed against:** phon#163, the app rows of the audit's `ledger.csv`, reviews 3 to 5, `AGENTS.md`, `.claude/rules/`, the global rules, and the body of PR #174
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, 2 code-review agents + verify pass

## What was verified and how

| Check                               | Method                                                                                        | Result                                                                                                                                                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type check                          | `pnpm typecheck`                                                                              | **Fails**, two errors (finding 1)                                                                                                                                                |
| CI                                  | `gh pr checks 174`, runs 52334870821 and 52334908122                                          | "Lint, type check and scripts" fails in both. The log of 52334908122 shows the same two errors. App and server tests pass.                                                       |
| Lint                                | `pnpm lint`                                                                                   | Pass, 441 files                                                                                                                                                                  |
| App tests                           | `pnpm --filter @phon/app test`, Node 26                                                       | 342 Node and 178 Jest tests pass                                                                                                                                                 |
| Server and script tests             | `pnpm --filter @phon/server test`, `pnpm test:scripts`                                        | 1,009 and 28 pass, 159 pass                                                                                                                                                      |
| Privacy                             | `pnpm check:private --range origin/main..HEAD`, and `--stdin` on the PR's title and body      | Pass                                                                                                                                                                             |
| `already-connected` is safe to drop | `git grep` over the server source of every `server-*` tag                                     | In `server-2026-12-23.1` and earlier, in none from `server-2026-12-23.2` on. Nothing outside `docs/reviews` names it now.                                                        |
| A build with no API URL             | Read, plus a throwaway router test with `apiOrigin` throwing, for the church list and Connect | The church list and Connect show their usual failure lines. By reading, the other calls keep their outcomes too: `try-again` for the email calls, `failed` for the sync connect. |
| `URLSearchParams` in the app        | Read Expo's and React Native's versions, ran Expo's                                           | It takes an object and encodes as before. The values are hex and base64url.                                                                                                      |
| Birthdate text                      | The app's Hermes version, macOS build, old against new for every date from 1900 to 2100       | 73,414 dates, no difference                                                                                                                                                      |
| "Not signed in" could not be read   | Throwaway router test with a 401 on first load and on a pull                                  | The list never drew a failed state                                                                                                                                               |
| New and changed tests               | Mutations in scratch copies outside the repository                                            | See "Test quality"                                                                                                                                                               |
| Not run                             | An iPhone or Android phone, a Simulator, an emulator                                          | See item A                                                                                                                                                                       |
| Not run                             | The new assertions against `b45c98e`                                                          | They cover source this branch does not change, so they were checked by mutation instead                                                                                          |

**Overall:** The cuts keep the app's behaviour, and every claim checked about dead code holds. The branch cannot merge yet: the last commit before the merge dropped a type import that is still used, so the type check fails here and in CI. The fix is one word.

## Approach decisions

- Carried forward: a member's own send is settled by its client ID alone, and the app ships no contrast report.
- Carried forward: router tests take the signed-in member and the channel list from `router/signed-in.ts`.
- Carried forward: the maintainer approved every recommendation in the audit's report (review 3, item A). That covers the `already-connected` cut, rows batch02-22 and batch04-13.
- **Overturned:** review 3, finding 1, held the contrast limit with the theme's own muted text pair. Finding 2 below holds it with two fixed greys instead.

## Confirmed Issues

### 1. The type check fails: `slow-network.test.tsx` uses `Member` and no longer imports it — MEDIUM

- **Location:** `apps/app/test/router/slow-network.test.tsx:3`, with the uses at `:616` and `:667`
- **Attribution:** Introduced by `d5d0d46` (phon#163 share the signed-in member in the last three router tests). Its parent and `origin/main` both import `ChannelList, Member, Report` on that line.
- **Real-world trigger:** Every run of `pnpm typecheck`, so every CI run. No member sees it, so it is not HIGH. It blocks the merge.

**Evidence**

```ts
import type { Report } from '@phon/api-types'
const ADMIN: Member = { ...MEMBER, role: 'admin', canCreate: ['open'], canModerate: true }
const NAMED: Member = { ...MEMBER, name: 'Zoë Example' }
```

**Failure mode** `test/router/slow-network.test.tsx(616,16): error TS2304: Cannot find name 'Member'`, and the same at `(667,16)`. Jest and Biome both pass, because neither checks types. The PR body says the type check passes, which is not true at this head.

**Recommended fix**

```diff
-import type { Report } from '@phon/api-types'
+import type { Member, Report } from '@phon/api-types'
```

**Remediation brief**

- **Design intent:** The shared member is a value, `MEMBER` in `router/signed-in.ts`. The type still comes from `@phon/api-types`.
- **Full surface:** Line 3 of that file. The type check reports no other error. `channel-notices.test.tsx` and `channel-send-delivery.test.tsx` do not use the type.
- **Must preserve:** The import of `CHANNELS` and `MEMBER` from `./signed-in`, and both annotations.
- **Do not touch:** The sign-in blocks in this file. They leave routes unanswered on purpose.
- **Proof:** `pnpm --filter @phon/app typecheck` exits 1 now and 0 after. Tried in a scratch copy: it exits 0, and lint passes on the file.

### 2. The contrast limit can move without a test failing, and a better colour would fail the test — LOW

- **Location:** `apps/app/test/theme.test.ts:211-215`
- **Attribution:** Introduced by `fb536a4` (phon#163 make the contrast and settle tests fail where they should), which applied review 3's recommended diff as written. The weakness is in that diff.
- **Real-world trigger:** Someone edits `TEXT_CONTRAST`, or darkens the muted text of the default theme. LOW, capped: tests only, with no user path.

**Evidence**

```ts
it('fails text below 4.5:1', () => {
  assert.throws(() => checkAA(light, 'mutedForeground', 'muted', 'muted text on muted'), {
    code: 'ERR_ASSERTION',
  })
})
```

**Failure mode** That pair measures 4.14:1. With `TEXT_CONTRAST` at 4.2, 4.4, 4.49, 4.55 or 4.6, `theme.test.ts` still passes. In the other direction, changing the muted text to `#526064` (5.86:1, which meets AA) makes this the only test that fails. The PR body says the test "now fails if its own limit or formula changes". For the limit that is only partly true.

**Recommended fix**

```diff
   it('fails text below 4.5:1', () => {
-    assert.throws(() => checkAA(light, 'mutedForeground', 'muted', 'muted text on muted'), {
+    const onWhite = (mutedForeground: string): ResolvedTheme => ({
+      ...light,
+      tokens: { ...light.tokens, mutedForeground, muted: '#ffffff' },
+    })
+    assert.throws(() => checkAA(onWhite('#777777'), 'mutedForeground', 'muted', '4.48:1'), {
       code: 'ERR_ASSERTION',
     })
+    checkAA(onWhite('#767676'), 'mutedForeground', 'muted', '4.54:1')
   })
```

**Remediation brief**

- **Design intent:** The sweeps below this test guard every text and surface pair the app draws. Their limit needs a check from outside the palette, so the greys are fixed: `#777777` on white is just under 4.5:1 and `#767676` is just over.
- **Full surface:** `apps/app/test/theme.test.ts:211-215`. `ResolvedTheme`, `light` and `checkAA` are already in scope.
- **Must preserve:** `checkAA` itself stays under test, and it must still throw. The three known ratios at `:206-208` and all the sweeps stay. The diff drops the check that the theme's muted pair is under AA, on purpose: no screen draws it.
- **Do not touch:** The unrounded comparison in `checkAA`, which review 3 dismissed.
- **Proof:** Set `TEXT_CONTRAST` to 4.4, then to 4.6, and run `cd apps/app && node --test test/theme.test.ts` each time. It passes now and must fail after. Put 4.5 back. Tried in a scratch copy: 3, 4.2, 4.4, 4.55 and 4.6 fail and 4.5 passes. 4.49 still passes, since the greys measure 4.48 and 4.54. Lint and types pass.

### 3. Comment hygiene — LOW (aggregated)

- `apps/app/test/router/fakes.ts:70`: "a reserved name (RFC 2606), as in the node tests." → "a reserved name (RFC 2606)." This branch took that origin out of the only two Node tests that used it.
- `README.md:272`: "so the app shows each message it stored a second time" → "so the app shows each text message it stored a second time". A photo or a GIF adds no waiting copy, so it shows once.

## Needs Further Investigation

### A. Does the birthdate read the same on a phone?

The Birthdate screen now writes its date through the platform's date formatting. The text matched in Node and in the macOS build of Hermes. Android's Hermes formats dates through Android's own library, and nothing here ran it. The PR says so too, and the audit row (batch03-11) asks for one check on both platforms. To settle it, open Birthdate on an iPhone and on an Android phone as a person with a birthdate on file, and look for the form "March 4, 2010". The same text is expected, but that is inferred.

## Reviewed and Dismissed

- `api` in `sign-in.ts` is `async` though a plain function would pass the tests: it makes the comment's "it rejects" true, and each caller awaits it inside its own `try`.
- The late or replaced session on a 401: `clearSession` drops the token before its first `await`, and the list's cleanup discards an answer that comes after it unmounts.
- An older server's 409 `already-connected` now reads as "Could not sign in": only a rollback past `server-2026-12-23.2` meets it, and the README now rules that out.
- The rollback limit is not enforced by `check-rollback-target.mjs`: review 4 left that script alone on purpose, and the README lists what the workflow refuses.
- "in mist light" in `list-row.tsx`: 4.14:1 in light and 6.06:1 in dark, so the comment is right.
- `channel-preview.ts` keeps its month and weekday tables (batch04-16): the audit calls that cut "barely worth it", and it saves no lines.
- The three router tests that moved to `signed-in.ts` prove the same as before: the member, the channel and the answer order are identical.
- The `asked` check in `push-registration.test.tsx` repeats the constant: it reads what reached the phone's API, and review 5 chose that place.

## Minor / nits

- `apps/app/app/index.tsx:163-165`: with one failure text left, the `message` in the failed state and the string in `pullFailure` can only ever hold `LOAD_FAILED`. A flag would do. It works as it is.
- `apps/app/app/birthdate.tsx:202`: no test fails when `timeZone: 'UTC'` goes, unless it runs at about UTC+12 or further east. The line "You entered ..." has no test of its date either.
- `apps/app/src/api/sign-in.ts:168`: leaving `code_challenge` out of the start URL passes every sign-in test, since the fake reads only `state`.
- `apps/app/test/app-icon.test.ts:75`: `oklch()` or `fill:red` inside a `<style>` element would pass. Refusing `<style` would close both.
- `apps/app/test/stub-fetch.ts` still calls its field `url`, though these tests now pass a path.

## Prior-review closure

The branch carries the fixes for reviews 3, 4 and 5.

| Review and finding        | State                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------- |
| 3, finding 1              | Partly fixed. The formula is held. The limit is held only from below 4.14 (finding 2). |
| 3, findings 2, 3 and 4    | Fixed                                                                                  |
| 4, finding 1              | Fixed, with one word too wide (finding 3)                                              |
| 5, findings 1, 4, 5 and 6 | Fixed                                                                                  |
| 5, finding 2              | A change to the body of PR #172, not checked here                                      |
| 5, finding 3              | Fixed, and it caused finding 1                                                         |

## Test quality

Tests added: 1 ("fails text below 4.5:1"). Extended: 4 (the grey ratio, the settle test, the permission request and the icon pattern). Tautology shapes: 0. Removal tests: 0. Copy tests: 0.

| Mutation                                           | Result                                      |
| -------------------------------------------------- | ------------------------------------------- |
| Contrast exponent at 2.2, 2.35, 2.39, 2.41 and 2.5 | Caught                                      |
| `TEXT_CONTRAST` at 3                               | Caught                                      |
| `TEXT_CONTRAST` at 4.2, 4.4, 4.49, 4.55 and 4.6    | **Survives** (finding 2)                    |
| The settle ignores `message`, or ignores `updated` | Caught                                      |
| `allowAlert` or `allowSound` removed               | Caught                                      |
| `api` drops the API origin                         | Caught                                      |
| The `not-eligible` branch removed                  | Caught by the age rule test, as the PR says |
| `hwb()` in the icon                                | Caught                                      |

## Before opening the PR

- **CI readiness:** PR #174 is already open and red. Finding 1 turns the type check green.
- **Commit hygiene:** Commit this doc. There are no repro files: finding 1 proves itself with the type check, and finding 2 with a one-number edit.
- **Likely reviewer asks:** The two "Checked" claims in the PR body (the type check and the contrast limit), and item A.

## Verdict

**Not ready.** 0 CRITICAL, 0 HIGH, 1 MEDIUM, 2 LOW. The gate is finding 1: fix it, and run the type check again. Findings 2 and 3 are a few lines and fit this branch, or can follow. Item A needs a phone and does not block.

## Remediation

| Finding | State                              | Commit    | Proof                                                                                      |
| ------- | ---------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| 1       | Fixed                              | `4658546` | `pnpm --filter @phon/app typecheck` exited 1 before and 0 after. `pnpm typecheck` exits 0. |
| 2       | Left for the next part of phon#163 |           | LOW                                                                                        |
| 3       | Left for the next part of phon#163 |           | LOW                                                                                        |
