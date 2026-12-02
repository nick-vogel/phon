# Pre-PR review: phon#13 Reactions as pills under the message, and a double tap to react

**Branch:** `phon-13-reaction-pills` vs `origin/main` (merge-base `fc159baa38b75760fc02f9e923b0a0b580b160c2`, "Merge pull request #12 from nick-vogel/phon-5-send-always-visible")
**Reviewed at:** HEAD `836ff86` (phon#18 A React screen-reader action opens the reaction bar) + 0 files with uncommitted changes, 0 untracked files, 29 files total, +2466 / −17
**Reviewed against:** the epic phon#13 (its body is the spec) and its sub-issues phon#14, #15, #16, #17 and #18; `README.md`; `.claude/rules/public-repository.md`; the global rules; no plan docs or prior review docs in `docs/`
**Date:** 2026-12-01
**Reviewer:** 3 code-review agents + 1 base-oracle agent + verify pass

## What was verified and how

| Check                                                                               | Method                                                                                                                                          | Result                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed packages match the lockfile                                               | `readlink apps/app/node_modules/@kesha-antonov/react-native-chat` before and after `pnpm install --frozen-lockfile`                             | Before the install the integration worktree held the **unpatched** library (no `patch_hash` in the resolved path, 0 `onDoubleTap` in `lib/Bubble/index.js`). After it, the patched copy (4 matches). Every result below is from the patched install. CI installs fresh, so this does not affect the PR. |
| Lint                                                                                | `pnpm lint`                                                                                                                                     | pass (288 files)                                                                                                                                                                                                                                                                                        |
| Typecheck                                                                           | `pnpm typecheck`                                                                                                                                | pass (app, app router tests, server, api-types)                                                                                                                                                                                                                                                         |
| Tests                                                                               | `pnpm test`                                                                                                                                     | pass: app Jest 24 suites / 44 tests, app node tests, server 39 files / 923 tests, root 7 files / 89 tests                                                                                                                                                                                               |
| Build                                                                               | `pnpm build` (`wrangler deploy --dry-run` and the Expo export)                                                                                  | pass                                                                                                                                                                                                                                                                                                    |
| Public repository terms                                                             | `pnpm check:private --range origin/main..HEAD`                                                                                                  | pass                                                                                                                                                                                                                                                                                                    |
| New tests red at base (Phase 4.5)                                                   | scratch worktree at `fc159ba`, the branch's new and modified test files and their support modules copied in, each file run on its own           | every new case red at base except 3, each justified (see Test quality)                                                                                                                                                                                                                                  |
| Registry test strength                                                              | scratch worktree at HEAD: the overlay test with an added value-identity check, then a mutant pill that re-registers a fresh ref on every render | identity check passes on HEAD; both versions stay green under the mutant, because lifting the bubble does not re-render the list's pills (see Test quality)                                                                                                                                             |
| Pressed and unchosen pill colours                                                   | `resolveTheme` over every base and mode (command in finding 1)                                                                                  | `muted === accent` on all 14                                                                                                                                                                                                                                                                            |
| Server change safety                                                                | read `apps/server/src/worker.ts` history route, `ChurchDirectory.authorNames`, the react gate in `apps/server/src/channel.ts`                   | no new disclosure: a reactor could open the channel, `authorNames` drops duplicates and people who left                                                                                                                                                                                                 |
| VoiceOver and TalkBack, gesture timing, the flight, layout at the largest text size | not run                                                                                                                                         | needs a device; the Simulator walk Nick runs before the PR                                                                                                                                                                                                                                              |

**Overall:** The epic's behaviour is in place and every check is green. The pills, the double tap, the who-reacted sheet, the flight registry and the React action each meet their sub-issue's acceptance criteria, and the oversight gate covers every new path. No finding is above LOW. The one open risk worth a look before the PR is whether grouping each message into one screen-reader element hides its links from VoiceOver (Needs Further Investigation A), which the planned Simulator walk settles.

## Approach decisions

- The double tap, the in-bubble tap wait and the React action are all on exactly where the library's `reactions.isEnabled` is true, which the channel screen sets to `!overseeing`. One flag gates all three (patch, `lib/Bubble/index.js` `const onDoubleTap = reactions?.isEnabled ? menu.open : undefined`).
- The library change is one pnpm patch of the compiled `lib/` output, regenerated with `pnpm patch` / `pnpm patch-commit`, never by hand-editing the `.patch` file.
- A reactor is named by the authors' rule, `authorName` in `apps/app/src/channel-messages.ts`: `/me` for the member, the channel names, then "Former member". Names reach the app from the people list and from the history's `authors`, which since phon#16 names reactors as well as authors.
- The who-reacted sheet is a transparent React Native `Modal` with a backdrop "Close" button behind a `popover` card. It follows the live message by ID and closes for good when the message goes or has no reactions left.
- A pill's colours are token names in `REACTION_PILL_COLOURS`, so the node theme tests can check each pair.

## Confirmed Issues

### 1. Pressing another person's pill shows no pressed colour, on every base and in both modes — LOW

- **Location:** `apps/app/src/ui/reaction-pill-colours.ts:15,17`, drawn at `apps/app/src/chat-reactions.tsx:49-53,117-121`
- **Attribution:** introduced, `f62e5c7` (phon#14 Reaction pills under the bubble, with emoji and count). The file is new.
- **Real-world trigger:** every tap on a pill the member is not in. The shadcn bases give `muted` and `accent` the same value in all 7 bases and both modes, and `accentForeground` is within a shade of `foreground` (light neutral: `#171717` against `#0a0a0a`).

**Evidence**

```ts
unchosen: { surface: 'muted', count: 'foreground' },
pressed: { surface: 'accent', count: 'accentForeground' },
```
The pill's border takes its surface colour in both states (`borderColor: tokens[unchosen.surface]`, `borderColor: tokens[pressed.surface]`), so the edge does not change either.
**Failure mode** — `cd apps/app && node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module -e "import { resolveTheme, DEFAULT_THEME } from './src/theme/theme.ts'; import { BASES } from './src/theme/bases.ts'; for (const base of Object.keys(BASES)) for (const choice of ['light','dark']) { const t = resolveTheme({ church: { ...DEFAULT_THEME, base }, choice, scheme: null }); console.log(base, choice, t.tokens.muted === t.tokens.accent) }"` prints `true` 14 times. A member pressing another person's pill sees nothing change until the server's `reactions` frame turns it into their own pill. The doc comment's "as a list row does" does not hold: a list row goes from `card` to `accent`, which differ.
**Recommended fix**

```diff
-  pressed: { surface: 'accent', count: 'accentForeground' },
+  pressed: { surface: 'primarySoft', count: 'foreground' },
```
**Remediation brief**

- **Design intent:** each pill state (unchosen, chosen, pressed) takes its colours from theme tokens named in `REACTION_PILL_COLOURS`, and every count-on-surface pair is in the theme's `PAIRS` contrast report at AA. Pressed is feedback for as long as the finger is down, so its surface must differ visibly from the state it was pressed from. `primarySoft` is the light accent fill, already paired with `foreground` in `PAIRS` (`apps/app/src/theme/theme.ts`). Pressing the member's own pill then drops its `primaryText` outline while the finger is down, which is visible too.
- **Full surface:** `apps/app/src/ui/reaction-pill-colours.ts:11-12` (the doc comment's last sentence must say what pressed now does), `:17`; `apps/app/test/reaction-pill-colours.test.ts:43-51` (the `deepEqual` pin restates the constant: delete it, per Test quality); a new rule test in `apps/app/test/reaction-pill-colours.test.ts`.
- **Must preserve:** every case in `apps/app/test/reaction-pill-colours.test.ts` "the reaction pills in light/dark mode" (count at AA on each state's surface, the outline at 3:1); `apps/app/test/theme.test.ts` "reports every pair the module defines"; oversight pills stay disabled and are never pressed.
- **Do not touch:** the chosen pill's `primarySoft` fill and `primaryText` outline (recorded decisions); `EDGE` and the border taking the surface colour, which keeps the outline from moving the layout.
- **Proof:** add a node test named for the rule, for example "a pressed pill's surface differs from the surface it was pressed from, on every base in both modes", that loops `Object.keys(BASES)` × `['light','dark']` with `resolveTheme` and asserts `tokens[pressed.surface] !== tokens[unchosen.surface]` and `!== tokens[chosen.surface]`. It is red now (`muted === accent`) and green after. Run `pnpm --filter @phon/app test`.

### 2. A reactor who joined after the people list loaded reads "Former member" in the who-reacted sheet — LOW

- **Location:** `apps/app/src/channel-messages.ts:473-486` (`unnamedAuthors`), called at `apps/app/app/channels/[channelId].tsx:438-446`
- **Attribution:** introduced. Naming reactors is new in `02170eb` (phon#16 A long press on a reaction pill lists who reacted). `f6d1aa9` (phon#16 review pass 1 finding 1) fixed the history half by naming reactors in the history's `authors`, but the live half, which reads the people list again for an unnamed author, still reads only `authorId`. The phon#16 lane left a proposal for it ("A reactor the people list does not name has the list read again").
- **Real-world trigger:** the roster sync adds someone to a team while another member has the channel open. The new person reacts to a message before they post anything. The member long-presses the pill and the sheet lists the new person as "Former member" until the channel is opened again. Capped at LOW: it needs the sync to land mid-session and the new person to react before posting.

**Evidence**

```ts
for (const { authorId } of messages) {
  if (authorId === me.personId || names.has(authorId) || asked.has(authorId)) continue
  unnamed.add(authorId)
}
```
**Failure mode** — a live `reactions` frame carrying a person ID that neither the people list nor the history's `authors` holds: `reactorNames` names them through `authorName`, which answers "Former member", and no re-read is asked for, because `unnamedAuthors` never looks at reactions. The same person posting would be named after one re-read.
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

- **Design intent:** the channel screen names people from the people list merged with the history's `authors` (`channelNames`). A person neither names gets the people list read again, once per person per opening (`askedAuthors`), and nobody is asked for before the first list loads. After that, "Former member" means the person left the church. Reactors are named by the same rule as authors (`authorName`), so they need the same re-read.
- **Full surface:** `apps/app/src/channel-messages.ts:467-486` (the function and its doc comment, which must say reactors too); `apps/app/app/channels/[channelId].tsx:438-439` (the comment above the effect says "A message from an author"); `apps/app/test/channel-messages.test.ts:359-373` (the `unnamedAuthors` cases).
- **Must preserve:** the existing `unnamedAuthors` cases in `apps/app/test/channel-messages.test.ts` (an unnamed author once, nothing when all are named, an asked author not asked again, nothing before the list loads); the member is never asked for; a person who left the church triggers at most one re-read per opening, as a departed author does today.
- **Do not touch:** `authorName` and `reactorNames`, which are right; the server's history route (already names reactors).
- **Proof:** add a case to `apps/app/test/channel-messages.test.ts`, "asks for a reactor the people list does not name, once", with a message by a named author carrying a reaction from an unnamed person, asserting `unnamedAuthors` returns that person. Red now, green after. Run `pnpm --filter @phon/app test`.

### 3. An admin sees reactions on a deleted message, can tap them, and an open sheet stays open when the message is deleted — LOW

- **Location:** `apps/app/src/channel-messages.ts:453-456` (`toChatMessages` maps reactions whatever `deleted` says); `apps/app/app/channels/[channelId].tsx:645-651` (the `reactors` memo)
- **Attribution:** pre-existing, untouched for the pills: `git show fc159ba:apps/app/src/channel-messages.ts` maps `reactions` at lines 451-454 exactly as now, and the library's built-in pills drew them. The sheet staying open is introduced by `02170eb`, but it is the same rule.
- **Real-world trigger:** an admin, who keeps deleted messages in history marked "Deleted", opens a channel where a message with reactions was deleted. Its pills show and are tappable; a tap sends `react`, which the server refuses ("That message is not in this channel."). Members never see a deleted message. Story 25 asks that a deleted message show no reactions "as now", and for admins "now" already shows them, so this is follow-up material, not a gate.

**Evidence**

```ts
deleted: message.deleted !== undefined,
...
reactions: message.reactions.map(({ emoji, personIds }) => ({
```
**Failure mode** — admin view of a deleted message with reactions: pills drawn and enabled; an open who-reacted sheet for that message stays open after an `updated` frame marks it deleted.
**Recommended fix** — in `toChatMessages`, `reactions: message.deleted !== undefined ? [] : message.reactions.map(...)`, and in the `reactors` memo return null when `shown.deleted !== undefined`. File as a follow-up ticket.
**Remediation brief**

- **Design intent:** the app shows what the server sends and holds no rules, but a deleted message is read only for everyone, and the server refuses a reaction to it.
- **Full surface:** `apps/app/src/channel-messages.ts:453`; `apps/app/app/channels/[channelId].tsx:648`; tests in `apps/app/test/channel-messages.test.ts` (toChatMessages) and a router case in `apps/app/test/router/reactors-sheet.test.tsx`.
- **Must preserve:** reactions on every message that is not deleted; the sheet's close-for-good rule.
- **Do not touch:** the server's soft delete keeping reaction rows (an admin's history needs them).
- **Proof:** a `toChatMessages` node case, "draws no reactions on a deleted message", red now.

### 4. The patch's double tap ignores the library's per-message gesture switch, and waits only for some in-bubble presses — LOW

- **Location:** `patches/@kesha-antonov__react-native-chat@7.2.0.patch:250` (`lib/Bubble/index.js`), `:168-178` and `:196-216` (`lib/Bubble/PressableBubbleRow.js`)
- **Attribution:** introduced, `6e9c0c9` (phon#15 A double tap on a bubble opens the reaction bar) and `7c2182a` (phon#18). Raised in the phon#15 lane review (F3.9, F3.11) and left open.
- **Real-world trigger:** none in Phon today: Phon never sets `isMessageGestureEnabled`, and passes no `fetchLinkPreview`, no reply (`reply={{ isEnabled: false }}`), no audio, file, location or video. It matters when the patch is offered upstream, which is Nick's call after the pilot. Capped at LOW.

**Evidence**

```text
const onDoubleTap = reactions?.isEnabled ? menu.open : undefined;
```
With gestures off for a message, `deferPress` and the React action still run, so a screen reader can open the overlay on a message the app made non-interactive. Only `components/TouchableOpacity.js` and the built-in links in `linkParser.js` read `DoubleTapWindowContext`; `MessageAudio.js`, `MessageFile.js`, `MessageLocation.js`, `components/MediaCard.js`, `components/MessageReply.js`, `components/LinkPreviewCard.js`, `MessageVideo/VideoTransferOverlay.js` and `matcher.renderLink` links act at once.
**Failure mode** — a library user with `isMessageGestureEnabled` returning false gets a React action and a deferred photo tap on that message; a double tap on a voice note plays and pauses it, then opens the overlay.
**Recommended fix** — in the patch's `lib/Bubble/index.js` hunk, `const onDoubleTap = reactions?.isEnabled && isGestureEnabled ? menu.open : undefined;` (`isGestureEnabled` is in scope from line 87 of the patched file). For the remaining presses, either route them through the same context or state the scope in the patch's comment and in `pnpm-workspace.yaml`. Follow-up ticket before the upstream offer, not a PR gate.
**Remediation brief**

- **Design intent:** one flag (`onDoubleTap`, defined only where reactions are on) gates the double tap, the in-bubble wait and the React action together. Adding `isGestureEnabled` to that one flag keeps the single gate.
- **Full surface:** the patch hunk for `lib/Bubble/index.js` (patch line 250); regenerate the patch with `pnpm patch @kesha-antonov/react-native-chat@7.2.0` and `pnpm patch-commit`, which also updates the `patch_hash` in `pnpm-lock.yaml`.
- **Must preserve:** `apps/app/test/router/double-tap.test.tsx`, `double-tap-oversight.test.tsx`, `react-action.test.tsx`, `react-action-oversight.test.tsx`, all green.
- **Do not touch:** the deferral of every `TouchableOpacity` in a bubble (a recorded decision).
- **Proof:** `pnpm --filter @phon/app test` stays green; a router case for a gesture-disabled message needs a test-only `isMessageGestureEnabled`, so record it as not testable through Phon's screen if not added.

### 5. The double-tap test helper carries its own copy of the shared socket fake and layout shims, and its comments say Jest never lays the list out — LOW

- **Location:** `apps/app/test/router/bubble-gestures.ts:28-43` (the `useSharedValue().modify` proxy), `:101-120` (`SocketThatOpens`), `:173-188` (`layOutTheMessageList`), `:250-266` (`tapTheLink`), `:315-328` (`performTheAction`)
- **Attribution:** introduced. The phon#15 lane wrote `bubble-gestures.ts` in parallel with phon#14's `channel-socket.ts` and `chat-layout.ts`, and the merge (`c51b8b4`) kept both.
- **Real-world trigger:** no user path; a test-maintenance defect. The repo now holds two channel socket fakes and two layout shims, against the epic's "the channel socket fake goes in the shared router fakes" and the rule `nearest-in-repo-precedent`. The comments on `tapTheLink` and `performTheAction` ("The message list takes touches only once it has measured ... which Jest never does") are false on this branch, since `layOutChat` in `chat-layout.ts` makes the list measure, so the two helpers call handlers directly for a reason that no longer holds.

**Evidence**

```ts
// The message list takes touches only once it has measured the rows it drew, a layout pass Jest
// never runs, so a test's press would stop at the list.
export async function tapTheLink(text: RegExp): Promise<void> {
  const link = await screen.findByText(text)
  await act(async () => {
    link.props.onPress()
```
**Failure mode** — two fakes drift apart (the socket here opens through `setTimeout(0)`, which `channel-socket.ts` says is wrong under the router's fake timers); a link press that the real list would swallow still "opens" in the test.
**Recommended fix** — `openChannelShowing` calls `installChannelSocket()` (`channel-socket.ts:33`) and `layOutChat()` (`chat-layout.ts:61`); delete `SocketThatOpens`, the `useSharedValue` proxy and `layOutTheMessageList`; `tapTheLink` uses `fireEvent.press(link)` and `performTheAction` uses `fireEvent(element, 'accessibilityAction', { nativeEvent: { actionName } })`. If a press still stops at the list after `layOutChat`, keep the direct call and correct the comment to name the real reason.
**Remediation brief**

- **Design intent:** router tests drive the app through shared fakes for each boundary; one fake per boundary, imported by every test that needs it.
- **Full surface:** `apps/app/test/router/bubble-gestures.ts` (the five sites above); every importer: `double-tap.test.tsx`, `double-tap-oversight.test.tsx`, `react-action.test.tsx`, `react-action-oversight.test.tsx`, `reaction-pill-registry.test.tsx`.
- **Must preserve:** every case in those five files green on HEAD, and red at base as the Test quality section records (a test helper change must not turn a red-at-base case green at base).
- **Do not touch:** the Gesture Handler `isTestEnv` mocks and `fireGestureHandler` use, which the double-tap cases need.
- **Proof:** `pnpm --filter @phon/app exec jest test/router` green; `grep -n "class SocketThatOpens\|layOutTheMessageList" apps/app/test/router/bubble-gestures.ts` prints nothing.

### 6. The photo and link tests do not pin the 0.3 second window — LOW

- **Location:** `apps/app/test/router/double-tap.test.tsx:66-74`, `:172-180`
- **Attribution:** introduced, `6e9c0c9`.
- **Real-world trigger:** none directly; a regression to a long wait (for example the window raised to 900 ms) would pass both tests, while the epic accepts "a short wait of about 0.3 seconds".

**Evidence**

```ts
await tapThePhoto()
expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
expect(await screen.findByTestId('media-viewer-pager')).toBeOnTheScreen()
```
**Failure mode** — `act` does not advance the fake timers, so the first check proves only that the open is not synchronous; `findByTestId` then advances up to its 1 s timeout.
**Recommended fix** — after the tap, `act(() => jest.advanceTimersByTime(DOUBLE_TAP_MS - 1))` and assert nothing opened, then advance 2 ms more and assert it opened, with `DOUBLE_TAP_MS` imported from `@kesha-antonov/react-native-chat/lib/components/messagePress` or written as `300` with the spec as its source. Same for the link test with `openURL`.
**Remediation brief**

- **Design intent:** a single in-bubble tap acts once the double-tap window (`DOUBLE_TAP_MS`, 300 ms, patch `lib/components/messagePress.js`) has passed, never sooner and not much later.
- **Full surface:** the two tests above.
- **Must preserve:** both red at base (the base opens at once, so the "nothing yet" assertion fails there).
- **Do not touch:** the window constant itself.
- **Proof:** the strengthened tests pass on HEAD and fail with `DOUBLE_TAP_MS` set to 900 in a scratch worktree's patched `node_modules`.

### 7. Under oversight, nothing tests that a pill's long press or its screen-reader action opens no sheet, and the screen's own guard cannot go red — LOW

- **Location:** `apps/app/test/router/reaction-pills-oversight.test.tsx:54-78`; the guard at `apps/app/app/channels/[channelId].tsx:564` (`if (me === null || overseeing) return`)
- **Attribution:** introduced, `f62e5c7` and `02170eb`. The phon#14 lane review raised the guard (F1.1).
- **Real-world trigger:** none today; a later change that gives the disabled pill an `onLongPress` would ship the sheet to oversight unnoticed, which reverses a recorded decision (the sheet is not offered under oversight, pending Nick's call).

**Evidence**

```ts
for (const pill of [thumbs, pray]) {
  expect(pill).toBeDisabled()
  await fireEvent.press(pill)
}
expect(socket.sent).toEqual([])
```
Testing Library does not fire `press` on a disabled Pressable, so `socket.sent` is empty because of `toBeDisabled`, never because of the screen's guard.
**Recommended fix** — in the oversight test, also `fireEvent(pill, 'longPress')` and assert no "Who reacted" header appears, and assert the pill offers no `showReactors` action. Add a line to the file's limits comment that the screen's own guard in `onReactionPress` is not reachable through the UI under oversight (the pills are disabled and the reaction bar never opens), and that the server's refusal backs it.
**Remediation brief**

- **Design intent:** oversight is read only: pills show as disabled buttons, no long press, no actions, no reaction bar. Two guards (the pill and the screen) were chosen on purpose.
- **Full surface:** `apps/app/test/router/reaction-pills-oversight.test.tsx`.
- **Must preserve:** the existing assertions; one launch per file (the `fakes.ts` rule).
- **Do not touch:** the screen's `|| overseeing` guard (a recorded decision).
- **Proof:** the new assertions go red if `onLongPress={readOnly ? undefined : ...}` in `apps/app/src/chat-reactions.tsx:107` is changed to always pass the handler.

### 8. Comment hygiene — LOW (aggregated)

- `packages/api-types/src/index.ts:100-102` — "the authors in the order each first posted, then each reactor who never posted" → "in the order each first appears in the history, as an author or a reactor" (the worker interleaves per message: `flatMap([authorId, ...reactors])`).
- `apps/app/src/channel-messages.ts:382-384` — "now. The" breaks mid-sentence onto its own line → rewrap the paragraph.
- `apps/app/src/chat-reactions.tsx:17` — a 153-column comment line in a 100-column file → rewrap.
- `apps/app/src/chat-reactions.tsx:66-68` — "There is no registry outside the bubble in the list, so the lifted copy in the overlay never takes its place." → "The overlay's lifted copy draws no custom reactions display, so it never takes the pills' places." (`BubbleMenu` draws `BubbleBody` only.)
- `patches/@kesha-antonov__react-native-chat@7.2.0.patch:103-104` (`lib/Bubble/PressableBubbleRow.js`) — "holds the waiting tap until it lifts" → "holds the waiting tap for up to `TAP_HOLD_MS` from each touch-down" (`holdPendingPress` re-arms a fixed timer; phon#15 lane F3.8, still open).

## Needs Further Investigation

### A. Grouping each message into one screen-reader element may hide its links, and any control off its centre, from VoiceOver — confirm in the Simulator walk

The patch sets `accessible: true` on the bubble's wrapper wherever the React action is offered (patch `:204-206`). React Native documents `accessible` as making the view one accessibility element (`node_modules/react-native/Libraries/Components/View/ViewAccessibility.js:353-359`, reactnative.dev/docs/view#accessible), and on iOS the subviews of an accessibility element are not elements of their own. A link in a message's text would then leave the VoiceOver Links rotor, and VoiceOver's double tap on the message taps its centre. The phon#18 lane recorded the grouping as a decision and left a proposal for links. **Confirm:** with VoiceOver on, open a message whose link is not at its centre and a photo with a caption; try to open each. **If confirmed:** MEDIUM (a screen-reader user loses access to links in every channel where reactions are on). Fix by adding one accessibility action per link on the grouped element, or by grouping without hiding the text's links. TalkBack usually keeps clickable children focusable; check it too.

### B. Double-tap ordering on a device — confirm in the Simulator walk

Whether the photo button cancels the bubble's double-tap gesture, so a double tap whose first tap lands on text and second on the photo opens the viewer, and whether both the gesture and the photo's second press open the overlay (the open haptic twice). Jest cannot order native gestures. A lane proposal covers the second case.

### C. The who-reacted sheet's card has no visible edge in light mode — confirm by eye in the walk

`popover` equals `background` in light mode on every base (the token check in finding 1's command, extended), and the sheet draws no scrim and no border (`apps/app/src/reactors-sheet.tsx:17-30`). The card may read as a blank patch over the chat. Fix if it does: `borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.border`, as the composer does (`apps/app/src/chat-composer.tsx:133`).

## Reviewed and Dismissed

- The server change, against the epic's "Any server change" out-of-scope line — the line's own gloss is that the react, unreact and reactions frames stay as they are, and they do. The history read now names reactors in `authors` (`f6d1aa9`), additive, with no new disclosure: a reactor had to be able to open the channel, `authorNames` drops duplicates and people who left, and every reader already sees their person ID. The PR body should name it.
- The who-reacted sheet is not offered under oversight — a recorded decision with a proposal for Nick.
- A second tap on a photo opens the overlay without the finger's point — recorded decision (phon#15 pass 2, F2.1).
- Phon imports the pill registry by the library's file path — the ticket names it; the package has no exports map.
- The three router files say "see `startApp`" for the Simulator walk — each also lists what Jest cannot see in its own file and says the walk covers it, which is what phon#14's criterion asks.
- The registry test mocks the library's `pillRegistry` module — the mock only wraps `Provider` to record the real `Map`, so the test observes real registration.
- The React compiler cache slots in the patch (`$[118]` and others) — each patched component's `_c(n)` was raised to cover its new slots (`_c(35)`, `_c(122)`, `_c(34)`, `_c(44)`).
- React keys by emoji in the pill row — the server groups reactions by emoji, so a key cannot repeat.
- Pill contrast for church accents other than the default — only `DEFAULT_THEME` exists, and `foreground` on `primarySoft` passes AA on all 7 bases in both modes (lowest 12.34:1).

## Minor / nits

- A pill is 28 points tall with `hitSlop` equal to the gap between pills, so neighbouring touch areas overlap, and it is below the repo's `minTapTarget` of 44 (it passes WCAG 2.5.8's 24). phon#14 lane F1.13.
- `REACTION_PILL_COLOURS` is nested, where the repo's other colour maps are flat `Record<string, keyof ColourTokens>`.
- The sheet's heading reads "👍, 3 people" while only the member is listed, in the short window before the people list loads (recorded decision).
- The patch's `reactAction` label is English only in the library's locales, and is a required key on the public `ChatLabels` type; its `.js.map` files are not patched. Upstream concerns.
- The React action does not check `justOpened`, so a repeated action re-opens the overlay.
- `measureBubble(onMeasured)` calls back even when nothing was measured.
- `channel-socket.ts` records a `send` in any `readyState`; a real socket throws while connecting.
- `bubble-gestures.ts:298-317` `holdTheUiThread` leaves `runOnUI` patched if a test fails before `release`.
- `react-action-oversight.test.tsx:22` checks that no 👍 shows without doing anything first.
- `react-action.test.tsx:63-71` repeats `double-tap.test.tsx:47-55` (the long press still opens bar and menu).

## Test quality

Tests added: 20 router cases in 8 files, 19 node cases in 2 new files plus new and changed cases in `apps/app/test/theme.test.ts`, 1 server case. Green against `fc159ba`: 3, each a guard of unchanged or wanted-at-base behaviour, none a finding's proof: "a long press on a text bubble opens the reaction bar and the message menu" (long press behaves as before), "under oversight a tap on a photo opens the viewer at once, and a second opens no reaction bar" and "under oversight no message offers a screen reader a React action" (oversight, where the old behaviour is the wanted one; each has a partner that is red at base). Seven cases are red at base only because a helper throws (the double-tap gesture's handler does not exist yet), which is a fair red.

Tautology shapes found: 1. `apps/app/test/reaction-pill-colours.test.ts:43-51` pins `REACTION_PILL_COLOURS` with a `deepEqual` of the constant, which restates the source; delete it when finding 1's cross-base rule test lands (phon#14 lane F1.3).

To strengthen:

- `apps/app/test/router/reaction-pill-registry.test.tsx:74-84` compares only the registry's keys, so it would not see a lifted copy overwriting a pill's ref under the same emoji (phon#17 lane F1.1). Today the overlay draws no custom pills, so no current path overwrites. A snapshot of the values before the long press, compared by identity after (`for (const [emoji, ref] of before) expect(registry?.get(emoji)).toBe(ref)`), passes on HEAD (run in this review).
- `apps/app/test/router/reaction-pills.test.tsx:71` and `apps/app/test/router/reactors-sheet.test.tsx:90` each assert several rules under one name (the not-connected tap; the three ways the sheet closes; closing for good). Module state carries within a file, so they can split into sequential `test` blocks on the same launch, each named for its rule.
- Findings 6 and 7 above.

## Before opening the PR

- **CI readiness:** lint, typecheck, test and build all green at `836ff86` once `pnpm install --frozen-lockfile` put the patched library in place. `pnpm check:private --range origin/main..HEAD` passes.
- **Commit hygiene:** nothing uncommitted. `apps/app/dist` from the build is ignored.
- **Likely reviewer asks:** why the server changed in an epic that put server changes out of scope (say it in the PR body); the Simulator walk results, including A, B and C above; whether the patch is ready to offer upstream (finding 4).

## Verdict

Ready to open the PR with follow-ups: no confirmed finding is above LOW, so none gates it; findings 3 and 4 are follow-up tickets, and 1, 2 and 5 to 8 can be fixed in this branch or ticketed. The gate before the PR opens is the Simulator walk already planned, which must settle Needs Further Investigation A (VoiceOver and links), B and C.
