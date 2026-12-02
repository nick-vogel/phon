# Pre-PR review: phon#13 Reactions as pills under the message, and a double tap to react

**Branch:** `phon-13-reaction-pills` vs `origin/main` (merge-base `fc159baa38b75760fc02f9e923b0a0b580b160c2`, "Merge pull request #12 from nick-vogel/phon-5-send-always-visible")
**Reviewed at:** HEAD `72716cd` (phon#13 pre-PR review 3 remediation closure table) + 0 files with uncommitted changes, 0 untracked files, 36 files total, +3537 / −17
**Delta under review:** since `bae592d` (phon#13 close-out fix 2: the reaction bar opens far below the message), the HEAD `pre-pr-review-3.md` reviewed: 3 commits (`7b99709` phon#13 pre-PR review 3, `a3ae2b8` phon#13 pre-PR review 3 finding 1: the card keeps its open distance from the bar when the message moves, `72716cd` phon#13 pre-PR review 3 remediation closure table), 5 files, +289 / −12. Code: `patches/@kesha-antonov__react-native-chat@7.2.0.patch` (the `placement.js` hunk), `apps/app/test/router/reaction-bar-placement.test.tsx`, `pnpm-lock.yaml` (the patch hash), 3 files, +75 / −12. Docs: `docs/reviews/phon-13/pre-pr-review-3.md`, `docs/reviews/phon-13/repro/follow-card-over-message.sh`.
**Reviewed against:** `pre-pr-review-3.md` finding 1 (the fix's intent) and its remediation table; `pre-pr-review-1.md` and `pre-pr-review-2.md` headings; phon#13 "Reactions as pills under the message, and a double tap to react" (open); the global rules and the repo's `.claude/rules/public-repository.md`
**Date:** 2026-12-01
**Reviewer:** 1 code-review agent + verify pass

## What was verified and how

| Check                                 | Method                                                                                                                                                                                                                                      | Result                                                                                                                                                                                                                |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed packages match the lockfile | `pnpm install --frozen-lockfile`                                                                                                                                                                                                            | "Already up to date"                                                                                                                                                                                                  |
| Lint                                  | `pnpm lint` (`biome check .`), the command `.github/workflows/ci.yml:59` runs                                                                                                                                                               | **red**: `docs/reviews/phon-13/pre-pr-review-3.md` lines 171 to 175, the closure table is not padded (finding 1). Every other file passes                                                                             |
| Lint attribution                      | `biome check` on `pre-pr-review-3.md` as committed at `7b99709`                                                                                                                                                                             | pass, so `72716cd` introduced it                                                                                                                                                                                      |
| The lint fix                          | the doc and `biome.json` copied to a scratch git folder, `biome format --write`, then `biome check`                                                                                                                                         | only lines 171 to 175 change; check passes                                                                                                                                                                            |
| Typecheck                             | `pnpm typecheck`                                                                                                                                                                                                                            | pass                                                                                                                                                                                                                  |
| Tests                                 | `pnpm test`                                                                                                                                                                                                                                 | pass: app node 404 / 404, app Jest 25 suites / 47 tests, server 39 files / 923, root 7 files / 89                                                                                                                     |
| Build                                 | `pnpm build` (Worker dry run and the Expo export)                                                                                                                                                                                           | pass                                                                                                                                                                                                                  |
| Public repository terms               | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                              | exit 0                                                                                                                                                                                                                |
| Round 3 finding 1 is fixed            | `sh docs/reviews/phon-13/repro/follow-card-over-message.sh`                                                                                                                                                                                 | exit 0, "message 750,780, bar 596,644, card 646,742 (after the follow)", "card clear of the message"                                                                                                                  |
| The patch file is valid               | finder agent: reverse-apply the whole patch to a copy of the installed package, hash the reversed `placement.js`, apply forward again; `git hash-object` of the installed `placement.js`; `shasum -a 256` of the patch against the lockfile | pre-image `49371d0` restored, hunk counts right, post-image `877cb9a` matches the install, `f5be813c…` in exactly three lockfile lines and no old hash left                                                           |
| Unchanged behaviour                   | reading the hunk; the remediation's own differential sweep (round 3 remediation table)                                                                                                                                                      | `movedBy === 0` gives `followed === opened`, so `followDy` 0 and `menuTop` as before; no reactions gives `menuOffset` 0, so `menuTop` is `containerTop` as unpatched; `pillTop`, `panelTop`, `flightTarget` untouched |
| The new test goes red without the fix | finder agent: scratch copies of `placement.js` and the test swapped in through `moduleNameMapper`, the repo's real Jest config                                                                                                              | fix reverted: test 3 red, card top 335 against the moved message at 360 to 390; `followDy = 0`: test 3 red, card 215                                                                                                  |
| What the new test pins                | the same method: emit removed, timer advance removed, Proxy swap removed                                                                                                                                                                    | emit removed: green; advance removed: green; Proxy removed: test 3 red, tests 1 and 2 green (finding 2)                                                                                                               |
| The test's re-measure source          | `LiftedBubble.js:44-49` in the installed library                                                                                                                                                                                            | one re-measure 350 ms after mount, plus an immediate one and another 350 ms later on `keyboardDidHide` / `keyboardDidShow`                                                                                            |
| The Proxy swap leaks                  | Jest keeps one module registry per test file; tests 1 and 2 pass with and without it                                                                                                                                                        | no leak                                                                                                                                                                                                               |
| The bar and menu on a device          | not run                                                                                                                                                                                                                                     | out of this run's scope; Nick's Simulator walk is in progress on this worktree's Metro and Worker                                                                                                                     |

**Overall:** Round 3's MEDIUM is fixed: the card takes the follow placement's offset, the repro prints "card clear of the message", the new router test goes red with the fix reverted, and the patch, lockfile and install agree. Every check is green except lint, which the closure-table commit broke: CI runs `biome check .`, which formats markdown, and the new table is not padded (finding 1). That is one formatter command and must land before the PR opens. The rest is a looser-than-it-reads follow test and comment wording, both LOW.

## Approach decisions

- Carried from rounds 1 and 2: one flag (`reactions.isEnabled`, set to `!overseeing`) gates the double tap, the in-bubble wait and the React action; a reactor is named by `authorName`; the who-reacted sheet is a transparent `Modal`; pill colours are token names in `REACTION_PILL_COLOURS`; every callback the patch hands to a Gesture Handler hook or the UI thread is a worklet, pinned by `apps/app/test/chat-patch-worklets.test.ts`.
- The library change is one pnpm patch of the compiled `lib/` output, regenerated with `pnpm patch` / `pnpm patch-commit`, or hand-edited only when the `index` post-image ids, the hunk counts and the lockfile hash are each checked afterwards.
- Carried from round 3: with reactions and a measured bubble, the popup is placed by the lit message (`placeBlocks`): bar above and card below; else stacked below; else the finger placement. With no reactions the old placement holds exactly. On a follow, both the bar and the card take the re-placed positions (`followed.top`, `followed.menuOffset`); on a case switch the card's `top` jumps at the render while the layer glides, which round 3 accepted as better than covering the message.
- Carried from round 3's remediation: router tests observe the follow glide by swapping Reanimated's mocked `useAnimatedStyle` for a style that re-evaluates on read, and `placedTop` adds each ancestor's `translateY`.
- New in this round: a review doc or closure table committed to the branch passes `pnpm lint` before it is committed, since `biome check .` covers `docs/`.

## Confirmed Issues

### 1. Round 3's closure table fails lint, so the branch's CI is red — LOW

- **Location:** `docs/reviews/phon-13/pre-pr-review-3.md:171-175`
- **Attribution:** introduced, `72716cd` (phon#13 pre-PR review 3 remediation closure table). The doc as committed at `7b99709` passes `biome check`; the remediation table says lint passed at `a3ae2b8`, before the table was appended.
- **Real-world trigger:** the PR's commit stage. `.github/workflows/ci.yml:59` runs `pnpm lint`, which is `biome check .`, and Biome formats markdown tables. No user meets it, so the severity is capped at LOW, but it is a merge gate: nothing lands on a red build.

**Evidence**

```
docs/reviews/phon-13/pre-pr-review-3.md format
  × Formatter would have printed the following content:
    171     │ - |·Finding·|·Commit·|·Proof·|·Comments·added·|·Verify·verdict·|
        171 │ + |·Finding··················|·Commit·····…
Found 1 error.
```

**Failure mode** — `pnpm lint` exits 1 at HEAD `72716cd`, with this one file as the only error. CI on the PR goes red at its first job.

**Recommended fix**

```sh
pnpm exec biome format --write docs/reviews/phon-13/pre-pr-review-3.md
```

Run from the repo root, so Biome reads `biome.json`. Verified on a copy with the repo's `biome.json`: only lines 171 to 175 change (column padding), and `biome check` passes after.

**Remediation brief**

- **Design intent:** review docs live in the repo under `docs/reviews/phon-13/` and are linted like code. Biome pads markdown table columns to equal width; a table appended by hand must be formatted before commit.
- **Full surface:** `docs/reviews/phon-13/pre-pr-review-3.md:171-175`, and only that. This doc (`pre-pr-review-4.md`) is formatted before its own commit.
- **Must preserve:** every cell's text in the closure table, and the rest of the doc byte for byte (a formatter run outside the repo root uses Biome's defaults and also rewrites the code block at lines 91 to 92 to double quotes and semicolons; run it from the root).
- **Do not touch:** the content of `pre-pr-review-3.md`; it is the audit trail.
- **Proof:** `pnpm lint` exits 1 now with `docs/reviews/phon-13/pre-pr-review-3.md format` as its only error, and must exit 0 after.

### 2. The follow test pins the card, but not which re-measure moved it, nor the bar's follow, nor the other direction — LOW

- **Location:** `apps/app/test/router/reaction-bar-placement.test.tsx:124-149`
- **Attribution:** introduced, `a3ae2b8`. Against `$BASE` the whole file is red by construction (`bubble-gestures.ts` is added in `6e9c0c9`, phon#15). Not a known regression: round 3's closure table defers only its own findings 2 and 3; this test did not exist then.
- **Real-world trigger:** none for a user; a coverage gap. Capped at LOW.

**Evidence**

```ts
  const moved = { ...opened, pageY: opened.pageY + 300 }
  measureTheBubbleAs(moved)
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  await act(async () => {
    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
  })
  ...
  expect(barTop + BAR_HEIGHT).toBeLessThanOrEqual(moved.pageY)
```

**Failure mode** — executed by the finder agent through the repo's Jest config with scratch copies:

- The trigger is not isolated. `LiftedBubble.js:48` re-measures 350 ms after mount and `:44-49` re-measures at once on `keyboardDidHide`. With the emit removed the test stays green (the after-open timer moves it); with the advance removed it stays green (the immediate re-measure moves it). A lost keyboard listener stays green, though the test's comment says "Once the keyboard leaves".
- The bar has only an upper bound. With `followDy = 0` the bar's bottom is 150, under the bound 360, so the bar assertion passes; only the card assertion goes red. A change that moves the card right but leaves the bar behind passes the bar's line.
- Only case 2 to case 1 (the message drops) is tested. Case 1 to case 2 (the message rises, `keyboardDidShow`) is not, which `test-every-fallback-path` asks for.

**Recommended fix**

```diff
   await screen.findByRole('button', { name: '👍' })
+  await act(async () => {
+    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
+  })

   const moved = { ...opened, pageY: opened.pageY + 300 }
   measureTheBubbleAs(moved)
   await act(async () => {
     DeviceEventEmitter.emit('keyboardDidHide', null)
   })
-  await act(async () => {
-    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
-  })

   const movedBottom = moved.pageY + moved.height
   const barTop = placedTop(screen.getByRole('button', { name: '👍' }))
   expect(barTop + BAR_HEIGHT).toBeLessThanOrEqual(moved.pageY)
+  expect(barTop + BAR_HEIGHT).toBeGreaterThanOrEqual(moved.pageY - NEXT_TO)
```

Then a fourth test, the reverse: open on `{ pageX: 205, pageY: 360, width: 188, height: 30 }` with the finger at `{ absoluteX: 299, absoluteY: 375 }` (room above, so case 1), advance `KEYBOARD_SETTLE_MS`, switch `measureTheBubbleAs` to `pageY: 60`, emit `keyboardDidShow`, and assert the bar's top within `[movedBottom, movedBottom + NEXT_TO]` and the Report card's top at or below `barTop + BAR_HEIGHT` and within `NEXT_TO` of it (case 2, stacked below).

**Remediation brief**

- **Design intent:** `LiftedBubble` re-measures the lifted message once 350 ms after it mounts, and on each keyboard show or hide (at once, then 350 ms later). Each re-measure that changes `pageY` makes `placeMenu` re-place the popup by `placeBlocks`; the overlay glides one layer holding bar and card by `followDy`, and the card's own `top` is `containerTop + followed.menuOffset`. Each follow test should pin one trigger and both blocks' final positions.
- **Full surface:** `apps/app/test/router/reaction-bar-placement.test.tsx:124-149` and a new test after it; `apps/app/test/router/bubble-gestures.ts` (`longPressTheBubble(at)`, unchanged).
- **Must preserve:** tests 1 to 3 red on the pre-fix placement (round 3's proof: test 3's card at 335 with `menuTop = containerTop + opened.menuOffset`); today's measured values (bar top 285, bottom 333, card top 398 for the moved frame at 360 to 390), which the new bar bound (333 ≥ 328) already passes; the module-level `useAnimatedStyle` swap and `afterEach`'s `measure` restore.
- **Do not touch:** the production placement; round 3 finding 2's items (the case-1 card bound, case 2's card, the finger fallback) are a separate deferred LOW and may land in the same commit only if Nick asks.
- **Proof:** each new assertion goes red against a mutated copy of the installed `placement.js` (and the reordered test goes red with the `keyboardDidHide` emit removed) loaded through a scratch `jest.config.js` whose `moduleNameMapper` maps `^.*/ContextMenu/placement$` to the copy; then `pnpm --filter @phon/app test` green.

### 3. Comment hygiene — LOW (aggregated)

- `apps/app/test/router/reaction-bar-placement.test.tsx:21` — "How long the lifted bubble waits before it measures the message again" → "How long the lifted bubble waits, after it mounts and after each keyboard event, before it measures the message again (a keyboard event also measures it at once)".
- `apps/app/test/router/reaction-bar-placement.test.tsx:42-43` — "a phone's UI thread applies it at once. This style works itself out each time it is read, so a test sees the popup's glide after the message." → "a phone's UI thread applies it as it changes. This style works itself out each time it is read, so with the mock's timing jumping to its end, a test sees where the popup's glide after the message ends."
- `apps/app/test/router/reaction-bar-placement.test.tsx:79` — the helper `movedBy` has no comment and shares its name with `placement.js`'s `movedBy` (how far the message moved) → rename it `translatedBy`, or add "The sum of `translateY` on `layer` and every layer around it."
- Carried, unchanged: round 3 finding 3's five entries (the test's history comment, now at `:91-93`, and the four library comments), round 2's entry for `apps/app/test/chat-patch-worklets.test.ts:30`, and round 1 finding 8's five entries.

## Needs Further Investigation

### A. Does a long press with the keyboard up make the keyboard leave? — decides whether the follow path matters on a device

Round 3's A stands, with finding 1 of that round now fixed: if the keyboard leaves, watch the card take its new place under the moved message (it jumps, then glides 250 ms; see Minor); if it stays, check whether case 1's card, 8 points under the message, is drawn behind the keyboard (`cardMaxBottom` counts only the safe-area insets).

### B. Round 1's A, B and C are still open

VoiceOver and the grouped message hiding its links (MEDIUM if confirmed), double-tap ordering between the bubble gesture and the photo button, and the who-reacted sheet's card edge in light mode, as written in `pre-pr-review-1.md`. Nick's Simulator walk is the place to settle them.

## Reviewed and Dismissed

- The card's jump on a case switch, then its slide across the moved message during the 250 ms glide (`placement.js:128-135`, `MenuCard`'s `top` at `index.js:377` is a plain prop while only `followY` animates) — the behaviour round 3's brief declared intended under Must preserve; it ends with the card clear of the message, against round 3's card staying on it. Listed under Minor for the walk.
- `panelTop` clamped against the open `pillTop` and then moved by `followDy` — Phon passes no `renderExpandedPicker`, so the expanded panel never shows (round 3 dismissal).
- The module-level `useAnimatedStyle` swap leaking or weakening tests 1 and 2 — one registry per test file; tests 1 and 2 pass with and without it.
- Fake timers in this file — `jest.advanceTimersByTime` runs on `@sinonjs/fake-timers` (seen in the agent's stack trace), as in `double-tap.test.tsx:85` and `chat-layout.ts:72`.
- `placedTop` skipping the card rows' own entrance `translateY` — that transform sits below the placed node, so excluding it is correct.
- The patch's `index` line, hunk header `@@ -71,20 +114,25 @@` and lockfile hash — all verified (table).

## Minor / nits

- On a case switch the card jumps by `followed.menuOffset - opened.menuOffset` relative to the bar (63 points in test 3) at the render, then glides with the layer for 250 ms, crossing the message, which the lifted copy moves at once. An animated card offset (its own `withTiming` on the offset difference) would remove the jump. Worth a look on the Simulator walk, not a gate.
- With `movedBy === 0`, `followed` is `opened`, so a bubble that grows while its top stays put keeps the open card offset (pre-existing since round 3's fix; the pick that grows a bubble also closes the menu).
- Round 3's minors stand: the close animation's origin in case 1, `TAIL_DROP`'s copied `15`, the unregenerated `placement.js.map`, and `cardMaxBottom` ignoring the keyboard.

## Test quality

Tests added in the delta: 1 Jest case (`reaction-bar-placement.test.tsx` test 3) and the `placedTop` / `movedBy` helpers. Red against `$BASE` by construction (the file's import, `bubble-gestures.ts`, does not exist there). Red against round 3's placement (fix reverted): yes, card 335 against a bound of 390. Tautology shapes found: 0 (only Reanimated's mock is replaced, not the unit). To strengthen: finding 2. Earlier rounds' items stand: round 3 finding 2, round 2 finding 1, round 1's `deepEqual` pin, registry identity check and two multi-rule cases.

## Prior-review closure

Round 3 confirmed 3 findings. Fully fixed: 1 (finding 1, MEDIUM: the repro exits 0, the new test goes red with the fix reverted, and the patch is valid). Partially fixed: 0. Untouched: 2, both LOW and deferred by decision in round 3's closure table ("LOW tail, left for Nick (eng-pipeline#34)"): finding 2 (the finger fallback and loose card bound) and finding 3 (comment hygiene, carried above). None was "resolved" by editing only a comment or a doc. Rounds 1 and 2's LOWs stay as placed. No prior MEDIUM-or-higher finding is open. The placement subsystem has now been changed twice in response to review (close-out fix 2, round 3 finding 1); not yet the three rewrites that would call for a split ticket.

## Before opening the PR

- **CI readiness:** typecheck, test, build and `check:private` green at `72716cd`; lint red until finding 1's formatter run lands.
- **Commit hygiene:** nothing uncommitted besides this doc. Nothing pushed.
- **Likely reviewer asks:** why a chat library's placement is patched in a reactions epic; whether the patch is ready to offer upstream; the Simulator walk results, including the card's jump on a follow.

## Verdict

Not ready as-is; ready once finding 1 is fixed. Finding 1 (LOW, capped for having no user path, but a merge gate) is round 3's closure table failing `biome check`, which turns CI red; one `pnpm exec biome format --write` on that doc fixes it. Findings 2 and 3 (LOW) can ride along or go to a follow-up. Round 3's MEDIUM is fully fixed and no MEDIUM-or-higher finding is open. The count shrank from one MEDIUM to zero, and what remains is a lint slip, test tightness and comment wording: the review is at the bottom of the barrel, and the branch's behaviour holds. The walk gate remains: Needs Further Investigation A and B.
