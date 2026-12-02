# Pre-PR review: phon#13 Reactions as pills under the message, and a double tap to react

**Branch:** `phon-13-reaction-pills` vs `origin/main` (merge-base `fc159baa38b75760fc02f9e923b0a0b580b160c2`, "Merge pull request #12 from nick-vogel/phon-5-send-always-visible")
**Reviewed at:** HEAD `bae592d` (phon#13 close-out fix 2: the reaction bar opens far below the message) + 0 files with uncommitted changes, 0 untracked files besides this review's own `repro/follow-card-over-message.sh`, 34 files total, +3260 / −17
**Delta under review:** since `7b53ee4` (phon#13 pre-PR review 2), which `pre-pr-review-2.md` reviewed at `388fafd`: 1 commit, 4 files, +190 / −11 (`patches/@kesha-antonov__react-native-chat@7.2.0.patch`, one new hunk for `lib/components/ContextMenu/placement.js`; `apps/app/test/router/reaction-bar-placement.test.tsx` new; `apps/app/test/router/bubble-gestures.ts`; `pnpm-lock.yaml`, the patch hash)
**Reviewed against:** the close-out brief and report for fix 2 (`.epic-loop/closeout-fix-2.md`, `.epic-loop/closeout-fix-2-report.md`: on the Simulator a long press or double tap on a one-line bubble opened the reaction bar and menu about 40 points under the message, over the next ones, on `main` too); `pre-pr-review-2.md` and `pre-pr-review-1.md`; the epic phon#13 as recorded there; the global rules
**Date:** 2026-12-01
**Reviewer:** 1 code-review agent + verify pass

## What was verified and how

| Check                                        | Method                                                                                                                                                                                                                                                                                        | Result                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed packages match the lockfile        | `pnpm install --frozen-lockfile`; `readlink apps/app/node_modules/@kesha-antonov/react-native-chat`                                                                                                                                                                                           | "Already up to date"; the install is the `patch_hash=5a270fa8...` directory                                                                                                                                                                                                                    |
| Lint                                         | `pnpm lint`                                                                                                                                                                                                                                                                                   | pass (292 files)                                                                                                                                                                                                                                                                               |
| Typecheck                                    | `pnpm typecheck`                                                                                                                                                                                                                                                                              | pass                                                                                                                                                                                                                                                                                           |
| Tests                                        | `pnpm test`                                                                                                                                                                                                                                                                                   | pass: app node tests 404 / 404, app Jest 25 suites, server 39 files / 923, root 7 files / 89                                                                                                                                                                                                   |
| Build                                        | `pnpm build` (Worker dry run and the Expo export)                                                                                                                                                                                                                                             | pass                                                                                                                                                                                                                                                                                           |
| Public repository terms                      | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                | pass                                                                                                                                                                                                                                                                                           |
| The new tests go red without the fix         | scratch worktree at `bae592d` with the patch and lockfile from `7b53ee4`, `pnpm install --frozen-lockfile`, `npx jest test/router/reaction-bar-placement.test.tsx`                                                                                                                            | red, 2 of 2: `Expected: <= 286, Received: 403` and `Expected: <= 122, Received: 129`, the same values the close-out worker reported                                                                                                                                                            |
| The patch file is valid                      | finder agent: the new hunk's `index` pre-image `49371d0` against the pristine `placement.js`, post-image `746e3ce` against the installed one, `git apply --check` of the whole patch to a pristine copy and `diff -rq` against the install, `shasum -a 256` of the patch against the lockfile | all consistent; the three lockfile occurrences carry the new hash                                                                                                                                                                                                                              |
| Placement without reactions is unchanged     | finder agent harness: new and old `placeMenu` over 1,440 inputs (positions 0 to 840, heights 0/30/80/400, 1 to 9 rows, three finger positions, moved by 0/±100)                                                                                                                               | identical output, 0 divergences                                                                                                                                                                                                                                                                |
| Placement at open                            | finder harness, and the arithmetic here against `ReactionsBar.js:113,136` and `styles.js:76-80`                                                                                                                                                                                               | case 1 puts the small tail circle's bottom exactly 8 above the bubble and the card exactly 8 below it, RTL and a small screen included; case 2's `below <= maxY` keeps the whole popup on screen; a bubble of height 0 or taller than the screen falls back to the old placement               |
| The popup after the message moves            | finder sweep (344 cases) and `docs/reviews/phon-13/repro/follow-card-over-message.sh`                                                                                                                                                                                                         | the card covers the moved message in 133 cases, against 2 before the patch (finding 1)                                                                                                                                                                                                         |
| The recommended fix for finding 1            | the same sweep on a scratch copy of the installed `placement.js` with the fix applied                                                                                                                                                                                                         | 0 of 344 cases overlap; no-reactions divergences still 0                                                                                                                                                                                                                                       |
| `placeMenu` runs on the JS thread            | `index.js:222` calls it during render; `ReactionsBar`'s animated style reads only the numbers it returns                                                                                                                                                                                      | `placeBlocks` and `TAIL_DROP` need no worklet; `chat-patch-worklets.test.ts` compiles `placement.js` and stays green                                                                                                                                                                           |
| The bubble frame includes the reaction pills | `PressableBubbleRow.js:211` puts `bubbleContainerRef` on the wrapper; `flightTarget` aims at `pageY + bubbleHeight - PILL_Y`                                                                                                                                                                  | yes, so case 1's card below the message does not cover the pills                                                                                                                                                                                                                               |
| The bar and menu on a device                 | not run                                                                                                                                                                                                                                                                                       | Simulator driving is out of this run's scope; the close-out worker confirmed the open placement on the iPhone 18 Pro Simulator (bar at about y 211 to 259 above the bubble at 286 to 316, card at 324 to 420). The follow (finding 1) was not seen on a device (Needs Further Investigation A) |

**Overall:** The fix is right at the moment the menu opens: the bar sits just above a one-line message with its tail reaching down to it, the card just below, every check is green, and the new tests go red on the old placement. It breaks one thing the old code got right: when the message moves while the menu is open (the keyboard leaving is the case the library designs for), the bar follows to its new placement but the card keeps the distance chosen at open, and lands on the message (finding 1, MEDIUM). That is a one-line fix in the same hunk, and it should land before the PR opens.

## Approach decisions

- Carried from rounds 1 and 2: one flag (`reactions.isEnabled`, set to `!overseeing`) gates the double tap, the in-bubble wait and the React action; a reactor is named by `authorName`; the who-reacted sheet is a transparent `Modal`; pill colours are token names in `REACTION_PILL_COLOURS`; every callback the patch hands to a Gesture Handler hook or the UI thread is a worklet, pinned by `apps/app/test/chat-patch-worklets.test.ts`.
- The library change is one pnpm patch of the compiled `lib/` output, regenerated with `pnpm patch` / `pnpm patch-commit`, or hand-edited only when the `index` post-image ids, the hunk counts and the lockfile hash are each checked afterwards. Close-out fix 2 hand-edited it and passed all three checks.
- New in this round: with reactions and a measured bubble, the popup is placed by the lit message, not by the finger (`placeBlocks`): bar above the message and card below it; else bar and card stacked below the message; else the old finger placement (`placeTop`, unchanged). A popup with no reactions keeps the old placement exactly. When the message moves, the popup is re-placed by the same function and both the bar and the card take the re-placed positions (finding 1 makes the card do so).
- Remediation of round 3: finding 1 took the brief's two-line fix verbatim, hand-edited in the `placement.js` hunk with the three checks above (pre-image `49371d0` reverse-applies, post-image `877cb9a` matches the install, `shasum` matches the lockfile). A router test observes the follow glide by swapping Reanimated's mocked `useAnimatedStyle` for a style that re-evaluates on each read (the mock evaluates once at render, so a shared value set in an effect never reaches the view), and triggers the move with `DeviceEventEmitter.emit('keyboardDidHide')`, the library's own re-measure path. `placedTop` adds each ancestor's `translateY`. Later follow tests reuse these two in `reaction-bar-placement.test.tsx`.

## Confirmed Issues

### 1. When the message moves while the menu is open, the card keeps its old distance from the bar and lands on the message — MEDIUM

- **Location:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:385` and `:392` (installed `lib/components/ContextMenu/placement.js:128` and `:134`)
- **Attribution:** introduced, `bae592d` (phon#13 close-out fix 2: the reaction bar opens far below the message). Before it, the card's distance from the container's top was the same in every placement (`BAR_OFFSET + BAR_TO_MENU` with reactions), so one shared `followDy` moved bar and card coherently; `placeBlocks` made that distance depend on the placement. Against `$LAST_REVIEWED` (`7b53ee4`): new, not a known regression; the prior doc has no closure table or deferred list. The same repro on the pre-fix `placement.js` prints "card clear of the message".
- **Real-world trigger:** Nick is typing a message with the keyboard up, and long presses an earlier message to react to it. The library re-measures the lifted bubble when the keyboard hides or shows while the menu is open (`LiftedBubble.js:43-49`, `keyboardDidHide` / `keyboardDidShow`, and once 350 ms after it opens), and its `FOLLOW_MS` doc says the follow exists for "the keyboard leaving". When the keyboard leaves, the message drops by about the keyboard's height, and the card ends up over it. A second trigger: picking a reaction grows the bubble and `BubbleMenu.js:229` re-measures it while the card fades. **Severity:** a confusing display (the card hides the message the person pressed while they choose an action), so MEDIUM at most. Downgrade to LOW if the Simulator shows that the keyboard stays up through a long press (Needs Further Investigation A); the only remaining trigger is then the fade after a pick.

**Evidence**

```js
  const opened = placeBlocks(box, openAnchor.touchY, openAnchor.pageY, openAnchor.bubbleHeight);
  const containerTop = opened.top;
  const movedBy = pageY - openAnchor.pageY;
  const followDy = movedBy === 0 ? 0 : placeBlocks(box, openAnchor.touchY + movedBy, pageY, bubbleHeight).top - containerTop;
  ...
  const menuTop = containerTop + opened.menuOffset;
```
`index.js:252-257` and `:349-351` translate one `absoluteFill` layer holding both the bar and the card by `followDy`. Case 1's `menuOffset` is `messageHeight + 137`; cases 2 and 3 use `BAR_OFFSET + BAR_TO_MENU` (104).

**Failure mode** — `sh docs/reviews/phon-13/repro/follow-card-over-message.sh`, run from the repo root, runs the installed `placeMenu` on a 402 × 874 screen (insets 62 / 34): a one-line bubble at y 450 to 480 opens in case 1 (bar above, card below, `menuOffset` 167); the message then moves down 300 points. The follow placement is case 3 (bar and card stacked above the message, the popup's top at 542), so `followDy` is 221, but the card keeps the offset 167. It prints `message 750,780, bar 596,644, card 709,805 (after the follow)` and `card covers the message`, exit 1. The pre-fix `placement.js` on the same inputs puts the card at 646 to 742, clear of the message. The finder's sweep (open at y 120 to 430, moved by −300 to +336, 1 to 5 rows, heights 30 and 60) finds 133 of 344 cases with the card or bar over the message after the follow, against 2 before the patch; the switches go both ways (case 2 to case 1 puts the stacked offset under a bar above the message, which also covers it).

**Recommended fix**

```diff
-  const followDy = movedBy === 0 ? 0 : placeBlocks(box, openAnchor.touchY + movedBy, pageY, bubbleHeight).top - containerTop;
+  const followed = movedBy === 0 ? opened : placeBlocks(box, openAnchor.touchY + movedBy, pageY, bubbleHeight);
+  const followDy = followed.top - containerTop;
```
```diff
-  const menuTop = containerTop + opened.menuOffset;
+  const menuTop = containerTop + followed.menuOffset;
```
Both lines are in the `placement.js` hunk of `patches/@kesha-antonov__react-native-chat@7.2.0.patch` (`:385` and `:392`). The card is drawn at `menuTop` inside the layer translated by `followDy`, so it lands at `followed.top + followed.menuOffset`, the follow placement's own card position, and the bar at `followed.top + 54`. Verified: 0 of 344 sweep cases overlap with this change.

**Remediation brief**

- **Design intent:** `placeMenu` runs on the JS thread at each render of the overlay (`index.js:222`). The popup's open placement is fixed from `openAnchor` (the bubble frame and touch when the menu opened); when the bubble is re-measured at a new `pageY` or `bubbleHeight`, the whole popup layer glides by `followDy` over `FOLLOW_MS` (250 ms). With reactions, `placeBlocks` returns the container's `top` and the card's offset below it (`menuOffset`), which differs by placement: case 1 (bar above, card below the message) `messageHeight + 137`, cases 2 and 3 `BAR_OFFSET + BAR_TO_MENU`, no reactions 0. Bar and card must end where the follow placement puts them.
- **Full surface:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:385` (`followDy`) and `:392` (`menuTop`), the only two lines. The change adds one line, so the hunk header at `:367` becomes `@@ -71,20 +114,25 @@`, and the `index` line at `:308` takes the new post-image blob id of the installed file (or regenerate the patch with `pnpm patch` / `pnpm patch-commit`). Then `pnpm install` to refresh the three `patch_hash` occurrences in `pnpm-lock.yaml` (`:9`, `:33`, `:6678`), and `pnpm install --frozen-lockfile` must apply it. A test: `apps/app/test/router/reaction-bar-placement.test.tsx`.
- **Must preserve:** with `movedBy === 0` the output is unchanged (`followed` is `opened`, `followDy` 0, `menuTop` as today); a popup with no reactions is byte-identical to the unpatched placement (`menuOffset` 0 in every case); the open placement and both tests in `apps/app/test/router/reaction-bar-placement.test.tsx`; `pillTop`, `panelTop` and `flightTarget` keep reading `containerTop` and `pageY` as now; `apps/app/test/chat-patch-worklets.test.ts` green (it compiles `placement.js`). When the follow keeps the same case and the bubble height does not change, `followed.menuOffset` equals `opened.menuOffset`, so the card glides with the bar as before. When the case changes, the card's `top` changes at the render while the layer glides, so the card jumps by the offset difference and then glides: intended, and better than covering the message.
- **Do not touch:** `placeTop` and its comment (predates the patch; finding 3 only rewords it), `TAIL_DROP` (correct: the small tail circle's bottom is the pill's bottom + 19, `ReactionsBar.js:136`, `styles.js:76-80`), case 2's condition (`below <= maxY` is exactly "the whole popup fits", since `maxY + containerHeight = cardMaxBottom`), and `index.js`'s single follow layer (a second shared value for the card is not needed with this fix).
- **Proof:** `sh docs/reviews/phon-13/repro/follow-card-over-message.sh` from the repo root exits 1 with `card covers the message` now, and must exit 0 with `card clear of the message` after the fix and `pnpm install --frozen-lockfile`. Add a router test in `apps/app/test/router/reaction-bar-placement.test.tsx` that opens the menu with `measureTheBubbleAs` at one frame, switches `measureTheBubbleAs` to a frame 300 points lower, waits past `LiftedBubble`'s 350 ms re-measure, and asserts the Report card's top plus the follow layer's `translateY` lies outside the new frame. Extend `placedTop` to add each ancestor's `transform` `translateY` for that. If the Reanimated mock does not surface the follow layer's `translateY` after the shared value is set, say so in the test file's top comment, keep the repro as the proof, and record the gap in the commit message. Then `pnpm --filter @phon/app test` and the full checks.

### 2. The new tests leave the finger fallback with reactions untested, and two assertions pass on the old placement — LOW

- **Location:** `apps/app/test/router/reaction-bar-placement.test.tsx:59-87`
- **Attribution:** introduced, `bae592d`. The file is new.
- **Real-world trigger:** none for a user; this is a coverage gap. The finger fallback (case 3) is what the last message above the composer gets, the most common message to react to: neither "bar above, card below" nor "stacked below" fits there. Its placement is unchanged code, but it now runs only behind `placeBlocks`'s two new conditions, and nothing pins that it is reached. Capped at LOW: no user path on this branch.

**Evidence**

```ts
const menuTop = placedTop(screen.getByRole('button', { name: 'Report' }))
expect(menuTop).toBeGreaterThanOrEqual(bubble.pageY + bubble.height)
```
On the old placement this card top is 378 (the finger 301 + 54 + 23), which passes the bound 316; the test goes red only on the bar's assertions. The second test checks the bar only, and fails on the old code by 7 points (129 against 122) because the finger is at the bubble's middle; with the finger at the bubble's top (60) the old placement gives 114 and passes.

**Failure mode** — a change that breaks the card's placement in case 1 (for example a card at `messageBottom + 200`), or the card in case 2, stays green. A change to `placeBlocks`'s conditions that sends the last message to case 1 or 2 when the card would run off screen stays green.

**Recommended fix**

1. Tighten test 1's card bound: `expect(menuTop).toBeLessThanOrEqual(bubble.pageY + bubble.height + NEXT_TO)`.
2. In test 2, also assert the Report card's top is at or below the bar's bottom (`barTop + BAR_HEIGHT`) and within `NEXT_TO` of it, so case 2's stacked card is pinned.
3. Add a third test: a one-line bubble just above the composer, for example `{ pageX: 205, pageY: 740, width: 188, height: 30 }` with the finger at its middle, where neither case fits, and assert the bar's bottom and the card's bottom are both at or above `bubble.pageY` (the finger fallback moves the whole popup above the message). Compute the expected screen height from the test's own layout (`test/router/chat-layout.ts`), not from the library.

**Remediation brief**

- **Design intent:** the tests read the `top` the overlay gives the bar's pill and the menu card, in window points, from a bubble frame the test hands Reanimated's `measure` mock (`measureTheBubbleAs`, restored in `afterEach`). `placedTop` walks up from a button to the nearest view placed by `top` and `left`. Each case of `placeBlocks` should have one test that goes red when that case's placement moves.
- **Full surface:** `apps/app/test/router/reaction-bar-placement.test.tsx:59-87`; `apps/app/test/router/bubble-gestures.ts` (`longPressTheBubble(at)`, unchanged); `apps/app/test/router/chat-layout.ts` for the window size the router tests lay out.
- **Must preserve:** both existing tests red on the pre-fix placement (the scratch-worktree method in this doc's verification table: patch and lockfile from `7b53ee4`, `pnpm install --frozen-lockfile`, `npx jest test/router/reaction-bar-placement.test.tsx` from `apps/app`); the default finger (100, 200) for every other caller of `longPressTheBubble`.
- **Do not touch:** the production placement (finding 1 owns it).
- **Proof:** each new assertion goes red against a mutated copy of the installed `placement.js` loaded through Jest's `moduleNameMapper` (the finder's method: a scratch `jest.config.js` mapping `^.*/ContextMenu/placement$` to the copy), then `pnpm --filter @phon/app test` green.

### 3. Comment hygiene — LOW (aggregated)

- `apps/app/test/router/reaction-bar-placement.test.tsx:56-58` — "The overlay used to put its top at the finger and the bar 54 points under that, so on a one-line bubble the bar opened 40 points below the message, over the next ones. The bar sits just above the bubble, and the menu below it, so neither covers the message." → "On a one-line bubble the finger is mid-message, so a popup placed by the finger opens the bar under the message, over the next ones. The bar sits just above the bubble and the menu below it, so neither covers the message." (the history belongs in the commit).
- `patches/@kesha-antonov__react-native-chat@7.2.0.patch:326-331` (installed `placement.js:47-52`) — "where that does not fit, the bar and the card sit just below the message" → "where the bar has no room above, the bar and the card sit just below the message". When only the card lacks room below, case 2 needs even more room below and never fits, so that case goes to the finger placement.
- Installed `lib/components/ContextMenu/placement.js:12-15` — "The popup is anchored at the finger, which near the bottom of the list ..." → "Without reactions, or when the message placements do not fit, the popup is anchored at the finger, which near the bottom of the list ...". This and the next two are in unpatched lines, so each needs a new hunk in the patch.
- Installed `lib/components/ContextMenu/constants.js:44-46` — "its top at the finger" → "its top at the finger when the message placements do not fit (`placement.js`)".
- Installed `lib/components/ContextMenu/index.js:32-34` — "the reactions bar pops out above the actions, which unroll from the top beside the finger" → "the reactions bar pops out just above the message and the actions unroll just below it, or both beside the finger where that does not fit".
- Carried, unchanged: round 2's entry for `apps/app/test/chat-patch-worklets.test.ts:30`, and round 1 finding 8's five entries (the patch entry at `:103-104` did not move).

## Needs Further Investigation

### A. Does a long press with the keyboard up make the keyboard leave? — decides finding 1's severity and a card behind the keyboard

On the Simulator, focus the composer so the keyboard is up, then long press a one-line message in the middle of the visible list. **If the keyboard leaves:** finding 1 shows (after the 250 ms glide the card sits over the message, or partly under the composer), and it stays MEDIUM. **If the keyboard stays:** finding 1 drops to LOW, and check instead whether case 1's card, placed 8 points under the message, is drawn behind the keyboard: `cardMaxBottom` and `maxY` count only the safe-area insets, not the keyboard. The old finger placement had the same blind spot, so that would be pre-existing, exposed more often.

### B. Round 1's A, B and C are still open

Round 2's A (messages render and the double tap works on a device) is settled: the close-out worker for fix 2 opened the bar by long press and double tap on the Simulator. Round 1's A (VoiceOver and the grouped message hiding its links, MEDIUM if confirmed), B (double-tap ordering between the bubble gesture and the photo button) and C (the who-reacted sheet's card edge in light mode) stand as written in `pre-pr-review-1.md`; nothing in the record shows the walk reached them.

## Reviewed and Dismissed

- The hypothesis of a window-versus-container coordinate mix-up — the close-out worker disproved it: `measure` and Gesture Handler's `absoluteX/Y` are both window points, and the overlay is a full-window `Modal`.
- `TAIL_DROP = 15 + TAIL_SMALL` — correct: the small tail circle's top is `pillTop + BAR_HEIGHT + 15 - TAIL_SMALL` and its height `2 * TAIL_SMALL`, so its bottom is the pill's bottom + 19.
- Case 2's condition `below + BAR_OFFSET >= minY && below <= maxY` — `below <= maxY` is exactly "the stacked popup fits above the bottom clearance", and the first half keeps the pill under the top inset.
- Case 1's container `top` falling below `minY` — `containerTop` only feeds `pillTop` (checked against `minY` through `pillAbove`) and the close animation's origin.
- The expanded emoji panel opening over the lifted message in case 1 — Phon passes no `renderExpandedPicker`, so `hasExpand` is false and the panel never shows.
- The case 1 card covering the message's reaction pills — the measured frame is the wrapper that holds the pills (`PressableBubbleRow.js:211`).
- Overriding Reanimated's `measure` in the test — Jest keeps one module registry per test file, and `afterEach` restores it.
- `placeBlocks` needing a worklet directive — `placeMenu` runs at render on the JS thread.

## Minor / nits

- The close animation scales the popup layer to 0.8 about `containerTop` (`index.js:355`), which in case 1 sits above the bar, so the card, `messageHeight + 137` below that origin, slides up about 33 points over the message as it fades in the 220 ms close. A transient effect during the fade; an origin at the card's own top for case 1 would remove it.
- `TAIL_DROP`'s `15` copies the tail offset in `ReactionsBar.js:136`; a shared `TAIL_GAP` constant in `constants.js` would keep them together.
- The patch does not regenerate `placement.js.map`, so a stack trace into this file maps to the old lines.
- `cardMaxBottom` and `maxY` ignore the keyboard (pre-existing; see Needs Further Investigation A).

## Test quality

Tests added in the delta: 2 Jest cases in 1 file (`apps/app/test/router/reaction-bar-placement.test.tsx`), plus an optional touch point for `longPressTheBubble` in `bubble-gestures.ts`. Red against `$LAST_REVIEWED` (`7b53ee4`, real reinstall in a scratch worktree): 2 of 2. Against `$BASE` (`fc159ba`) the file is red by construction: `bubble-gestures.ts` does not exist there (added in `6e9c0c9`, phon#15). Tautology shapes found: 0; the tests read the `top` the real overlay renders, and only `measure` (what the unit calls) is stubbed. To strengthen: finding 2, and the follow test in finding 1's proof.

Earlier rounds' test-quality items are untouched: round 2 finding 1 (the worklet test's limits), and round 1's `deepEqual` pin, registry identity check and two multi-rule cases.

## Prior-review closure

Round 2 confirmed 2 findings, both LOW: fully fixed 0, partially fixed 0, untouched 2. Round 1's 8 LOWs are also untouched. The delta claims none of them, and no remediation ran (neither prior doc has a remediation table). Their briefs still hold at the same lines: the new hunk sits at patch lines 307 to 395, after round 1 finding 4's `:258` and round 2's `:103-104`. No prior finding was MEDIUM or higher, and neither prior doc has a closure table or a deferred list.

## Before opening the PR

- **CI readiness:** lint, typecheck, test, build and `check:private` all green at `bae592d`, plus this doc and its repro.
- **Commit hygiene:** nothing uncommitted besides this review's doc and `repro/follow-card-over-message.sh`. Nothing pushed.
- **Likely reviewer asks:** why a chat library's placement is patched in a reactions epic (the defect is on `main` too; this patch fixes it at the open and finding 1 at the follow); whether the patch is ready to offer upstream (round 1 finding 4, round 2 finding 1, and this round's finding 1); the Simulator walk results.

## Verdict

Not ready as-is; ready once finding 1 is fixed. Finding 1 (MEDIUM) is a regression the close-out fix introduced in the follow path, with a two-line fix in the same hunk, proved on the sweep, and it should land in this branch before the PR opens. Findings 2 and 3 (LOW) can ride with it or go to a follow-up; round 1's and round 2's LOWs stay as those rounds placed them. The walk gate remains: Needs Further Investigation A (the keyboard on a long press, which also settles finding 1's severity) and round 1's A, B and C. The round's count is small and real: one behaviour defect in the new code, one test gap, one comment batch.

## Remediation — 2026-12-01

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `a3ae2b8` phon#13 pre-PR review 3 finding 1: the card keeps its open distance from the bar when the message moves | red→green: `cd apps/app && npx jest test/router/reaction-bar-placement.test.tsx` (new test 3 red before, card top 335 against the moved message's bottom 390; green after) and `sh docs/reviews/phon-13/repro/follow-card-over-message.sh` (exit 1 "card covers the message" before, exit 0 "card clear of the message" after) | 4 (test file only: the `KEYBOARD_SETTLE_MS` source, the Reanimated 4.7.1 mock workaround, the updated `placedTop` JSDoc, the follow test's choice of frame) | fixed, proved by execution |
| 2 (LOW) | — deferred | — | — | LOW tail, left for Nick (eng-pipeline#34) |
| 3 (LOW, comment hygiene) | — deferred | — | — | LOW tail, left for Nick (eng-pipeline#34) |

Must preserve, checked: `apps/app/test/router/reaction-bar-placement.test.tsx` tests 1 and 2 green, `apps/app/test/chat-patch-worklets.test.ts` green. Differential sweep in a scratch dir, `placeMenu` at `bae592d` against `a3ae2b8` over 402 × 874 (insets 62 / 34), bubble y 80 to 760, heights 30 and 60, 0 to 5 rows, moved by −300 to +336, three finger positions: `movedBy === 0` identical in 1,890 of 1,890 inputs, no reactions identical in every input, bar or card over the moved message in 1,635 of 6,720 cases before and 0 after. Patch file checks: the `placement.js` pre-image `49371d0` reverse-applies to the installed copy, the new post-image `877cb9a` matches the install after `pnpm install --frozen-lockfile`, and the three `patch_hash` occurrences in `pnpm-lock.yaml` carry `f5be813c…`, the patch's `shasum -a 256`. Full checks at `a3ae2b8`: `pnpm lint`, `pnpm typecheck`, `pnpm test` (app node 404 / 404, app Jest 25 suites / 47 tests, server 39 files, root 7 files), `pnpm build`, `pnpm check:private --range origin/main..HEAD`, all exit 0 on the first run. No verify agent: one MEDIUM fix proved by execution, with the sweep standing in for the differential harness.

### Known regressions, deferred

None.

### Rework briefs

None; no rework pass ran.
