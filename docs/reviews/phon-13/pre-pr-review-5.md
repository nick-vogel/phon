# Pre-PR review: phon#13 Reactions as pills under the message, and a double tap to react

**Branch:** `phon-13-reaction-pills` vs `origin/main` (merge-base `fc159baa38b75760fc02f9e923b0a0b580b160c2`, "Merge pull request #12 from nick-vogel/phon-5-send-always-visible")
**Reviewed at:** HEAD `6e3ab54` (phon#13 pre-PR review 4 finding 1: format round 3's closure table) + 0 files with uncommitted changes, 0 untracked files at review start, 37 files total, +3722 / −17 (`--fresh`, whole branch)
**Reviewed against:** issue not read: no network (sandbox blocks `~/.config/gh/config.yml`); commit messages (`fc159ba..6e3ab54`), `docs/HANDOFF-phon-13.md`, `docs/adr/0001-one-church-registry.md`, `pre-pr-review-1.md` to `pre-pr-review-4.md`, `.claude/rules/public-repository.md`, and the global rules
**Date:** 2026-12-02
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how

| Check                                                      | Method                                                                                                                                                | Result                                                                                                                                                                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint                                                       | `pnpm lint` (`biome check .`)                                                                                                                         | pass (294 files, 0 errors)                                                                                                                                                                                   |
| Typecheck                                                  | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                | pass (`api-types`, `server`, `app` and `app/test/router`)                                                                                                                                                    |
| App unit tests                                             | `pnpm --filter @phon/app exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test 'test/*.test.ts'`                                            | pass (89 suites, 404 / 404 tests)                                                                                                                                                                            |
| App router tests                                           | `pnpm --filter @phon/app exec jest`                                                                                                                   | pass (25 suites, 47 / 47 tests)                                                                                                                                                                              |
| Root tests                                                 | `pnpm exec vitest run`                                                                                                                                | pass (7 files, 89 / 89 tests)                                                                                                                                                                                |
| Server tests                                               | `pnpm --filter @phon/server test` (`vitest run`)                                                                                                      | not run: `workerd` fails to start inside the sandbox (`MiniflareCoreError`)                                                                                                                                  |
| Builds                                                     | `pnpm --filter @phon/server build`, `pnpm --filter @phon/app build`                                                                                   | not run: sandbox blocks writes to `~/Library/Preferences/.wrangler` and `~/.expo`                                                                                                                            |
| Public repository terms                                    | `pnpm check:private --range origin/main..HEAD`                                                                                                        | not run: sandbox blocks reading `~/.config/phon/private-terms.txt`                                                                                                                                           |
| Base-checkout tautology oracle (Phase 4.5)                 | not run                                                                                                                                               | not run: Antigravity runs without `git worktree add`; all 16 test files were audited statically for tautology shapes and executed repros ran in `/tmp`                                                       |
| Preserved repro: follow card                               | `sh docs/reviews/phon-13/repro/follow-card-over-message.sh`                                                                                           | exit 0 (`message 750,780, bar 596,644, card 646,742 (after the follow)`, `card clear of the message`)                                                                                                        |
| Preserved repro: worklet direct call                       | `sh docs/reviews/phon-13/repro/worklet-direct-call.sh`                                                                                                | exit 0 (`pass 9 / fail 0` with 3 direct JS calls injected — confirms finding 7)                                                                                                                              |
| New repro: expanded panel after follow                     | `sh docs/reviews/phon-13/repro/follow-panel-off-screen.sh`                                                                                            | exit 1 (`rows=1: panel=644..984`, `rows=2: panel=596..936` on 0..874 screen — confirms finding 1)                                                                                                            |
| Differential sweep: `placeMenu` (`$BASE` vs HEAD vs fixed) | reverse-applied patch onto copy of installed library in `/tmp`; 472 cases across `openY` 60..740, `delta` −300..+300, `rowCount` 1..4, `height` 30/60 | `noReactionsDiverge: 0`, `zeroDeltaDiverge: 0`; expanded panel past bottom safe area in 84/472 on `$BASE` (61 off screen), 44/472 on HEAD (34 off screen, 25 worse than `$BASE`), 0/472 with finding 1's fix |
| Patch integrity and lockfile hash                          | `git apply -R` then `git apply` on copy of installed `@kesha-antonov/react-native-chat` in `/tmp`; `shasum -a 256` vs `pnpm-lock.yaml`                | round-trip diff 0 bytes; patch sha256 `f5be813c…` matches all 3 `pnpm-lock.yaml` entries                                                                                                                     |
| Pill colours across all 7 bases × 2 modes                  | Node script running `resolveTheme` over `Object.keys(BASES)` × `['light', 'dark']`                                                                    | `muted === accent` on all 14 (finding 2); `foreground` on `primarySoft` passes AA on all 14 (lowest 12.34:1)                                                                                                 |
| `unnamedAuthors` and deleted-message reactions             | Node script calling `unnamedAuthors` and `toChatMessages` directly                                                                                    | unnamed reactor returns `[]` (finding 3); deleted message carries reactions (finding 4)                                                                                                                      |
| Server SQL safety for history reactors                     | read `apps/server/src/worker.ts:370-382` and `apps/server/src/church-directory.ts:1171-1188,2540-2553`                                                | `avatarsOf` queries by `church_id` and filters in JS (no SQLite 100-param `IN` limit); `authorNames` deduplicates and drops departed people                                                                  |

**Overall:** A fresh pass across the entire 37-file branch confirms the core features hold: reaction pills, double tap with worklet safety, who-reacted sheet, pill registry for flight, the React screen-reader action, and the card's follow fix all pass lint, typecheck, and 540 executed app/root tests. One **MEDIUM** defect was missed by rounds 3 and 4 because both dismissed `panelTop` on the false premise that Phon has no expanded emoji picker (`useResolvedReactions.js:73` defaults `renderExpandedPicker` to `renderDefaultExpandedPicker`, so `hasExpand` is `true` in Phon): after a message moves down while the menu is open, expanding the emoji picker pushes it 62 to 110 points past the bottom edge of the screen (finding 1). Nine **LOW** findings remain (the unfixed LOW tail from rounds 1 to 4, plus two newly spotted items: `pnpm-workspace.yaml`'s patch summary omitting `placement.js`, and `holdTheUiThread` leaking `runOnUI` on test failure). Fix finding 1 before merging; the LOWs can ride along or go to follow-up tickets.

## Approach decisions

