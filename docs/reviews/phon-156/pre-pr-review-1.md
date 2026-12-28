# Pre-PR review: phon#156 Drop the six colour bases no church can have

**Branch:** `phon-156-unused-themes` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `2a568045ec8437bf7f82a63a51dd7ece49fb99b8` (phon#156 Drop the six colour bases no church can have), with no uncommitted changes and no untracked files. 4 files, +93 / −393
**Reviewed against:** the brief `brief-themes.md` (handed over by the asking session, outside the repository; its three criteria are quoted below), issue phon#156 (closed), `AGENTS.md`, `.claude/rules/` and the global rules
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 1 code-review agent + verify pass

The brief's criteria:

1. "The six unused bases, and the test lines that only swept them, are gone."
2. "Every colour the app shows is the same as before."
3. "The source and conversion note stays, so a base can be made again."

## What was verified and how

Runs that changed a file used a throwaway copy of HEAD or of the merge-base ("the base"), never this tree.

| Check                                                   | Method                                                                                                                                                                        | Result                                                                                                                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Criterion 1: nothing refers to a removed base           | `git grep -nIwiE` for the six names, `bases`, `BaseName`, `BaseColours` and `bases.ts`, over the whole tree but the lockfile                                                  | Held. The only hits for a removed name are a person called "Stone" in tests, "neutral tint" in a test name, and old review docs. `BaseColours` is the token type and is still used |
| Criterion 1: only the lines that swept the six are gone | Read of the test diff, then finding 1's faults on both sides                                                                                                                  | Not fully met: the removed check also covered `mist` (finding 1)                                                                                                                   |
| Criterion 2: colours unchanged                          | `resolveTheme` from both sides, serialized and compared over 2 accents × 3 choices × 5 phone schemes × 5 font scales, plus `BASES.mist` against `MIST` and the default accent | Held. 150 of 150 identical, and so are the base values and the accent                                                                                                              |
| Criterion 3: the note still works                       | Fetched shadcn's `themes.ts` at the pinned commit and ran the conversion the note describes on its `mist` entry                                                               | Held. 36 of 36 values match                                                                                                                                                        |
| App node tests                                          | `node --test 'test/*.test.ts'` in `apps/app`                                                                                                                                  | 332 pass                                                                                                                                                                           |
| App router tests                                        | `jest` in `apps/app`                                                                                                                                                          | 180 pass, 20 suites                                                                                                                                                                |
| Types, lint                                             | `pnpm typecheck` in `apps/app` (both projects), `pnpm lint`                                                                                                                   | Pass                                                                                                                                                                               |
| Privacy                                                 | `pnpm check:private --range origin/main..HEAD`, before this doc existed                                                                                                       | No finding printed                                                                                                                                                                 |
| Malformed colours                                       | 6 `mist` tokens × 2 bad values, one at a time, all 332 node tests on both sides                                                                                               | The base caught 12 of 12. HEAD caught 5 of 12 (finding 1)                                                                                                                          |
| New test at the base                                    | HEAD's `theme.test.ts` run in the copy of the base                                                                                                                            | Passes there, as expected for half of an older test (finding 2)                                                                                                                    |
| Not run                                                 | Server tests, `pnpm test:scripts`, a Simulator walk                                                                                                                           | No file under `apps/server` or `scripts/` changed, and the resolved themes are identical                                                                                           |

**Overall:** The removal is clean and no colour changes. The one real gap is in the tests: the check that every colour is well formed also covered `mist`, and it went out with the six. No user meets it today, since all 36 values are correct, so it is LOW. The fix is a few lines and is worth making in this branch.

## Approach decisions

- Colour format is checked on the output of `resolveTheme`, for each string token, as the removed sweep did. There is no hand-kept token list, so a new colour token is covered without an edit.

## Confirmed Issues

### 1. A malformed colour in the base the app uses no longer fails a test — LOW

- **Location:** `apps/app/test/theme.test.ts:58`
- **Attribution:** introduced. The removed test, `resolves every base in both modes to valid hex tokens with distinct light and dark surfaces`, is in the base's `theme.test.ts`, and `2a56804` deletes it. `mist` was one of the seven names it looped over.
- **Real-world trigger:** a maintainer edits a `mist` value, or converts another base by the note, and drops a digit or leaves a value in OKLCH. LOW, capped: no user path exists today, since all 36 values match their source. Upgrade to MEDIUM if a change that edits these values is planned; check with `git log origin/main.. -- apps/app/src/theme/mist.ts` on that branch.

**Evidence**, from the base:

```ts
for (const token of COLOUR_TOKENS) {
  assert.match(resolved.tokens[token], HEX, `${base} ${resolved.mode} ${token}`)
}
```

**Failure mode**: the tokens are typed `string`, so the type check accepts anything. The contrast tests read each channel with `parseInt`, which accepts a shortened one, and no contrast test covers `border`. These faults pass all 332 node tests on HEAD, and each failed at least one on the base:

- `border` as `#12345` or `oklch(1 0 0 / 10%)`, in light and in dark
- light `foreground` as `#12345`
- light `destructive` as `#12345`
- dark `muted` as `#12345`

That is 7 of the 12 faults tried. The other 5 still fail on HEAD: `oklch(1 0 0 / 10%)` in dark `background`, light `foreground`, light `destructive` and dark `muted`, and `#12345` in dark `background`.

The commit message has no body, and pull request #186 says only that "the test that swept them" goes, so neither says that the check on `mist` goes too.

**Recommended fix**: this diff also closes finding 2 and separates two comments that now read as one.

```diff
 // What these tests cannot observe: how colours look on a phone screen or whether a control looks
 // right to a finger; a Simulator/device walk covers visual rendering.
+
+const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i
 // WCAG 2.1 SC 1.4.11 Non-text Contrast (3:1 minimum for UI components and graphical objects).
 const NON_TEXT_CONTRAST = 3
```

```diff
-  it('gives light and dark their own surfaces', () => {
-    const [light, dark] = (['light', 'dark'] as const).map((choice) =>
-      resolveTheme({ church: DEFAULT_THEME, choice, scheme: null }),
-    )
-    assert.notEqual(light?.tokens.background, dark?.tokens.background)
-    assert.notEqual(light?.tokens.foreground, dark?.tokens.foreground)
+  it('gives every colour in both modes as #rrggbb or #rrggbbaa', () => {
+    for (const choice of ['light', 'dark'] as const) {
+      const { tokens } = resolveTheme({ church: DEFAULT_THEME, choice, scheme: null })
+      const colours = Object.entries(tokens).filter(([, value]) => typeof value === 'string')
+      assert.ok(colours.length > 0)
+      for (const [token, value] of colours) {
+        assert.match(String(value), HEX, `${choice} ${token}`)
+      }
+    }
   })
```

This was run in a scratch copy: all 332 node tests pass, types and lint pass, and all 12 faults are caught.

**Remediation brief**

- **Design intent:** `resolveTheme` spreads `MIST[mode]` and lays the church's accent over it. Every colour a screen reads is a string token of its result, and every other token is a number or an object. Correct behaviour: each string token is `#rrggbb` or `#rrggbbaa`, in both modes.
- **Full surface:** `apps/app/test/theme.test.ts:32` (the constant) and `apps/app/test/theme.test.ts:58` (the test). No source file changes.
- **Must preserve:** the other 18 tests in `theme.test.ts`. The two `notEqual` lines are dropped on purpose, for the reason in finding 2. The check asserts a format, never a value, which `.claude/rules/testing.md` rule 2 requires. It does not see `mist`'s own `primary` and `primaryForeground`, since the accent always replaces them, and the removed test did not either.
- **Do not touch:** the values in `apps/app/src/theme/mist.ts`, and `BaseColours` (see "Reviewed and Dismissed").
- **Proof:** `node docs/reviews/phon-156/repro/malformed-colour.mjs`, from the repository root. It exits 1 now and names three faults that pass. With the fix it exits 0. Then `pnpm --filter @phon/app test`.

### 2. The rewritten surfaces test repeats what the contrast tests already hold — LOW

- **Location:** `apps/app/test/theme.test.ts:58`
- **Attribution:** introduced as a test of its own by `2a56804`. Its two assertions were part of the test it replaces.
- **Real-world trigger:** none for a user. It costs a reader a test that adds nothing, against `tests-state-a-rule` ("One rule, one test").

**Evidence**

```ts
it('gives light and dark their own surfaces', () => {
```

**Failure mode**: the test can go red, but not alone with today's colours. With `...MIST.light` or `...MIST.dark` used for both modes, and this test taken out, 5 contrast tests in the same file still fail. No single background gives 4.5:1 under both `#07252d` and `#55b3c9`, the accent's two text colours.

**Recommended fix**: replace it with the test in finding 1. That diff does both.

**Remediation brief**

- **Design intent:** light and dark must each be readable. The contrast tests hold that against the real accent, and they fail when the modes share one set of colours.
- **Full surface:** `apps/app/test/theme.test.ts:58`, the same edit as finding 1.
- **Must preserve:** `passes AA contrast for core theme and chat surfaces in both modes`, and the other contrast tests in that `describe`, since they now carry this rule.
- **Do not touch:** `chooses mode from explicit Light/Dark override or falls back to phone scheme and light default`. It holds a different rule.
- **Proof:** in a scratch copy with finding 1's fix, change `...MIST[mode]` to `...MIST.light` in `apps/app/src/theme/theme.ts` and run `node --test test/theme.test.ts` in `apps/app`. 5 tests fail.

### 3. Comment hygiene — LOW (aggregated)

- `apps/app/src/theme/mist.ts:36`: `/** The mist base, per mode. */` → delete. The name, the type and the file's header say it.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `BaseColours` keeps its name with one base left: it is still the type of a shadcn base's tokens, `ColourTokens` extends it, and another base would use it.
- `ChurchTheme` is now an object with one field: it is the seam where a church's own accent goes, and its callers pass it whole. Flattening it would change `use-theme.ts`, `render-icons.ts` and two test files for no gain.
- "in mist light" in `theme.ts:208`, `list-row.tsx:289` and `reaction-pill-colours.ts:9`: still true, since mist is the base.
- Old review docs under `docs/reviews/` name `bases.ts` and "all 7 bases": they are records of their time and stay.
- `docs/design/references.md:3` says "mist base, the default teal accent": still right.

## Minor / nits

- `apps/app/test/theme.test.ts:78`: `ChurchTheme` holds only `accent`, so `...DEFAULT_THEME` in `custom` is fully overwritten. `{ accent: { ...DEFAULT_THEME.accent, fill: '#b91c1c' } }` says the same.
- `input` and `ring` in `mist.ts` have no use found outside `apps/app/src/theme/`, though the comment at line 14 says "the app uses" them. This is on the base too, and outside this brief.

## Test quality

Tests added: 1, a rewrite of an older test. Green against the base: 1, and it is finding 2. It is no earlier finding's proof: `git log -S` puts the older test's name in `4bd68d9` (phon#63 Trim brittle style, hex, constant-mirror, and prose app unit tests), a trim. Removal tests: 0. Tautology shapes: 0.

## Before opening the PR

- **CI readiness:** app tests, types and lint pass here. Server and script tests were not run in this review.
- **Commit hygiene:** the tree is clean but for this doc and its `repro/` folder.
- **Likely reviewer asks:** pull request #186 is already open. If finding 1 is not fixed, its text should say that the format check on `mist` goes too.

## Verdict

**Ready with follow-ups.** No finding is MEDIUM or higher, so nothing blocks the merge. Findings 1 and 2 are one small edit to one test file, and making it in this branch is better than a follow-up, since finding 1 is where the branch goes past the brief's first criterion.
