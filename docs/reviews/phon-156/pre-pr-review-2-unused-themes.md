# Pre-PR review: phon#156 Drop the six unused colour bases (adversarial)

**Branch:** `phon-156-unused-themes` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `4752fb5b898336daa937f809248f3b5e50393634` (phon#156 pre-PR review 1), with no uncommitted changes and no untracked files. 5 files, +256 / −393
**Reviewed against:** the brief for this branch (three criteria, quoted below), issue phon#156, `AGENTS.md` and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

The brief's criteria:

1. The six unused bases, and the test lines that only swept them, are gone.
2. Every colour the app shows is the same as before.
3. The source and conversion note stays, so a base can be made again.

## What was verified and how

"Copy" means a temporary copy of `apps/app` from HEAD or from the merge-base ("the base"), since deleted.

| Check                                                                          | Method                                                                                                                                                  | Result                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Setup: app suite on the branch head                                            | `pnpm test` in `apps/app`                                                                                                                               | 332 node tests and 180 router tests pass |
| Setup: types, lint, private terms                                              | `pnpm --filter ./apps/app typecheck`, `biome check` on the theme folder and its test, `pnpm check:private` with and without `--range origin/main..HEAD` | No errors                                |
| Attack 1: a colour or theme value differs from the base                        | Resolved 450 combinations of choice, phone scheme, font scale and accent on both versions, and compared each full result, key order included            | Held                                     |
| Attack 2: a screen that changes its resolved tokens changes the shared palette | Overwrote `background` on each of those 450 results, then read `MIST`                                                                                   | Held                                     |
| Attack 3: the note is not enough to make a base again                          | Followed the note from the pinned upstream file, and compared all seven bases, 36 values each, with `MIST` and the base's `BASES`                       | Held                                     |
| Attack 4: the removed test lines also guarded mist                             | Broke one mist colour at a time and ran the theme tests on each version                                                                                 | **Broke** (finding 1)                    |
| Attack 5: a caller still needs a removed name or field                         | `git grep` for the removed names, plus the type check                                                                                                   | Cleared                                  |
| Attack 6: a stored or served church theme still carries `base`                 | `git grep` for every reader and writer of `ChurchTheme`                                                                                                 | Cleared                                  |
| Attack 7: two writers, a retry or a failed call                                | Read the changed units                                                                                                                                  | Cleared                                  |

**Overall:** Every colour is the same as before, the six bases are gone, and the note does rebuild a base. The one break is in the tests: the removed sweep also checked mist, so a malformed mist border, input or ring colour now passes the whole theme test file. It is a LOW follow-up, and nothing blocks the pull request.

## Confirmed Issues

### 1. A malformed mist colour now passes the theme tests — LOW

- **Location:** `apps/app/test/theme.test.ts:58` (the test that replaced the sweep)
- **Attribution:** introduced. `git show e243281e9a461e549af774c10320bf6f7a391df8:apps/app/test/theme.test.ts` holds the sweep at lines 90 to 105, with `mist` in its `BASE_NAMES` list (line 33). `2a56804` (phon#156 Drop the six colour bases no church can have) removed it.
- **Real-world trigger:** someone edits `mist.ts` by hand, or adds a base from the note, and drops a digit. No member meets this today, since every shipped value is right (attack 3). LOW, capped for want of a user path: upgrade if a malformed value is ever found in `mist.ts`.

**Evidence** — the base asserted this for each base, mist included, in both modes:

```ts
for (const token of COLOUR_TOKENS) {
  assert.match(resolved.tokens[token], HEX, `${base} ${resolved.mode} ${token}`)
}
```

The branch keeps only two `notEqual` checks, on `background` and `foreground`.

**Failure mode** — a sweep gave each of the 36 mist values three malformed forms (`#12345`, `#zzzzzz` and an empty string), 108 in all, and ran `theme.test.ts` and `app-icon.test.ts` on each version. The two versions disagreed on 30: the base failed each one, and the branch passed it.

- `border`, `input` and `ring` pass in all three forms, in both modes, because no contrast check reads them.
- Many text and surface colours pass one digit short, `destructive` in light among them, because the contrast helper reads the short last pair as a small number.

React Native's own colour parser returns `null` for `#e7000`, `#e3e7e` and `#zzzzzz`, so such a value is not a colour on the phone. With light `border`, `input` and `ring` all malformed in a copy, the 180 router tests and `tsc --noEmit -p .` passed too. Of the 318 node tests that ran there, 316 passed. The other two files, `chat-patch-worklets.test.ts` and `notification-channels.test.ts`, failed for files the copy lacked, failed the same way with the right colours, and name neither the theme nor mist.

**Recommended fix** — put the format check back for the one base that remains, over every colour the theme resolves:

```diff
--- a/apps/app/test/theme.test.ts
+++ b/apps/app/test/theme.test.ts
@@
 // right to a finger; a Simulator/device walk covers visual rendering.
+const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i
 // WCAG 2.1 SC 1.4.11 Non-text Contrast (3:1 minimum for UI components and graphical objects).
@@
     assert.notEqual(light?.tokens.foreground, dark?.tokens.foreground)
   })
 
+  it('gives every colour in both modes a six or eight digit hex value', () => {
+    for (const choice of ['light', 'dark'] as const) {
+      const { tokens } = resolveTheme({ church: DEFAULT_THEME, choice, scheme: null })
+      for (const [token, value] of Object.entries(tokens)) {
+        if (typeof value === 'string') assert.match(value, HEX, `${choice} ${token}`)
+      }
+    }
+  })
+
   it('chooses mode from explicit Light/Dark override or falls back to phone scheme and light default', () => {
```

This diff ran in a copy: the 20 theme tests, `tsc --noEmit -p .` and the biome check passed, and all five broken colours in the repro were caught.

**Remediation brief**

- **Design intent:** `mist.ts` holds the 18 shadcn colours per mode, converted by hand from upstream. `resolveTheme` spreads them, replaces `primary` and `primaryForeground` with the church accent, and adds `primaryText`, `mention` and `primarySoft`. Every colour must be a hex value of six digits, or eight with alpha. The type is `string`, so only a test can hold that.
- **Full surface:** `apps/app/test/theme.test.ts` alone. `apps/app/src/theme/mist.ts:37` and `apps/app/src/theme/theme.ts:141` are what it reads, and neither changes.
- **Must preserve:** the fix removes no line. Keep `gives light and dark their own surfaces`, the contrast tests, and the ability to hold eight digits (dark `border` and `input` carry alpha). The non-colour tokens (`radius`, `spacing`, `type`, `iconSize`) are numbers or objects, and the `typeof` check skips them. A colour that resolves to a non-string would be skipped too, and the type check covers that case.
- **Do not touch:** the values in `mist.ts`, which are right (attack 3 in Reviewed and Dismissed). Do not assert exact hex values: `.claude/rules/testing.md` rule 2 forbids mirrors of the colour objects. A format check is not one.
- **Proof:** `node docs/reviews/phon-156/repro/broken-base-colour.mjs` from the repo root. It exits 1 now, with "5 of 5 broken colours pass the theme tests", and must exit 0 after the fix. It works in a temporary folder that it deletes, and holds two controls: the right colours must pass, and a garbage background must fail.

## Reviewed and Dismissed

- Attack 1, a colour or theme value differs from the base: held: all 450 resolved themes are equal, `MIST` equals the base's `BASES.mist`, and `DEFAULT_THEME` differs only by the removed `base` field.
- Attack 2, a change to resolved tokens reaches the shared palette: held: `MIST` kept its values after each of the 450 overwrites.
- Attack 3, the note cannot rebuild a base: held: the pinned upstream link answered, and its steps gave all 36 values of each of the seven bases, with no mismatch.
- Attack 5, a caller still needs `BASES`, `BaseName`, `bases.ts` or `church.base`: cleared: `apps/app/src/theme/theme.ts:2`, the only import of the palette, and no tracked file outside `docs/reviews/` names a removed one.
- Attack 6, a stored or served church theme still carries `base`: cleared: `apps/app/src/theme/use-theme.ts:16`, the app only ever resolves `DEFAULT_THEME`, and nothing under `apps`, `packages` or `scripts` stores or sends a `ChurchTheme`.
- Attack 7, concurrency and failure paths: cleared: `apps/app/src/theme/theme.ts:141`, the changed units are constants and a synchronous function with no shared state, network or storage.

## Verdict

One proven break, LOW: a follow-up, not a merge blocker. No break of MEDIUM or higher.