- Carried from rounds 1 to 4: one flag (`reactions.isEnabled`, set to `!overseeing`) gates the double tap, the in-bubble wait and the React action; a reactor is named by `authorName`; the who-reacted sheet is a transparent `Modal`; pill colours are token names in `REACTION_PILL_COLOURS`; every callback the patch hands to a Gesture Handler hook or the UI thread is a worklet, pinned by `apps/app/test/chat-patch-worklets.test.ts`.
- The library change is one pnpm patch of the compiled `lib/` output, regenerated with `pnpm patch` / `pnpm patch-commit`, or hand-edited only when the `index` post-image ids, the hunk counts and the lockfile hash are each checked afterwards.
- Carried from rounds 3 and 4: with reactions and a measured bubble, the popup is placed by the lit message (`placeBlocks`): bar above and card below; else stacked below; else the finger placement. With no reactions the old placement holds exactly. On a follow, the bar, the card (`followed.menuOffset`) and (added in this round, overturning rounds 3 and 4's false dismissal) the expanded emoji panel (`panelTop`, clamped at `pillTop + followDy` and offset by `-followDy`) all account for `followDy`.
- Carried from round 3's remediation: router tests observe the follow glide by swapping Reanimated's mocked `useAnimatedStyle` for a style that re-evaluates on read, and `placedTop` adds each ancestor's `translateY`.
- Carried from round 4: every review doc or closure table committed to the branch passes `pnpm lint` before commit, since `biome check .` covers `docs/`.
- Round 5's remediation: `panelTop` clamps the followed bar position (`pillTop + followDy`) to the safe bounds and subtracts `followDy`, as the brief recommended, hand-edited into the `placement.js` hunk with the hunk header, `index` post-image id and lockfile `patch_hash` checked afterwards (precedent: `a3ae2b8`'s `menuTop`). With no reactions the returned `panelTop` field now differs after a follow (the only field that does); this is accepted as unobservable, because `ReactionsBar` is its only consumer and `ContextMenu/index.js:396` renders it only under `hasReactions`.
- Round 5's remediation: router tests keep one Reanimated shared value per component (`useState` around the mock's `useSharedValue`, which otherwise makes a fresh value each render), and press a popup button by calling its host `onClick`, because Jest draws the popup's `Modal` inside the lifted row's `pointerEvents="none"` view, which blocks `fireEvent.press`.

## Confirmed Issues

### 1. Expanding the emoji picker after the message moves clips the panel off the bottom of the screen — MEDIUM

- **Location:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:396` (installed `lib/components/ContextMenu/placement.js:141`)
- **Attribution:** pre-existing, exposed (deeper overflow on Case 1 → Case 3 follows, and left behind when `a3ae2b8` updated `menuTop` for follows right above it). Verified by differential sweep against reverse-applied `$BASE` `placement.js` (472 cases, 402 × 874 screen, insets 62 / 34): `$BASE` overflows the bottom safe area in 84 cases (61 off-screen), HEAD reduces the total count to 44 (34 off-screen) because Case 1 opens higher, but worsens 25 Case 1 → Case 3 cases (e.g. `450 → 750` with 1 menu row: 110 points off-screen on HEAD vs 67 on `$BASE`; with 2 rows: 62 points off-screen vs 19). Rounds 3 (`pre-pr-review-3.md:137`) and 4 (`pre-pr-review-4.md:157`) dismissed `panelTop` on the false premise that Phon passes no `renderExpandedPicker` and therefore `hasExpand` is `false`; in fact `apps/app/app/channels/[channelId].tsx:664` leaves `renderExpandedPicker` `undefined`, which `lib/Chat/useResolvedReactions.js:73` defaults to `renderDefaultExpandedPicker`, so `hasExpand` is `true` on every message in Phon.
- **Real-world trigger:** a member is typing with the keyboard up, long-presses or double-taps a message near the middle of the screen (`pageY ≈ 450`), the keyboard leaves and the message drops ~300 points (the exact follow trigger confirmed in Nick's Simulator walk), and the member taps the `"more reactions"` chevron on the reaction bar to pick an emoji outside the quick row. Up to a third of the 340-point emoji grid renders below the bottom of the screen.

**Evidence**

```js
// apps/app/node_modules/@kesha-antonov/react-native-chat/lib/Chat/useResolvedReactions.js:73
renderExpandedPicker: reactions.renderExpandedPicker === undefined ? renderDefaultExpandedPicker : reactions.renderExpandedPicker

