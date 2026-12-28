# Pre-PR review: phon#163 Cut the app code that nothing needs

**Branch:** `phon-163-app-source` vs `origin/main` (merge-base `5305cee`, Merge pull request #169 from nick-vogel/phon-162-settled-repros)
**Reviewed at:** HEAD `584f107` (Merge remote-tracking branch 'origin/main' into phon-163-app-source; branch commits `f08309f`, `7442505`, `4b9c451`) + 0 files with uncommitted changes, 23 files total, +102 / −319. A fresh review of the whole branch. Reviews 1 and 2 in this folder cover the scripts part, PR #170.
**Reviewed against:** phon#163, parent phon#156, the app rows of the audit's `ledger.csv` and `report.md`, the approach decisions in `docs/reviews/phon-75/pre-pr-review-3.md`, `AGENTS.md`, `.claude/rules/`, the global rules, and the body of PR #171
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, 2 code-review agents + verify pass

## What was verified and how

| Check                          | Method                                                                                                     | Result                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, privacy           | `pnpm lint`, `pnpm --filter @phon/app typecheck`, `pnpm check:private --range origin/main..HEAD`           | Pass                                                                                                                                                                                                                  |
| App tests                      | `pnpm test` in `apps/app`                                                                                  | 359 Node and 179 Jest tests pass. Jest's "worker process has failed to exit gracefully" warning is also in the CI logs of `phon-160-sign-out-limit` and `phon-161-unneeded-effects`, so this branch did not bring it. |
| PR checks                      | `gh pr checks 171`                                                                                         | Lint, app and server tests pass                                                                                                                                                                                       |
| Client ID on every copy        | Read each path in `apps/server/src/channel.ts` that sends an author their message: 240, 486, 657, 840, 983 | Holds. Each uses `withClientId`.                                                                                                                                                                                      |
| First server with client IDs   | `git tag --contains` on `ab9b224` and `9baafdf`                                                            | Both are in `server-2026-12-23.2` and not in `.1`, as the commit says                                                                                                                                                 |
| A merge that drops the ID      | Made `mergeMessages` strip `clientId` in a scratch checkout                                                | Caught by one test in `channel-send-delivery.test.tsx`                                                                                                                                                                |
| Settling by text restored      | Put the old branch back for `message` frames                                                               | Caught by "with no client ID settles no send, even one with the same text"                                                                                                                                            |
| Contrast sweep                 | Logged every pair and limit the sweep checks at both commits                                               | Identical: 80 calls, 38 unique. The lowest ratio held to 4.5 is 4.611, so no longer rounding first changes no result.                                                                                                 |
| Contrast sweep can fail        | Made four colours too weak, one at a time                                                                  | Each failed it                                                                                                                                                                                                        |
| `resolveTheme`                 | Compared both versions over 168 combinations of base, mode, scheme and font scale                          | Identical apart from `contrast`                                                                                                                                                                                       |
| `initials`                     | Compared both versions on 847,845 names                                                                    | No difference                                                                                                                                                                                                         |
| Picked photo fields            | Followed the attachment through the patched chat library, `onPick` and `postImage`                         | Only `type` and `uri` are read                                                                                                                                                                                        |
| Transparent photo format       | Saved the transparent copy as PNG in a scratch checkout                                                    | Caught by the transparent PNG test                                                                                                                                                                                    |
| EAS project ID                 | Read the installed `getExpoPushTokenAsync.js`                                                              | The same two lookups in the same order. A missing ID throws, and the `catch` in `push.ts` answers null.                                                                                                               |
| Composer notice                | Read `area`, the new `useMemo` and the early returns in `[channelId].tsx`                                  | `area` is memoised, the hook is above every early return, and the element type stays the same, so nothing remounts                                                                                                    |
| Cut props, style and re-export | `git grep` for callers                                                                                     | None left                                                                                                                                                                                                             |
| New and changed tests          | Mutations of the code and of the test's own ratio function                                                 | No removal tests. Three mutations survive: findings 1 and 2.                                                                                                                                                          |
| Server tests                   | Not run here                                                                                               | No server file changes. CI ran them on the PR.                                                                                                                                                                        |
| Phone or simulator run         | Not run                                                                                                    | The push token request and the photo picker on a real phone are unchecked                                                                                                                                             |

**Overall:** The cuts hold. No regression was found, and the one intended behaviour change does what the commit says. Four LOW findings remain, all about tests, leftovers and comments. One question is for the maintainer: the audit marked the text fallback as their decision, and no record of that decision was found.

## Approach decisions

- A member's own send is settled by its client ID alone. This overturns the two decisions in `docs/reviews/phon-75/pre-pr-review-3.md`, that `mergeMessages` keeps a held client ID and that `settleByFrame` falls back to the text on `message` frames. The servers those served are older than `server-2026-12-23.2`. See item A.
- Contrast ratios are worked out in `apps/app/test/theme.test.ts` from the resolved tokens, and the app ships none.

## Confirmed Issues

### 1. The contrast test no longer pins its limit or its brightness curve — LOW

- **Location:** `apps/app/test/theme.test.ts:205-208`
- **Attribution:** Introduced by `7442505` (phon#163 work out the contrast ratios in the theme test, not in the app). The removed test, "reports failing pairs honestly rather than passing low-contrast combinations", failed on both mutations below.
- **Real-world trigger:** None today, since the constants are right. It needs a later edit of the test's own constants. LOW, capped: no user path.

**Evidence**

```ts
it('works out the ratio of known colours', () => {
  assert.equal(contrastRatio('#000000', '#ffffff').toFixed(2), '21.00')
  assert.equal(contrastRatio('#ff0000', '#ffffff').toFixed(2), '4.00')
})
```

**Failure mode**

Every channel here is 0 or 255, which gives 0 or 1 whatever the exponent. With the exponent at 3.4, or `TEXT_CONTRAST` at 3, `theme.test.ts` still passes. The sweep would then accept colours that fail AA.

**Recommended fix**

```diff
     assert.equal(contrastRatio('#ff0000', '#ffffff').toFixed(2), '4.00')
+    assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54')
+  })
+
+  it('fails text below 4.5:1', () => {
+    assert.throws(() => checkAA(light, 'mutedForeground', 'muted', 'muted text on muted'), {
+      code: 'ERR_ASSERTION',
+    })
   })
```

**Remediation brief**

- **Design intent:** The sweep is the guard on every text and surface pair the app draws. It works out each ratio itself, so its formula and its limit need values from outside the formula. Muted text on the muted surface is 4.14:1 in light, a real pair under the limit that no screen draws.
- **Full surface:** `apps/app/test/theme.test.ts:205-208` only. `checkAA` and `light` are in scope there.
- **Must preserve:** The two known ratios, and every pair in the sweeps below them.
- **Do not touch:** The unrounded comparison in `checkAA`. See the rounding dismissal.
- **Proof:** `node docs/reviews/phon-163/repro/surviving-mutants.mjs` prints "NOT CAUGHT" for finding 1 twice now. Both must read "caught". The diff was tried in a scratch checkout: both caught, and the test file, lint and types pass.

### 2. No test fails when a new message stops settling its send by frame — LOW

- **Location:** `apps/app/test/pending-sends.test.ts:46-50`
- **Attribution:** Pre-existing, exposed. At the base the positive test used an `updated` frame too, and the router test "an echo from a server that sends no client ID back still settles the send" failed when `message` frames were ignored. `f08309f` (phon#163 drop the app's fallbacks for a server that echoes no client ID) rightly removes that router test.
- **Real-world trigger:** None. The effect at `apps/app/app/channels/[channelId].tsx:527-531` settles the same send from the message list. LOW, capped: no user path.

**Evidence**

```ts
it('settles the send with its client ID', () => {
  const frame = { type: 'updated', message: stored({ clientId: SENT.clientId }) } as const
```

**Failure mode**

With `settleByFrame` accepting only `updated` frames, all 359 Node and 179 Jest tests pass. The new "with no client ID settles no send" test covers `message` frames, but only that they settle nothing, so it passes too.

**Recommended fix**

```diff
-    const frame = { type: 'updated', message: stored({ clientId: SENT.clientId }) } as const
+    for (const type of ['message', 'updated'] as const) {
+      const frame = { type, message: stored({ clientId: SENT.clientId }) }

-    assert.deepEqual(settleByFrame([SENT], frame, 'person-1'), [])
+      assert.deepEqual(settleByFrame([SENT], frame, 'person-1'), [], type)
+    }
```

**Remediation brief**

- **Design intent:** A member's own stored message settles their pending send by client ID, whether it arrives as a new message or as an update.
- **Full surface:** `apps/app/test/pending-sends.test.ts:46-50`. It mirrors the loop at lines 52-58.
- **Must preserve:** The `updated` case, which is the red to green proof of phon-75 review 3 finding 2.
- **Do not touch:** The settling effect in `[channelId].tsx`. It covers an echo that arrives before `/me` answers.
- **Proof:** `node docs/reviews/phon-163/repro/surviving-mutants.mjs` prints "NOT CAUGHT" for finding 2 now, and must read "caught". With findings 1 and 2 both fixed it exits 0. Tried in a scratch checkout.

### 3. The photo type and name cut leaves two unused inputs behind — LOW

- **Location:** `apps/app/src/api/client.ts:313`, `apps/app/app/channels/[channelId].tsx:790`, `apps/app/test/router/photo-upload.test.tsx:119-123`
- **Attribution:** `postImage`'s `mimeType` is pre-existing, exposed: it was already unread, and `4b9c451` (phon#163 cut the app code that nothing needs) removed the picked photo's copy of it. The audit's row for that cut names the `postImage` line as part of it. The test helper's `name` is introduced: the same commit removed the assertions that used it.
- **Real-world trigger:** None at run time. A reader would think the type passed for a GIF decides how it uploads.

**Evidence**

```ts
image: { uri: string; mimeType?: string },
await postImage(channelId, { uri, mimeType: 'image/gif' }, '', asked)
async function pick(path: string, name: string) {
```

**Failure mode**

`postImage` reads `image.uri` alone, and `imagePart` types the upload by its bytes. `pick` uses `name` only for `fileName`, which `image-picker.ts` no longer reads.

**Recommended fix**

```diff
-  image: { uri: string; mimeType?: string },
+  image: { uri: string },
```

```diff
-          await postImage(channelId, { uri, mimeType: 'image/gif' }, '', asked)
+          await postImage(channelId, { uri }, '', asked)
```

```diff
-async function pick(path: string, name: string) {
+async function pick(path: string) {
-    assets: [{ uri: `file://${path}`, width: 0, height: 0, mimeType: 'image/png', fileName: name }],
+    assets: [{ uri: `file://${path}`, width: 0, height: 0, mimeType: 'image/png' }],
-  const { file, metadata } = await pick(path, 'logo.png')
+  const { file, metadata } = await pick(path)
-  const { metadata } = await pick(path, 'screenshot.png')
+  const { metadata } = await pick(path)
```

**Remediation brief**

- **Design intent:** An upload's type comes from its bytes, because Android's picker can re-encode a file and keep its old extension. No caller's word on the type is used.
- **Full surface:** The three files above. The callers of `postImage` are `[channelId].tsx:763` and `:790`, and `apps/app/test/router/native-image-clients.test.tsx:74`, which passes `uri` alone. The callers of `pick` are its two tests.
- **Must preserve:** `mimeType` on the picker's own asset in the test, which `keepsAsPicked` and `mayBeTransparent` read. Suites: `photo-upload.test.tsx`, `native-image-clients.test.tsx`, `image-part.test.ts`, `photo-size.test.ts`.
- **Do not touch:** The `mimeType` parameters in `apps/app/src/photo-size.ts`.
- **Proof:** `git grep -n mimeType -- apps/app/app apps/app/src` lists only `photo-size.ts` after the fix. Then `pnpm --filter @phon/app typecheck`, and `pnpm --filter @phon/app exec jest photo-upload native-image-clients`. All pass with the diff in a scratch checkout.

### 4. Comment hygiene — LOW (aggregated)

- `apps/app/app/channels/[channelId].tsx:143`: "passed on by the channel bar" → "passed on by the channel list". Pre-existing, and named in the audit (batch03-22). The channel bar is gone.
- `apps/app/app/channels/[channelId].tsx:147`: "The channel bar passes" → "The channel list passes". The same.
- `apps/app/src/ui/list-row.tsx:289`: "which falls under AA on the pressed surface" → "which falls under AA on the pressed surface in mist light". Pre-existing. The ratio is 4.14 in light and 6.06 in dark.

## Needs Further Investigation

### A. Did the maintainer agree to drop the text fallback?

The audit lists it under "Decisions for you" (batch04-11, verdict `owner-decision`), recommends removing it, and notes that it reverses a recorded decision. phon#163 covers only cuts that a second reading could not defend. No approval is recorded on phon#163, phon#156 or PR #171. The removal itself is sound, and it fixes a posted photo's caption removing an unsent message with the same text. The cost is that a rollback to `server-2026-12-23.1` would show stored messages as not sent, which the PR body says. A yes from the maintainer closes this. With a no, put back the `settleByFrame` branch, its router test and the README sentence.

**Answered, 2026-12-28:** yes. The audit's report recommends "Remove" for this row (batch04-11), and the maintainer approved every recommendation in the report. The removal stands.

## Reviewed and Dismissed

- An author's copy without its client ID: every server path adds it.
- A `removed` frame carries no client ID for an author who is not an admin: true, by design in `packages/api-types/src/index.ts`, and the same at the base.
- The contrast ratio is no longer rounded before the comparison: slightly stricter, and no pair is near the limit.
- A posted photo no longer settles an unsent message with the same text: intended, and stated in the commit and the PR.
- With no project ID, the phone is now asked for its device token first: the result is still null, and the token event passes its own token, so there is no loop.
- A new composer notice function when `/me` changes `area`: one redraw, no remount.
- The transparent PNG test no longer names WebP: any other format falls back to JPEG and fails its `hasAlpha` check.
- `Banner` with an empty text would draw an empty alert: no caller or server reason found sends one.
- `ListRow`'s `busy` was not cut, though the audit lists it: Sign out uses it since phon#160.
- The shorter subtitle comment in `list-row.tsx`: the reason stays in `list-row-colours.ts` and at line 289.

## Minor / nits

- The commit `f08309f` and the PR body say a deletion carries the client ID. That is true for an author who is an admin and still sees the deleted message. Any other author gets a `removed` frame without one.
- Other low-risk app source rows in the audit are not in this branch, such as the month name tables (batch03-11, batch04-16) and the query string encoder (batch04-14). The PR says "Part of #163", so nothing is wrong, but the ticket needs them done or dropped with a reason before it closes.

## Test quality

New tests: 1 ("works out the ratio of known colours"). Extended: 1 ("with no client ID settles no send, even one with the same text"), which fails against the base `pending-sends.ts`. The new ratio test checks a helper the base test file did not have, so its proof is by mutation: the 0.05 term and each luminance weight are caught, and the exponent and the limit are not (finding 1). Tautology shapes: 0. Removal tests: 0. Each deleted test covered only the removed fallbacks or the removed report, apart from the two gaps in findings 1 and 2.

## Before opening the PR

- **CI readiness:** PR #171 is already open, green and mergeable.
- **Commit hygiene:** Commit this doc and `repro/surviving-mutants.mjs`.
- **Likely reviewer asks:** The answer to item A, and a phone check that push registration and a photo upload still work.

## Verdict

**Ready with follow-ups.** 0 CRITICAL, 0 HIGH, 0 MEDIUM, 4 LOW. No finding blocks the merge. Get the maintainer's answer to item A before merging. Findings 1 to 4 are small enough for this branch, or can go to a follow-up. The branch claimed no prior review findings.