// apps/app/node_modules/@kesha-antonov/react-native-chat/lib/components/ContextMenu/placement.js:128-141
const followed = movedBy === 0 ? opened : placeBlocks(box, openAnchor.touchY + movedBy, pageY, bubbleHeight);
const followDy = followed.top - containerTop;
...
const pillTop = containerTop + BAR_OFFSET + BAR_PAD_TOP;
const menuTop = containerTop + followed.menuOffset;
...
const panelTop = clamp(pillTop, minY, screenHeight - insets.bottom - panelHeight - TOP_INSET);
```

`ReactionsBar` renders inside the `followStyle` animated view (`ContextMenu/index.js:255-259, 435`), which translates everything inside it by `followDy`. When expanded (`expand.value === 1`), `ReactionsBar.js:74` sets `top: panelTop`, so the panel's on-screen top is `panelTop + followDy`.

**Failure mode** — `sh docs/reviews/phon-13/repro/follow-panel-off-screen.sh` runs the installed `placeMenu` on the 402 × 874 screen (`insets` 62 / 34) with `openAnchor.pageY = 450` moved down 300 points to `750`:

- `rows=1`: `followDy=269, panel=644..984, screen=0..874, safe=62..840` (110 points off the bottom of the screen, 144 past the safe area)
- `rows=2`: `followDy=221, panel=596..936, screen=0..874, safe=62..840` (62 points off the bottom of the screen, 96 past the safe area)
- Exits 1 with `panel overflows the safe area`.

**Recommended fix**

Extend the `lib/components/ContextMenu/placement.js` hunk in `patches/@kesha-antonov__react-native-chat@7.2.0.patch` to cover line 141:

```diff
-  const panelTop = clamp(pillTop, minY, screenHeight - insets.bottom - panelHeight - TOP_INSET);
+  const panelTop = clamp(pillTop + followDy, minY, screenHeight - insets.bottom - panelHeight - TOP_INSET) - followDy;
```

Verified on the 472-case differential sweep: 0 of 472 cases overflow top or bottom safe areas (`rows=1` and `rows=2` both land at `476..816` inside `62..840`), and `movedBy === 0` is byte-identical (`zeroDeltaDiverge: 0`).

**Remediation brief**

- **Design intent:** `ContextMenu` translates one `followStyle` layer holding both `MenuCard` and `ReactionsBar` by `followDy` (`ContextMenu/index.js:255-259, 435`). When `expand.value === 0`, the bar draws at `pillTop` (on screen at `pillTop + followDy`). When `expand.value === 1`, the expanded emoji grid draws at `panelTop` (on screen at `panelTop + followDy`). Because `useResolvedReactions.js:73` defaults `renderExpandedPicker` to `renderDefaultExpandedPicker`, every reaction bar in Phon has the expand button. `panelTop` must clamp the _followed_ bar position `pillTop + followDy` to the on-screen safe bounds and subtract `followDy`, so the expanded panel renders inside `[minY, screenHeight - insets.bottom - TOP_INSET]` after any follow.
- **Full surface:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch` (extend the `lib/components/ContextMenu/placement.js` hunk from `:367` to cover `panelTop` at installed line 141, refresh `index` post-image id and hunk line counts, or regenerate via `pnpm patch` / `pnpm patch-commit`); `pnpm-lock.yaml` (all three `patch_hash` occurrences updated via `pnpm install`); add a test in `apps/app/test/router/reaction-bar-placement.test.tsx` (or assert on the expanded panel after follow).
- **Must preserve:** `movedBy === 0` produces byte-identical output for every field of `placeMenu`; `hasReactions === false` stays byte-identical to unpatched `placement.js`; `sh docs/reviews/phon-13/repro/follow-card-over-message.sh` exits 0; all existing tests in `apps/app/test/router/reaction-bar-placement.test.tsx` and `apps/app/test/chat-patch-worklets.test.ts` pass; `pnpm install --frozen-lockfile` succeeds. If the panel is already expanded when a follow begins, `panelTop` updates at render while `followY` glides over 250 ms and ends at the clamped on-screen bounds (same mechanism as `a3ae2b8`'s `menuTop`).
- **Do not touch:** `placeTop`, `placeBlocks`, `TAIL_DROP`, `menuTop`, and `ReactionsBar.js` (the clamp belongs in `placeMenu` alongside `menuTop`, not in `ReactionsBar`).
- **Proof:** `sh docs/reviews/phon-13/repro/follow-panel-off-screen.sh` exits 1 now (`panel overflows the safe area`) and must exit 0 (`panel inside the safe area`) after the fix and `pnpm install --frozen-lockfile`. Also run `sh docs/reviews/phon-13/repro/follow-card-over-message.sh` and `pnpm --filter @phon/app test`.

### 2. Pressing another person's reaction pill shows no pressed colour, on every base and in both modes — LOW

- **Location:** `apps/app/src/ui/reaction-pill-colours.ts:15,17`, drawn at `apps/app/src/chat-reactions.tsx:49-53,117-121`
- **Attribution:** introduced, `f62e5c7` (phon#14 Reaction pills under the bubble, with emoji and count).
- **Real-world trigger:** every tap on a reaction pill the signed-in member has not reacted with. All 7 shadcn bases in `apps/app/src/theme/bases.ts` set `muted === accent` in both light and dark modes (e.g. mist light `#f1f3f3`, mist dark `#22292b`), and `pill` and `pressed` both set `borderColor` to their surface token, so pressing an unchosen pill produces no visible surface or border change until the server's `reactions` frame arrives.

**Evidence**

```ts
// apps/app/src/ui/reaction-pill-colours.ts:14-18
export const REACTION_PILL_COLOURS = {
  unchosen: { surface: 'muted', count: 'foreground' },
  chosen: { surface: 'primarySoft', outline: 'primaryText', count: 'foreground' },
  pressed: { surface: 'accent', count: 'accentForeground' },
} as const satisfies Record<string, Record<string, keyof ColourTokens>>
```

**Failure mode** — executed over `Object.keys(BASES)` × `['light', 'dark']` with `resolveTheme`: `t.muted === t.accent` prints `true` on all 14 combinations. The doc comment's "as a list row does" is false because a list row transitions from `card` to `accent` (which differ), whereas an unchosen pill sits on `muted`.

**Recommended fix**

```diff
-  pressed: { surface: 'accent', count: 'accentForeground' },
+  pressed: { surface: 'primarySoft', count: 'foreground' },
```

**Remediation brief**

- **Design intent:** each pill state (`unchosen`, `chosen`, `pressed`) picks its tokens from `REACTION_PILL_COLOURS`, and every count-on-surface pair is checked at WCAG AA in `theme.ts`'s `PAIRS`. Pressing an unchosen pill must visibly change its fill (`muted` → `primarySoft`), and pressing a chosen pill visibly drops its `primaryText` outline (`primaryText` → `primarySoft`), on every base in both modes. `foreground` on `primarySoft` already passes AA across all 7 bases × 2 modes (lowest 12.34:1 on olive dark).
- **Full surface:** `apps/app/src/ui/reaction-pill-colours.ts:11-12` (update doc comment so it describes `primarySoft` rather than `accent` / list row) and `:17`; `apps/app/test/reaction-pill-colours.test.ts:43-51` (delete the tautological `deepEqual` block that restates the constant and replace it with the cross-base rule test below).
- **Must preserve:** all AA contrast assertions and the 3:1 outline check in `apps/app/test/reaction-pill-colours.test.ts`; `apps/app/test/theme.test.ts`; `EDGE` border width on all states so layout never shifts; oversight pills remain disabled and unpressable.
- **Do not touch:** `chosen` (`primarySoft` fill, `primaryText` outline, `foreground` count) and `unchosen` (`muted` fill, `foreground` count).
- **Proof:** replace `apps/app/test/reaction-pill-colours.test.ts:43-51` with a test that loops `Object.keys(BASES)` × `['light', 'dark']` via `resolveTheme` and asserts `tokens[pressed.surface] !== tokens[unchosen.surface]` and `tokens[pressed.surface] !== tokens[chosen.outline]` (note: do not assert `pressed.surface !== chosen.surface`, which would fail against `primarySoft`). Red now (`muted === accent`), green after. Run `pnpm --filter @phon/app test`.

### 3. A reactor who joined after the people list loaded reads "Former member" in the who-reacted sheet — LOW

- **Location:** `apps/app/src/channel-messages.ts:473-486` (`unnamedAuthors`), called at `apps/app/app/channels/[channelId].tsx:440-446`
- **Attribution:** introduced, `02170eb` (phon#16 A long press on a reaction pill lists who reacted). `f6d1aa9` fixed the history half (`apps/server/src/worker.ts:375-380`), leaving the live re-read half (`unnamedAuthors`) inspecting only `authorId`.
- **Real-world trigger:** a roster sync adds a new member to a channel while another member already has that channel open; the new member reacts to a message before posting one; the reader long-presses the pill and sees `"Former member"` until reopening the channel. Capped at LOW because it requires a mid-session roster addition reacting before posting.

**Evidence**

```ts
// apps/app/src/channel-messages.ts:479-485
  if (names === null) return []
  const unnamed = new Set<string>()
  for (const { authorId } of messages) {
    if (authorId === me.personId || names.has(authorId) || asked.has(authorId)) continue
    unnamed.add(authorId)
  }
  return [...unnamed]
```

**Failure mode** — executed via Node: `unnamedAuthors([msg], new Map([['p2', 'Bea']]), me, new Set())` where `msg.authorId` is `'p2'` and `msg.reactions` is `[{ emoji: '👍', personIds: ['p3'] }]` returns `[]`. No re-read of `/channels/:id/people` is triggered, and `reactorNames` renders `'p3'` as `"Former member"`.

**Recommended fix**

```diff
-  for (const { authorId } of messages) {
-    if (authorId === me.personId || names.has(authorId) || asked.has(authorId)) continue
-    unnamed.add(authorId)
-  }
+  for (const { authorId, reactions } of messages) {
+    for (const personId of [authorId, ...reactions.flatMap((reaction) => reaction.personIds)]) {
+      if (personId === me.personId || names.has(personId) || asked.has(personId)) continue
+      unnamed.add(personId)
+    }
+  }
```

**Remediation brief**

- **Design intent:** the channel screen resolves both authors and reactors via `authorName` from `channelNames(listNames, historyAuthors)`. Any person ID absent from `names` (other than `me.personId`) triggers one re-read of the channel's people list per opening (`askedAuthors`), so mid-session additions are named instead of labelled `"Former member"`.
- **Full surface:** `apps/app/src/channel-messages.ts:467-486` (function and its JSDoc comment); `apps/app/app/channels/[channelId].tsx:438-439` (comment above the effect); `apps/app/test/channel-messages.test.ts:357-375`.
- **Must preserve:** all four existing `unnamedAuthors` cases in `apps/app/test/channel-messages.test.ts` (once per unnamed author, skip `me`, skip already-asked IDs, empty when `names` is null); a departed member triggers at most one re-read per opening.
- **Do not touch:** `authorName`, `reactorNames`, and `apps/server/src/worker.ts` (already names history reactors).
- **Proof:** add a case to `apps/app/test/channel-messages.test.ts` where a named author's message has a reaction from an unnamed `personId`, asserting `unnamedAuthors` returns `[personId]`. Red now (`[]`), green after. Run `pnpm --filter @phon/app test`.

### 4. An admin sees reactions on a deleted message, can tap them, and an open who-reacted sheet stays open when the message is soft-deleted — LOW

- **Location:** `apps/app/src/channel-messages.ts:453-456` (`toChatMessages`), `apps/app/app/channels/[channelId].tsx:645-650` (`reactors` memo)
- **Attribution:** pre-existing, untouched for `toChatMessages` (`git show fc159ba:apps/app/src/channel-messages.ts` lines 451–454 already mapped `reactions` unconditionally); introduced in `02170eb` for the who-reacted sheet staying open when an `updated` frame marks the message deleted.
- **Real-world trigger:** an admin (the only role that retains deleted messages marked `"Deleted"`) views a channel containing a soft-deleted message that had reactions: pills render and accept taps (which the server rejects with an error frame), and an already-open who-reacted sheet stays open if the message is deleted while open. Follow-up ticket material rather than a PR gate.

**Evidence**

```ts
// apps/app/src/channel-messages.ts:447,453-456
deleted: message.deleted !== undefined,
...
reactions: message.reactions.map(({ emoji, personIds }) => ({
  emoji,
  userIds: personIds,
})),

// apps/app/app/channels/[channelId].tsx:647-649
const shown = messages.find((candidate) => candidate.id === reactorsOf)
if (shown === undefined || shown.reactions.length === 0) return null
return reactorNames(shown.reactions, me, names)
```

**Failure mode** — executed via Node: `toChatMessages([deletedMsg], me, names)[0]` yields `deleted: true` with `reactions: [{ emoji: '👍', userIds: ['p3'] }]`. In `[channelId].tsx:648`, `shown.deleted` is ignored so `reactors` remains non-null while the message is marked deleted.

**Recommended fix**

```diff
// apps/app/src/channel-messages.ts:453-456
-        reactions: message.reactions.map(({ emoji, personIds }) => ({
-          emoji,
-          userIds: personIds,
-        })),
+        reactions:
+          message.deleted !== undefined
+            ? []
+            : message.reactions.map(({ emoji, personIds }) => ({
+                emoji,
+                userIds: personIds,
+              })),
```

```diff
// apps/app/app/channels/[channelId].tsx:648
-    if (shown === undefined || shown.reactions.length === 0) return null
+    if (shown === undefined || shown.deleted !== undefined || shown.reactions.length === 0) return null
```

**Remediation brief**

- **Design intent:** admins retain soft-deleted messages in history marked `"Deleted"`, with zero actions (`messageMenuActions` returns `[]` at `channel-messages.ts:508`), and the server refuses reactions to deleted messages (`apps/server/test/reactions.test.ts:212-224`). Deleted messages should draw no reaction pills and close any open who-reacted sheet for good.
- **Full surface:** `apps/app/src/channel-messages.ts:453-456`; `apps/app/app/channels/[channelId].tsx:648`; add unit test in `apps/app/test/channel-messages.test.ts` and a router assertion in `apps/app/test/router/reactors-sheet.test.tsx`.
- **Must preserve:** reactions on every non-deleted message; the close-for-good `useEffect` at `[channelId].tsx:652-654`; server soft-delete retaining reaction rows in storage.
- **Do not touch:** `apps/server/src/channel.ts` (server-side refusal and soft-delete storage are right).
- **Proof:** add a `toChatMessages` test asserting a deleted message with reactions outputs `reactions: []`, and a router check that an `updated` frame setting `deleted` closes an open `ReactorsSheet`. Red now, green after. Run `pnpm --filter @phon/app test`.

### 5. The patch's double tap ignores `isMessageGestureEnabled` and defers only `TouchableOpacity` and built-in `LinkParser` presses — LOW

- **Location:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:258` (`lib/Bubble/index.js:296`), `:168-178` & `:212-224` (`lib/Bubble/PressableBubbleRow.js`)
- **Attribution:** introduced, `6e9c0c9` (phon#15) and `7c2182a` (phon#18).
- **Real-world trigger:** none in Phon today (Phon does not set `isMessageGestureEnabled`, uses `reply={{ isEnabled: false }}`, and renders only text, links, and photos). Matters if Phon enables per-message gesture disabling or offers the patch upstream. Capped at LOW.

**Evidence**

```js
// patches/@kesha-antonov__react-native-chat@7.2.0.patch:258 (lib/Bubble/index.js:296)
const onDoubleTap = reactions?.isEnabled ? menu.open : undefined
```

In the installed library, `MessageAudio.js:333`, `MessageFile.js:256`, `MessageLocation.js:135`, `MediaCard.js:98,166`, and `VoiceButton.js:73` all use React Native `Pressable` (with `suppressPressAfterHold`) rather than the library's `TouchableOpacity`, and `LinkParser.js:354-356` skips `deferPress` for custom `matcher.renderLink`.

**Failure mode** — a message with `isMessageGestureEnabled(msg) === false` still receives `deferPress` and the screen-reader `React` action, allowing a screen reader to open the overlay on a gesture-disabled message; double-tapping a voice note or file card acts immediately on tap 1.

**Recommended fix**

```diff
-  const onDoubleTap = reactions?.isEnabled ? menu.open : undefined;
+  const onDoubleTap = reactions?.isEnabled && isGestureEnabled ? menu.open : undefined;
```

Track the remaining `Pressable`-based in-bubble controls in a follow-up ticket before offering the patch upstream, or state the supported bubble types in `pnpm-workspace.yaml`.

**Remediation brief**

- **Design intent:** one flag (`onDoubleTap`) in `lib/Bubble/index.js` gates the double tap, the `DoubleTapWindowContext` press wait, and the screen-reader `React` action together. Including `isGestureEnabled` (already computed at `lib/Bubble/index.js:87`) keeps that single-gate invariant.
- **Full surface:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:258` (refresh `lib/Bubble/index.js` hunk and `index` post-image id, or regenerate via `pnpm patch` / `pnpm patch-commit`); `pnpm-lock.yaml` (`patch_hash` refreshed by `pnpm install`).
- **Must preserve:** `double-tap.test.tsx`, `double-tap-oversight.test.tsx`, `react-action.test.tsx`, `react-action-oversight.test.tsx`, and `chat-patch-worklets.test.ts` all green.
- **Do not touch:** `DoubleTapWindowContext` on `TouchableOpacity` and `LinkParser`.
- **Proof:** `pnpm install --frozen-lockfile && pnpm --filter @phon/app test` green; per-message `isMessageGestureEnabled` is not exposed by Phon's `ChannelScreen`, so note that case as verified by inspection unless a unit test rendering `Bubble` directly is added.

### 6. `bubble-gestures.ts` duplicates the shared socket fake and layout shim, carries stale comments, and leaks `runOnUI` if a test fails before `release()` — LOW

- **Location:** `apps/app/test/router/bubble-gestures.ts:28-43`, `:105-120`, `:177-188`, `:260-269`, `:301-320`, `:323-331`
- **Attribution:** introduced, `6e9c0c9` (phon#15) and `370c3c3` (phon#18 review pass 1 finding 1), retained alongside `channel-socket.ts` and `chat-layout.ts` after merge `c51b8b4`.
- **Real-world trigger:** none for a user; test-maintenance debt violating `nearest-in-repo-precedent` and `comments-must-be-load-bearing`. Two socket fakes (`SocketThatOpens` using `setTimeout(0)` vs `installChannelSocket` using `Promise.resolve()`) and two `useSharedValue().modify` + layout shims can drift; comments at `:260-262` and `:324-325` falsely claim Jest never lays out the list; and `holdTheUiThread` (`:301-320`) mutates `reanimated.runOnUI` without an `afterEach` restore, so an assertion failure before `uiThread.release()` leaves `runOnUI` holding worklets for every later test in the file.

**Evidence**

```ts
// apps/app/test/router/bubble-gestures.ts:308-319
  reanimated.runOnUI =
    (worklet) =>
    (...args) => {
      held.push(() => worklet(...args))
    }
  return {
    release: () =>
      act(async () => {
        reanimated.runOnUI = runOnUI
        for (const worklet of held.splice(0)) worklet()
      }),
  }
```

**Failure mode** — if `expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()` fails in `react-action.test.tsx:53`, `release()` never runs and `reanimated.runOnUI` stays stubbed for `react-action.test.tsx:63`, causing cascading false failures. Meanwhile `SocketThatOpens` uses `setTimeout(0)`, which `channel-socket.ts:50-51` notes stalls under fake timers.

**Recommended fix**

Have `openChannelShowing` call `installChannelSocket()` (`./channel-socket`) and `layOutChat()` (`./chat-layout`), delete `SocketThatOpens`, the duplicate `useSharedValue` proxy, and `layOutTheMessageList`, use `fireEvent.press` / `fireEvent(..., 'accessibilityAction', ...)` in `tapTheLink` / `performTheAction` (or update their comments to state the real reason if direct calls remain necessary), and restore `reanimated.runOnUI` in a `try/finally` or `afterEach` hook inside `holdTheUiThread`.

**Remediation brief**

- **Design intent:** router tests share one fake per boundary (`fakes.ts`, `channel-socket.ts`, `chat-layout.ts`) and leave global mocks clean after every test even on failure.
- **Full surface:** `apps/app/test/router/bubble-gestures.ts`; importers: `double-tap.test.tsx`, `double-tap-oversight.test.tsx`, `react-action.test.tsx`, `react-action-oversight.test.tsx`, `reaction-bar-placement.test.tsx`, `reaction-pill-registry.test.tsx`.
- **Must preserve:** all 6 importing Jest suites pass (`pnpm --filter @phon/app exec jest test/router`), including the fake-timer double-tap tests and `reaction-bar-placement.test.tsx`'s `useAnimatedStyle` proxy.
- **Do not touch:** the Gesture Handler `isTestEnv` mocks and `fireGestureHandler` / `getByGestureTestId` helpers.
- **Proof:** `pnpm --filter @phon/app exec jest test/router` passes; `grep -n "class SocketThatOpens\|layOutTheMessageList" apps/app/test/router/bubble-gestures.ts` returns no matches.

### 7. The worklet guard test stays green when a worklet calls a plain JS function synchronously, and checks only 8 UI-thread APIs at argument 0 — LOW

- **Location:** `apps/app/test/chat-patch-worklets.test.ts:31-40`, `:101-110`, `:115-161`
- **Attribution:** introduced, `388fafd` (phon#13 close-out fix 1: double-tap gesture callbacks are not worklets).
- **Real-world trigger:** none on today's shipped callbacks (all three double-tap callbacks correctly use `runOnJS`). Bites future edits to the patch: removing `runOnJS(...)` inside a `"worklet"` throws synchronously on the UI runtime at the first gesture while this guard stays green. Capped at LOW on this branch; upgrade to MEDIUM before extending the patch or offering it upstream.

**Evidence**

```ts
// apps/app/test/chat-patch-worklets.test.ts:101-110
function isWorklet(path: NodePath) {
  if (!path.isCallExpression() || !path.get('callee').isFunctionExpression()) return false
  let hasHash = false
  path.get('callee').traverse({
    enter: (name: NodePath) => {
      if (name.isIdentifier({ name: '__workletHash' })) hasHash = true
    },
  })
  return hasHash
}
```

**Failure mode** — executed `sh docs/reviews/phon-13/repro/worklet-direct-call.sh`: rewrites `runOnJS(measureBubble)();` to `measureBubble();` in a scratch copy of `PressableBubbleRow.js` (3 matches printed) and runs `chat-patch-worklets.test.ts` against it — exits 0 with `pass 9 / fail 0`. Also misses `withTiming`/`withSpring` completion callbacks (args 2/3), `useAnimatedReaction` (args 0/1), and `Gesture.<Type>().on*` builder chains.

**Recommended fix**

1. For each collected worklet in `uiThreadCallbacks`, walk its compiled factory's inner function body and fail if any bare identifier listed in that worklet's `__closure` (other than `runOnJS` / `scheduleOnRN`) is invoked directly unless its resolved values in the component scope are also worklets.
2. Replace `UI_THREAD_CALLS` with a `Map<string, number[]>` matching `react-native-worklets/plugin/index.js`'s `reanimatedFunctionArgsToWorkletize` table, plus `Gesture.<X>().on*` builder callbacks.

**Remediation brief**

- **Design intent:** `chat-patch-worklets.test.ts` compiles every `.js` file touched by the patch with `babel-preset-expo` (Metro's preset) so worklet defects that Jest ignores fail CI before reaching a device.
- **Full surface:** `apps/app/test/chat-patch-worklets.test.ts:28-40`, `:101-110`, `:115-161`, `:164-174` (sanity case should assert the direct-call checker inspected the double-tap callbacks).
- **Must preserve:** all 9 cases green on HEAD (`pnpm --filter @phon/app test`); red on the three double-tap callbacks if their `"worklet";` directives are deleted; `BubbleMenu.js`'s `runOnUI`, single tap's `runOnJS: true`, and `TouchableOpacity.js`'s `useAnimatedStyle` remain green.
- **Do not touch:** the patch's `"worklet";` directives and `runOnJS` calls.
- **Proof:** `sh docs/reviews/phon-13/repro/worklet-direct-call.sh` exits 0 now and must exit non-zero failing `lib/Bubble/PressableBubbleRow.js` on `onBegin` after the fix; then `pnpm --filter @phon/app test` green.

### 8. Placement tests omit case 3 (finger fallback), reverse follow (`keyboardDidShow`), case 2's card, case 1's card upper bound, and trigger isolation — LOW

- **Location:** `apps/app/test/router/reaction-bar-placement.test.tsx:94-149`
- **Attribution:** introduced, `bae592d` (close-out fix 2) and `a3ae2b8` (round 3 finding 1).
- **Real-world trigger:** none for a user; a coverage gap (`tests-can-go-red`, `test-every-fallback-path`). Case 3 (finger fallback) is the placement used for the bottom message above the composer, and `keyboardDidShow` (Case 1 → Case 2) is the symmetric half of the follow path.

**Evidence**

```ts
// apps/app/test/router/reaction-bar-placement.test.tsx:106-107,134-148
  const menuTop = placedTop(screen.getByRole('button', { name: 'Report' }))
  expect(menuTop).toBeGreaterThanOrEqual(bubble.pageY + bubble.height)
...
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  await act(async () => {
    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
  })
  ...
  expect(barTop + BAR_HEIGHT).toBeLessThanOrEqual(moved.pageY)
```

**Failure mode** —

- Test 1 (`:107`) has no upper bound on `menuTop`, so it passes on the old placement (card at 378).
- Test 2 (`:110-122`) never checks the Report card's position.
- Case 3 (finger fallback at the bottom of the list) has no test.
- Test 3 (`:136-145`) fires both `keyboardDidHide` (immediate re-measure) and `KEYBOARD_SETTLE_MS` (which also triggers `LiftedBubble`'s 350 ms post-mount re-measure at `LiftedBubble.js:48`), so removing the `keyboardDidHide` emit leaves test 3 green; and `barTop + BAR_HEIGHT <= moved.pageY` has no lower bound, so `followDy = 0` (bar stuck at 150) passes that line.
- The reverse follow (`keyboardDidShow`, Case 1 → Case 2) is untested.

**Recommended fix**

1. In test 1, add `expect(menuTop).toBeLessThanOrEqual(bubble.pageY + bubble.height + NEXT_TO)`.
2. In test 2, assert the Report card's top is `>= barTop + BAR_HEIGHT` and `<= barTop + BAR_HEIGHT + NEXT_TO`.
3. Add a test for case 3 (bubble near the bottom, e.g. `pageY: 740, height: 30`): assert both bar and card sit at or above `bubble.pageY`.
4. In test 3, flush the post-mount `KEYBOARD_SETTLE_MS` timer _before_ switching `measureTheBubbleAs` and emitting `keyboardDidHide` (removing the post-emit timer advance), and add `expect(barTop + BAR_HEIGHT).toBeGreaterThanOrEqual(moved.pageY - NEXT_TO)`.
5. Add a reverse-follow test (`pageY: 360` → flush `KEYBOARD_SETTLE_MS` → switch to `pageY: 60` → emit `keyboardDidShow`) asserting both bar and card end stacked below `moved`.

**Remediation brief**

- **Design intent:** `LiftedBubble` re-measures 350 ms after mount and on `keyboardDidHide`/`keyboardDidShow` (immediately and 350 ms later). Each branch of `placeBlocks` (case 1 above/below, case 2 stacked below, case 3 finger fallback) and both follow directions must have tight bounds on both bar and card, with one isolated trigger per follow test.
- **Full surface:** `apps/app/test/router/reaction-bar-placement.test.tsx:94-149`.
- **Must preserve:** all existing cases green on HEAD; test 3 red if `menuTop` reverts to `containerTop + opened.menuOffset`; `afterEach` restoring `measure`.
- **Do not touch:** `placeBlocks` (finding 1 owns `placement.js`).
- **Proof:** verify each new bound fails against a mutated scratch copy of `placement.js` loaded via Jest `moduleNameMapper` (and test 3 fails if `DeviceEventEmitter.emit('keyboardDidHide', null)` is removed), then `pnpm --filter @phon/app test` green.

### 9. Single-tap delay tests do not pin the 300 ms window, and the oversight pill test omits long press and `showReactors` — LOW

- **Location:** `apps/app/test/router/double-tap.test.tsx:66-74,172-180`; `apps/app/test/router/reaction-pills-oversight.test.tsx:54-78`
- **Attribution:** introduced, `f62e5c7` (phon#14), `6e9c0c9` (phon#15), `02170eb` (phon#16).
- **Real-world trigger:** none for a user; coverage gaps (`tests-can-go-red`, `tests-state-a-rule`). Raising `DOUBLE_TAP_MS` to 900 ms would pass both single-tap tests (`findByTestId` / `waitFor` advance fake timers up to 1000 ms), and passing `onLongPress` or `showReactors` to a disabled oversight pill would go unnoticed.

**Evidence**

```ts
// apps/app/test/router/double-tap.test.tsx:70-73
await tapThePhoto()
expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
expect(await screen.findByTestId('media-viewer-pager')).toBeOnTheScreen()

// apps/app/test/router/reaction-pills-oversight.test.tsx:72-77
for (const pill of [thumbs, pray]) {
  expect(pill).toBeDisabled()
  await fireEvent.press(pill)
}
expect(socket.sent).toEqual([])
```

**Failure mode** — `double-tap.test.tsx` only proves the photo viewer and link do not open synchronously, never that they wait ~300 ms (and no test exercises double-tapping a link); `reaction-pills-oversight.test.tsx` never fires `longPress` or checks `accessibilityActions` on the oversight pills, and Testing Library skips `press` on a disabled `Pressable`, so `ChannelScreen`'s `if (me === null || overseeing) return` guard is never exercised through the UI.

**Recommended fix**

1. In `double-tap.test.tsx:66-74` and `:172-180`, advance fake timers by `299` ms (`DOUBLE_TAP_MS - 1`), assert nothing opened, then advance `2` ms and assert the viewer / `Linking.openURL` opened.
2. In `reaction-pills-oversight.test.tsx:72-77`, also `fireEvent(pill, 'longPress')`, assert `screen.queryByLabelText('Who reacted')` is null, assert `pill.props.accessibilityActions` is undefined, and note in the file's limits comment that `ChannelScreen`'s `|| overseeing` guard in `onReactionPress` is unreachable through disabled pills and is backed by server refusal.

**Remediation brief**

- **Design intent:** single taps inside a double-tap-enabled bubble wait `DOUBLE_TAP_MS` (300 ms) before acting; under oversight, pills are disabled with no tap, no long press, and no `showReactors` action.
- **Full surface:** `apps/app/test/router/double-tap.test.tsx:66-74,172-180`; `apps/app/test/router/reaction-pills-oversight.test.tsx:8-12,72-78`.
- **Must preserve:** one launch per file (`fakes.ts` rule); both double-tap tests remain red when `deferPress` is absent.
- **Do not touch:** `DOUBLE_TAP_MS` (`300`), `ChannelScreen`'s `|| overseeing` guard.
- **Proof:** the new timer bounds fail if `DOUBLE_TAP_MS` is changed to `900` in a scratch copy; the oversight assertions fail if `onLongPress` or `accessibilityActions` is passed when `readOnly` is true. Run `pnpm --filter @phon/app exec jest test/router/double-tap.test.tsx test/router/reaction-pills-oversight.test.tsx`.

### 10. Comment hygiene — LOW (aggregated)

- `pnpm-workspace.yaml:9-14` — lists phon#15 (double tap), phon#17 (pill registry), and phon#18 (React action), omitting close-out fix 2's reaction bar placement hunk (`lib/components/ContextMenu/placement.js`) → add a sentence noting the reaction bar and menu placement fix.
- `packages/api-types/src/index.ts:100-102` — "the authors in the order each first posted, then each reactor who never posted" → "in the order each first appears in the history, as an author or a reactor" (`apps/server/src/worker.ts:375-380` interleaves each message's author with its reactors).
- `apps/app/src/channel-messages.ts:382-384` — "now. The" breaks mid-sentence onto its own line → rewrap the paragraph.
- `apps/app/src/chat-reactions.tsx:17` — 153-column line in a 100-column file → rewrap.
- `apps/app/src/chat-reactions.tsx:66-68` — "There is no registry outside the bubble in the list, so the lifted copy in the overlay never takes its place." → "The overlay's lifted copy draws no custom reactions display, so it never takes the pills' places." (`BubbleMenu.js:247` renders `BubbleBody` only.)
- `patches/@kesha-antonov__react-native-chat@7.2.0.patch:103-104` (`lib/Bubble/PressableBubbleRow.js`) — "holds the waiting tap until it lifts" → "holds the waiting tap for up to `TAP_HOLD_MS` from each touch-down" (`holdPendingPress` re-arms a fixed 500 ms timer).
- `patches/@kesha-antonov__react-native-chat@7.2.0.patch:329-330` (`lib/components/ContextMenu/placement.js`) — "where that does not fit, the bar and the card sit just below the message" → "where the bar has no room above, the bar and the card sit just below the message" (when only the card lacks room below, case 2 needs even more room below and always falls through to case 3).
- `apps/app/test/chat-patch-worklets.test.ts:30` — "Reanimated's calls and hooks that run their first argument on the UI thread." → "Worklets and Reanimated calls and hooks that run their first argument on the UI thread."
- `apps/app/test/router/reaction-bar-placement.test.tsx:21` — "How long the lifted bubble waits before it measures the message again" → "How long the lifted bubble waits, after mount and after each keyboard event, before it measures the message again (a keyboard event also measures immediately)".
- `apps/app/test/router/reaction-bar-placement.test.tsx:42-43` — "a phone's UI thread applies it at once. This style works itself out each time it is read, so a test sees the popup's glide after the message." → "a phone's UI thread applies it as it changes. This style works itself out each time it is read, so with the mock jumping timing to its end, a test sees where the popup's glide after the message ends."
- `apps/app/test/router/reaction-bar-placement.test.tsx:79` — `movedBy` shares its name with `placement.js`'s `movedBy` (message movement) while summing ancestor `translateY` transforms → rename to `translatedBy` (or add a one-line JSDoc).
- `apps/app/test/router/reaction-bar-placement.test.tsx:91-93` — history comment ("The overlay used to put its top at the finger...") → rewrite to describe the invariant without changelog narration (`comments-must-be-load-bearing`).

## Needs Further Investigation

### A. Server test suite, builds, and private-terms check in an unsandboxed environment

In this sandboxed run, `pnpm --filter @phon/server test` (Miniflare/`workerd`), `pnpm build` (Wrangler and Expo config directories), and `pnpm check:private --range origin/main..HEAD` (`~/.config/phon/private-terms.txt`) could not execute. Confirm all three pass in CI or an unsandboxed shell on `6e3ab54` (note: round 4 verified all three green on `72716cd`, and `6e3ab54` changed only markdown padding in `pre-pr-review-3.md`).

### B. Expanded emoji picker visual check on a device after fixing finding 1

Nick's Simulator walk (recorded in `docs/HANDOFF-phon-13.md`) already settled earlier rounds' walk gates A, B, and C. Once finding 1 is fixed, confirm on the Simulator that tapping `"more reactions"` after a keyboard-hide follow keeps the entire 340-point emoji grid inside the safe area.

## Reviewed and Dismissed

- `apps/server/src/church-directory.ts` SQLite 100-variable limit when `worker.ts` passes both authors and reactors to `authorNames` — `avatarsOf` queries `WHERE church_id = ?` and filters in JS (`church-directory.ts:2540-2553`), and `currentPerson` queries one ID at a time, so there is no `IN (?, ...)` parameter overflow.
- `Bubble/index.js` rendering Phon's custom pills (`reactionsBelow`) outside `bubbleContainerRef` — verified that while the overlay is open, `t20` hides `customReactions` with `opacity: 0` (`Bubble/index.js:286`) while keeping them laid out so `measureReactionTarget` still lands the flight accurately on `emojiRef` (`box.pageY - bubble.pageY` is positive and `pageY + reactionTarget.y` equals `box.pageY + box.height / 2`), and the pills remain hidden until after the flight finishes. (Round 3's dismissal note at `pre-pr-review-3.md:138` gave the wrong reason — `bubbleContainerRef` does not wrap custom pills — but the runtime behaviour holds.)
- `ReactorsSheet` state cleanup on channel switch and eviction — `useFocusEffect` (`[channelId].tsx:192`) and eviction (`[channelId].tsx:314`) both call `setMessages([])`, which turns `reactors` to `null` and triggers the cleanup `useEffect` (`[channelId].tsx:652-654`) to reset `reactorsOf` to `null`; `not-signed-in` unmounts the sheet.
- `ReactorsSheet` empty `names` list under an emoji while the people list has not loaded yet — intentional recorded behaviour pinned by `apps/app/test/reaction-pills.test.ts:113-129`.
- `renderReactions` identity stability in `[channelId].tsx` — `renderComponentOrElement` (`lib/utils.js:18`) calls function render props directly without remounting, and `renderReactions` is memoised on `[overseeing, onShowReactors]`.
- `onReactionPress` closing over `messages` causing `reactions` object identity churn — pre-existing on `$BASE` (`git show fc159ba:apps/app/app/channels/[channelId].tsx`).
- React Compiler cache slot sizes (`_c(n)`) across all patched files (`PressableBubbleRow` `_c(35)`, `Bubble` `_c(122)`, `TouchableOpacity` `_c(34)`, `LinkParser` `_c(44)`) — every added cache index is within bounds and matches its guard condition.
- `blend()` hex channel rounding in `apps/app/src/theme/theme.ts:203-212` — for valid 2-hex-digit channels and `0 <= amount <= 1`, `Math.round` always produces an integer in `0..255`, so `padStart(2, '0')` always emits `#rrggbb`.
- `ReactionIcon` Dynamic Type scaling — `apps/app/src/chat-reactions.tsx:125-133` omits `allowFontScaling`, so React Native's default `true` applies and both emoji and count grow with Dynamic Type.
- Patch validity and lockfile hash — reverse-apply and forward-apply round-trip cleanly with 0 bytes diff, and sha256 matches all three `pnpm-lock.yaml` entries.

## Minor / nits

- `apps/app/src/chat-reactions.tsx:44,116`: a pill is 28 points tall with `hitSlop={4}` equal to the gap (`4`), so adjacent pills' hit areas touch/overlap and height sits under the theme's `minTapTarget` (44 pt), though above WCAG 2.5.8's 24 pt.
- `apps/app/src/ui/reaction-pill-colours.ts:14`: nested token map where sibling colour tables (`screen-colours.ts`) are flat `Record<string, keyof ColourTokens>`.
- `patches/@kesha-antonov__react-native-chat@7.2.0.patch`: `.js.map` source maps are not regenerated for patched files; `reactAction` is added as a required key on `ChatLabels` with an English default only; `measureBubble(onMeasured)` invokes `onMeasured` even if `measure()` returns null; the React screen-reader action does not check `justOpened`.
- `apps/app/test/router/channel-socket.ts:64-66`: `send` records frames regardless of `readyState` (a real WebSocket throws while `CONNECTING`).
- `apps/app/test/router/react-action.test.tsx:63-71`: repeats the long-press check already covered in `double-tap.test.tsx:47-55`; `react-action-oversight.test.tsx:22` checks that no 👍 is shown before performing any gesture.
- `apps/app/test/router/reaction-bar-placement.test.tsx` / `placement.js`: when `movedBy === 0`, `followed` stays `opened` even if `bubbleHeight` changes; close-animation scale origin stays at `containerTop`; `TAIL_DROP` duplicates `15` from `ReactionsBar.js:136`; `cardMaxBottom` and `maxY` do not subtract keyboard height.

## Test quality

Tests added across the whole branch: 23 router cases across 9 files, 28 node cases across 3 new files plus updates to `apps/app/test/theme.test.ts`, and 1 server case in `apps/server/test/reactions.test.ts`.

- **Base-checkout oracle (`git worktree add` at `$BASE`):** not run (prohibited for Antigravity runs; see `What was verified and how`).
- **Tautology shapes found:** 1 — `apps/app/test/reaction-pill-colours.test.ts:43-51` (`assert.deepEqual(REACTION_PILL_COLOURS, ...)` restates the constant verbatim, violating `tests-state-a-rule` and `tests-can-go-red`; scheduled for deletion and replacement under finding 2).
- **Coverage & strength gaps:** findings 7 (`chat-patch-worklets.test.ts` misses direct JS calls inside worklets and extra UI-thread APIs), 8 (`reaction-bar-placement.test.tsx` missing case 3, reverse follow, card bounds, trigger isolation), and 9 (`double-tap.test.tsx` missing 300 ms timer pin and link double tap; `reaction-pills-oversight.test.tsx` missing long press and `showReactors`). Additionally: `apps/app/test/router/reaction-pill-registry.test.tsx:74-84` checks only registry keys rather than ref identity across lifting; `apps/app/test/router/reaction-pills.test.tsx:71` and `apps/app/test/router/reactors-sheet.test.tsx:90` bundle multiple rules under a single `test` name.

## Prior-review closure

Across rounds 1 to 4:

- **Fixed:** round 3 finding 1 (MEDIUM, card follow offset, fixed at `a3ae2b8` — verified by `follow-card-over-message.sh` exiting 0) and round 4 finding 1 (LOW, markdown table lint in `pre-pr-review-3.md`, fixed at `6e3ab54` — verified by `pnpm lint` exiting 0).
- **Overturned dismissal:** rounds 3 and 4 dismissed `panelTop` on the false premise that Phon passes no `renderExpandedPicker` and therefore never renders the expanded picker. This review proves `hasExpand` is `true` in Phon via `useResolvedReactions.js:73`, and surfaces finding 1 (MEDIUM) with repro `docs/reviews/phon-13/repro/follow-panel-off-screen.sh`.
- **Still open (LOW tail, previously deferred):** findings 2 through 10 above carry forward every still-present LOW from rounds 1 to 4 (re-verified against HEAD `6e3ab54`), with finding 2's broken proof corrected and two newly spotted items folded in (`pnpm-workspace.yaml` comment omission in finding 10, `holdTheUiThread` cleanup leak in finding 6).

## Before opening the PR

- **CI readiness:** `pnpm lint`, `pnpm typecheck`, `@phon/app` node + Jest tests, and root Vitest are green at `6e3ab54`; confirm server Vitest, `pnpm build`, and `pnpm check:private --range origin/main..HEAD` green outside the sandbox.
- **Commit hygiene:** working tree was clean at `6e3ab54`; only `docs/reviews/phon-13/pre-pr-review-5.md` and `docs/reviews/phon-13/repro/follow-panel-off-screen.sh` were added by this review.
- **Likely reviewer asks:** PR #41 body already notes the server history reactor-naming change (`f6d1aa9`) and the pre-existing reaction bar placement fix (`bae592d`, `a3ae2b8`); note finding 1's `panelTop` follow fix once it lands, and whether the patch will be offered upstream after the pilot.

## Verdict

**Not ready as-is; ready once finding 1 is fixed.** Finding 1 (MEDIUM) is a verified display bug in the exact `placement.js` follow path this branch already patches, previously missed only because rounds 3 and 4 falsely assumed Phon had no expanded emoji picker. Fixing it is one line in the existing `placement.js` patch hunk, proved by `docs/reviews/phon-13/repro/follow-panel-off-screen.sh`. Findings 2 through 10 are all LOW and can either land with it or be tracked as follow-up tickets.

## Remediation — 2026-12-02

| Finding                   | Commit                                                                                                       | Proof                                                                                                                                                                                                                                                                                                                                                   | Comments added                                                                                                                                                        | Verify verdict                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1 (MEDIUM)                | `1e51677` phon#13 pre-PR review 5 finding 1: the expanded emoji panel stays on screen when the message moves | red→green: `cd apps/app && pnpm exec jest test/router/reaction-bar-placement.test.tsx` (new test 4 red before, panel bottom 1434 on the 1334-point Jest window; green after) and `sh docs/reviews/phon-13/repro/follow-panel-off-screen.sh` (exit 1 "panel overflows the safe area" before, exit 0 "panel inside the safe area", panel 476..816, after) | 3 (test file only: the Reanimated 4.7.1 shared value workaround, the `pressInThePopup` JSDoc on the Jest `Modal` and `pointerEvents`, the new test's choice of frame) | fixed, with one introduced LOW transient (below) |
| 2 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 3 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 4 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 5 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 6 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 7 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 8 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 9 (LOW)                   | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |
| 10 (LOW, comment hygiene) | — deferred                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                     | LOW tail, left for Nick (eng-pipeline#34)        |

Must preserve, checked: `sh docs/reviews/phon-13/repro/follow-card-over-message.sh` exits 0; tests 1 to 3 of `apps/app/test/router/reaction-bar-placement.test.tsx` and `apps/app/test/chat-patch-worklets.test.ts` green; `pnpm install --frozen-lockfile` succeeds. Differential sweep in a scratch dir, `placeMenu` before and after the fix over 402 × 874 (insets 62 / 34), 750 × 1334 (0 / 0) and 375 × 667 (20 / 0), bubble y 40 to the bottom in 40-point steps, moved by −300 to +300, heights 30, 60 and 200, 0 to 4 rows, LTR and RTL, with and without reactions (39,936 inputs): `movedBy === 0` identical in every input, no field other than `panelTop` differs anywhere, and the expanded panel leaves the safe area in 3,376 inputs before and 0 after. With no reactions, `panelTop` differs in 10,946 inputs after a follow; see Approach decisions for why that is accepted. Patch file checks: the installed `placement.js` hashes to the new post-image `e08b706`, and the three `patch_hash` occurrences in `pnpm-lock.yaml` carry `f652c437…`, the patch's `shasum -a 256`. Full checks at `1e51677`: `pnpm lint`, `pnpm typecheck`, `pnpm test` (app node 404 / 404, app Jest 25 suites / 48 tests, server 39 files / 923 tests, root 7 files / 89 tests), `pnpm build`, `pnpm check:private --range origin/main..HEAD`, all exit 0 on the first run, which also settles Needs Further Investigation A. One verify agent ran (the fix touched the shared `placeMenu` core): "fixed", with the patch reverse- and forward-applying cleanly, a 38,400-input matrix (moves −700 to +700, fractional insets) showing 0 panels off the safe area, and the new test red against the old `panelTop` line while test 3 still goes red with the follow broken. Needs Further Investigation B (the Simulator check) is still open.

### Known regressions, deferred

- The expanded emoji panel jumps for up to 250 ms when a follow starts while it is already open — introduced by `1e51677`, verdict "`panelTop` is a plain prop, so it now changes instantly when a follow happens. Meanwhile `followY` glides to `followDy` over `FOLLOW_MS = 250` … The end position is now always correct. Only the first ~250 ms is wrong." (on 402 × 874: opened at 300 and moved +450, it jumps to 57, above the safe top, then glides to 476). Not fixed because the brief's Must preserve declared this transient (the same mechanism as `a3ae2b8`'s `menuTop`), and the fix, clamping inside the `ReactionsBar` worklet against the live `followY.value`, touches `ReactionsBar.js`, which the brief marks do-not-touch. Filed as a stage 2 proposal.

### Rework briefs

None; no rework pass ran.
