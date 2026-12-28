# Pre-PR review: phon#159 speak status lines (adversarial)

**Branch:** `phon-159-speak-status-lines` vs `origin/main` (merge-base `a0aee0cad03555fef3f964ccc19e57ce83c3878e`, `Merge pull request #165 from nick-vogel/phon-158-keep-unsent-message`)
**Reviewed at:** HEAD `fe6c37f1aad3aede661682552a05f72cf1de975f` (`Merge remote-tracking branch 'origin/main' into phon-159-speak-status-lines`), clean working tree, 6 files total (+278 / -23; code and test surface excluding prior review doc: 5 files, +154 / -23: `apps/app/app/index.tsx`, `apps/app/app/oversight-notice.tsx`, `apps/app/src/ui/section-header.tsx`, `apps/app/src/use-announced.ts`, `apps/app/test/router/slow-network.test.tsx`)
**Reviewed against:** GitHub issue `nick-vogel/phon#159` ("Make VoiceOver speak the status lines it skips"), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`
**Date:** 2026-12-27
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                         | Method                                                                                                                                                                                                                                                                                                                             | Result                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App typecheck, lint, private terms, and existing suites on HEAD                               | `pnpm --filter @phon/app typecheck`, `pnpm lint`, `pnpm check:private --range a0aee0c..HEAD`, `pnpm --filter @phon/app exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=2 'test/*.test.ts'`, and Jest on `slow-network`, `birthdate-conflict`, `new-channel`, `sign-in-flows`, `channel-notices` | Passed: typecheck clean; Biome 0 errors; 0 private-term hits; 360/360 Node unit tests pass; 51/51 Jest router tests pass across all 5 suites                                            |
| Attack 1: `useAnnounced` concurrent cleanups in one commit                                    | Jest probe (`docs/reviews/phon-159/repro/use-announced-leaving.test.tsx`) rendering `"First"` and `"Second"`, then moving `"First"` to a new element while unmounting `"Second"` in the same commit                                                                                                                                | **Broke**: `"First"` announced twice (`[['First'], ['Second'], ['First']]`) because the second cleanup overwrote single-slot `leaving`                                                  |
| Attack 2: `useAnnounced` synchronous follow-up commit before microtask drains                 | Jest probe (`docs/reviews/phon-159/repro/use-announced-leaving.test.tsx`) transitioning `'Failed' -> null` in commit 1 and synchronously back to `'Failed'` via a `useEffect` in commit 2                                                                                                                                          | **Broke**: second appearance silently dropped (`[['Failed']]`) because `leaving` remained `'Failed'` until the microtask ran                                                            |
| Attack 3: `SectionFooter` / `useAnnounced` empty string edge input                            | Jest probe (`docs/reviews/phon-159/repro/use-announced-leaving.test.tsx`) rendering `<SectionFooter live text="" />`                                                                                                                                                                                                               | **Broke**: called `AccessibilityInfo.announceForAccessibility("")`                                                                                                                      |
| Attack 4: `SectionFooter` non-live silence and live `accessibilityLiveRegion` omission        | Jest probe rendering `<SectionFooter text="Static note" />`, updating text and tone, toggling `live`, and unmounting                                                                                                                                                                                                               | **Held**: non-live never called `announceForAccessibility`; both non-live and live rendered `accessibilityLiveRegion === undefined`                                                     |
| Attack 5a: `OversightNotice` fast HTTP 500 retry without holding the server                   | Router Jest probe pressing "I understand" twice against `answerServer('PUT', '/me/oversight-notice', failure)`                                                                                                                                                                                                                     | **Held**: announced `FAILED_TEXT` twice (`[[failed], [failed]]`)                                                                                                                        |
| Attack 5b: `OversightNotice` immediate offline network-error retry                            | Router Jest probe pressing "I understand" twice with no `PUT /me/oversight-notice` route so `fetch` rejects immediately with `TypeError`                                                                                                                                                                                           | **Held**: announced `FAILED_TEXT` twice (`[[failed], [failed]]`)                                                                                                                        |
| Attack 6 & 11: `ChannelList` in-flight pull failing after navigating to a channel or Settings | Router Jest repro (`docs/reviews/phon-159/repro/channel-list-obscured-pull.test.tsx`) starting `onRefresh`, pushing `# Welcome` or `/settings`, then answering `GET /channels` with 500                                                                                                                                            | **Broke**: obscured `ChannelList` called `AccessibilityInfo.announceForAccessibility('Channels could not be loaded. Pull down to try again.')` over both `# Welcome` and `Settings`     |
| Attack 7: `ChannelList` initial load failure followed by failed pull                          | Router Jest probe failing initial `GET /channels`, then triggering `onRefresh` with 500                                                                                                                                                                                                                                            | **Held**: single failure line rendered, `pullLine` stayed `null`, 0 announcements                                                                                                       |
| Attack 8: `BirthdateScreen` 409 conflict moving footer to `under-13` branch                   | Router Jest probe returning 409 on `PUT /me/birthdate` and held 404 on `GET /me/birthdate`                                                                                                                                                                                                                                         | **Held**: conflict notice announced once (`[[conflict]]`) across the branch transition                                                                                                  |
| Attack 9: `Reports` close retry on immediate offline network error                            | Router Jest probe pressing Close twice with no `POST /reports/1/close` route (`TypeError` rejection)                                                                                                                                                                                                                               | **Held**: announced failure twice (`[[failed], [failed]]`)                                                                                                                              |
| Attack 12: `ChannelList` pull failing during initial loading                                  | Router Jest probe holding initial `GET /channels`, pulling during loading, and failing both requests                                                                                                                                                                                                                               | **Held**: single failure line rendered, `pullLine` stayed `null`, 0 announcements                                                                                                       |
| Static caller, failure-path, and repo-rules checks                                            | `git grep` for `accessibilityLiveRegion`, `aria-live`, `SectionFooter`, `useAnnounced`; full read of all 13 `SectionFooter` and 8 `useAnnounced` call sites; commit metadata and em-dash audit                                                                                                                                     | **Cleared**: zero `accessibilityLiveRegion` or `aria-live` props remain in `apps/`; `Button` disables during `busy`; all callers pass non-empty strings; noreply emails and 0 em-dashes |

**Overall:** One MEDIUM break and three LOW breaks were proved by execution. Because `ChannelList` stays mounted at the root of the navigation stack and `useAnnounced` calls global `AccessibilityInfo.announceForAccessibility`, a pull-to-refresh that fails after the member taps into a channel or Settings now interrupts VoiceOver and TalkBack with the channel-list error over the active screen. Three edge-case breaks also proved out in `apps/app/src/use-announced.ts` (single-slot `leaving` overwrite, stale `leaving` across synchronous commits before microtasks drain, and announcing `""`), all capped at LOW because no current screen triggers them. Fix finding 1 before merging; findings 2 through 4 can land alongside it or as follow-ups.

## Confirmed Issues

### 1. Obscured `ChannelList` announces a failed pull-to-refresh over an active channel or Settings screen — MEDIUM

- **Location:** `apps/app/app/index.tsx:167`, `apps/app/app/index.tsx:183-190`, `apps/app/app/index.tsx:227-228`
- **Attribution:** introduced — `git show a0aee0c:apps/app/app/index.tsx | grep -n -C 3 pullFailure` shows `$BASE` used `<Text accessibilityLiveRegion="polite">` (inert on iOS, and view-bound on Android so obscured stack screens do not speak), and `git log --oneline --reverse -S"pullLine" a0aee0c..HEAD` traces the unconditional `useAnnounced(pullLine)` call to `424be46` (`phon#159 Hand the status lines to VoiceOver as well as TalkBack`).
- **Real-world trigger:** A member on the channel list pulls down to refresh on slow or flaky church Wi-Fi, then taps a channel (such as `# Welcome`) or Settings before the refresh finishes (rows and header buttons remain interactive while refreshing). Seconds later the in-flight `GET /channels` fails, and `ChannelList`, still mounted underneath the Expo Router `Stack`, calls `setPullFailure(message)` and announces `'Channels could not be loaded. Pull down to try again.'` right over the open channel or Settings screen.
  **Evidence** — `apps/app/app/index.tsx:161-190` and `227-228`:
```tsx
    } catch (error) {
      if (current !== loads.current) return
      const message = describe(error)
      setLoad((shown) => (shown.state === 'loaded' ? shown : { state: 'failed', message }))
      if (pullWaits.current) setPullFailure(message)
    }
```
```tsx
useFocusEffect(
  useCallback(() => {
    void refresh()
    return subscribePushReceived(() => void refresh())
  }, [refresh]),
)
```
```tsx
const pullLine = view.kind === 'failed' ? null : pullFailure
useAnnounced(pullLine)
```
**Failure mode** — Starting `onRefresh` on `ChannelList` (`pullWaits.current = true`), pushing `/channels/channel-1` or `/settings` before `GET /channels` settles, and answering `GET /channels` with HTTP 500 causes `ChannelList` to set `pullFailure` while hidden under the stack and call `AccessibilityInfo.announceForAccessibility('Channels could not be loaded. Pull down to try again.')` while the member is viewing another screen. Proved by `docs/reviews/phon-159/repro/channel-list-obscured-pull.test.tsx`, where both the channel and Settings cases failed with 1 unexpected announcement.
**Recommended fix** — Clear `pullWaits.current` in the `useFocusEffect` cleanup when `ChannelList` loses focus:

```diff
   useFocusEffect(
     useCallback(() => {
       void refresh()
-      return subscribePushReceived(() => void refresh())
+      const unsubscribe = subscribePushReceived(() => void refresh())
+      return () => {
+        pullWaits.current = false
+        unsubscribe()
+      }
     }, [refresh]),
   )
```
**Remediation brief**

- **Design intent:** `ChannelList` is the root screen of the signed-in `Stack` (`apps/app/app/_layout.tsx:125`) and stays mounted underneath pushed screens so background reloads (`AppState` `'active'`, `subscribeChannelsChanged`) keep the app badge and list current without showing a pull failure banner (`phon#100`). A pull-to-refresh is a foreground gesture on the channel list itself; once the member navigates away from the channel list, that pull is no longer waiting to report to them, and returning to the list starts a fresh `refresh()` in `useFocusEffect`.
- **Full surface:** `apps/app/app/index.tsx:183-190` (reset `pullWaits.current = false` on blur). All other screens using `useAnnounced` or `<SectionFooter live>` were checked: `SignIn` (`apps/app/app/sign-in.tsx:86-105`) disables navigation buttons while `busy`, and all other live-footer screens unmount on Back rather than staying beneath pushed screens.
- **Must preserve:**
  - `AppState` `'active'` overtaking an in-flight pull while the member stays on `ChannelList` still shows and announces the failure (`apps/app/test/router/slow-network.test.tsx`, `phon#100: a pull that another load overtook still says that the list could not be loaded`), because backgrounding the app does not blur the screen and does not run `useFocusEffect` cleanup.
  - A foreground reload failing under a channel still shows no `pullFailure` (`apps/app/test/router/slow-network.test.tsx`, `phon#100: a list that loaded stays through a reload that fails under a channel`).
  - Returning to `ChannelList` when an earlier `pullFailure` was already shown on screen must NOT re-announce the stale failure (which gating `useAnnounced` on `useIsFocused()` would accidentally cause by toggling `pullLine -> null -> pullLine`).
  - Push subscription cleanup (`unsubscribe()`) still runs on blur, and returning to `ChannelList` still triggers `void refresh()`, which supersedes any still-in-flight old pull via `loads.current += 1`.
  - If the member pulls, leaves, returns, and pulls again, `onRefresh` sets `pullWaits.current = true` again.
- **Do not touch:** Do not add `useIsFocused()` around `useAnnounced(pullLine)` (it causes stale re-announcements on return), and do not clear `pullFailure` unconditionally on blur if a failed pull already landed while the user was looking at the list. Do not change `apps/app/app/channels/[channelId].tsx` (out of scope for this branch).
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-159/repro/jest.config.cjs channel-list-obscured-pull.test.tsx` (currently fails 2/2; must pass 2/2 after the fix, alongside `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx`).

### 2. `useAnnounced` keeps a single `leaving` slot, so a concurrent cleanup in the same commit causes a moved line to announce twice — LOW

- **Location:** `apps/app/src/use-announced.ts:5`, `apps/app/src/use-announced.ts:19-26`
- **Attribution:** introduced — `git show a0aee0c:apps/app/src/use-announced.ts` had no `leaving` state; `git log --oneline --reverse -S"let leaving" a0aee0c..HEAD` traces it to `424be46` (`phon#159 Hand the status lines to VoiceOver as well as TalkBack`).
- **Real-world trigger:** LOW, capped: no current screen renders a moving `useAnnounced` / `<SectionFooter live>` before a second `useAnnounced` hook that cleans up in the same commit (`ChannelList` is earlier than `Birthdate` in the `Stack`, so `Birthdate`'s cleanup runs last and survives). Upgrade to MEDIUM if any screen renders a moving `useAnnounced` before a sibling `useAnnounced` that clears in the same commit, or if `<React.StrictMode>` is enabled on screens with two `useAnnounced` hooks (`email-sign-in.tsx`, `sign-in.tsx`, `new-channel.tsx` + `person-picker.tsx`, `channels/[channelId].tsx`); check via `git grep -n "useAnnounced\|live" apps/app/`.
  **Evidence** — `apps/app/src/use-announced.ts:4-27`:
```ts
let leaving: string | null = null

export function useAnnounced(text: string | null): void {
  useEffect(() => {
    if (text === null) return
    if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
    return () => {
      leaving = text
      void Promise.resolve().then(() => {
        leaving = null
      })
    }
  }, [text])
}
```
**Failure mode** — React runs all passive cleanups for a commit before any passive effects. When hook A (`"First"`) and hook B (`"Second"`) both clean up in one commit and `"First"` remounts in a new slot in that commit, cleanup B overwrites `leaving` with `"Second"`. Hook A's mount effect then evaluates `"First" !== "Second"` as `true` and announces `"First"` a second time. Proved by `docs/reviews/phon-159/repro/use-announced-leaving.test.tsx` (`[['First'], ['Second'], ['First']]`).
**Recommended fix** — Track leaving strings in a per-commit `Set<string>` rotated in `useLayoutEffect` (the same unified mechanism as findings 3 and 4):

```diff
-import { useEffect } from 'react'
+import { useEffect, useLayoutEffect } from 'react'
 import { AccessibilityInfo } from 'react-native'

-let leaving: string | null = null
+let leaving = new Set<string>()

 export function useAnnounced(text: string | null): void {
+  useLayoutEffect(() => {
+    leaving = new Set()
+    return () => {
+      leaving = new Set()
+    }
+  }, [text])
+
   useEffect(() => {
-    if (text === null) return
-    if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
+    if (text === null || text === '') return
+    if (!leaving.has(text)) AccessibilityInfo.announceForAccessibility(text)
     return () => {
-      leaving = text
+      const batch = leaving
+      batch.add(text)
       void Promise.resolve().then(() => {
-        leaving = null
+        batch.delete(text)
       })
     }
   }, [text])
 }
```
**Remediation brief**

- **Design intent:** `useAnnounced` is a shared hook whose deduplication exists so a single React commit that unmounts a status line in one JSX branch and mounts the same text in another (such as `apps/app/app/birthdate.tsx` moving a conflict notice from the form to the date-on-file or `under-13` view) speaks only once. Every cleanup in the current commit must be visible to every effect setup in that same commit without clobbering sibling cleanups, and no prior commit's cleanups may leak into a later commit.
- **Full surface:** `apps/app/src/use-announced.ts:1-28`. All 8 callers (`apps/app/app/connect.tsx`, `apps/app/app/email-sign-in.tsx`, `apps/app/app/index.tsx`, `apps/app/app/oversight-notice.tsx`, `apps/app/app/sign-in.tsx`, `apps/app/src/person-picker.tsx`, `apps/app/src/ui/banner.tsx`, `apps/app/src/ui/section-header.tsx`) consume `useAnnounced` without changes.
- **Must preserve:** Same-commit move suppression on `birthdate.tsx` (`apps/app/test/router/slow-network.test.tsx`, `the screen reader is handed a birthdate conflict once, though its line moves when a slow reload lands`), repeated announcements across distinct commits (`oversight-notice`, `reports`, `channel-notices`, `sign-in-flows`, `new-channel`), and releasing strings after unmount via the microtask `batch.delete(text)` so unmounted text is not retained in memory. Update the JSDoc comment on `leaving` to match the `Set` and commit-scoped lifetime.
- **Do not touch:** Do not move `useAnnounced` out of `SectionFooter` into individual screens; `SectionFooter` owns the `live` contract across all 8 screens that pass `live`.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-159/repro/jest.config.cjs use-announced-leaving.test.tsx -t "overwrite leaving"` (currently fails; must pass after the fix).

### 3. `useAnnounced` clears `leaving` in a microtask, so a synchronous follow-up commit silently drops a genuine re-announcement — LOW

- **Location:** `apps/app/src/use-announced.ts:21-26`
- **Attribution:** introduced — `git show a0aee0c:apps/app/src/use-announced.ts` had no `leaving` microtask; `git log --oneline --reverse -S"let leaving" a0aee0c..HEAD` traces it to `424be46` (`phon#159 Hand the status lines to VoiceOver as well as TalkBack`).
- **Real-world trigger:** LOW, capped: all current screens clear and re-set a notice across an `await` (network call) or a separate user press (`oversight-notice`, `reports`, `birthdate`, `quiet-hours`, `roles`, `group-sync`, `birthdate-requests`, `new-channel`), so no current screen triggers a synchronous `useEffect`-driven re-appearance of the same string in the same task. Upgrade to MEDIUM if a caller clears and re-sets a `useAnnounced` string synchronously via a `useEffect` or `flushSync`, or renders tests synchronously without awaiting a microtask after `cleanup()`; check via `git grep -n "useAnnounced\|live" apps/app/`.
  **Evidence** — `apps/app/src/use-announced.ts:18-27`:
```ts
useEffect(() => {
  if (text === null) return
  if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
  return () => {
    leaving = text
    void Promise.resolve().then(() => {
      leaving = null
    })
  }
}, [text])
```
**Failure mode** — Commit 1 transitions `text` from `'Failed'` to `null`, running the cleanup (`leaving = 'Failed'`) and queuing a microtask to clear `leaving`. Before that microtask runs, a `useEffect` in commit 1 synchronously schedules commit 2, which transitions `text` from `null` back to `'Failed'`. Commit 2's passive effect runs before the microtask drains, finds `text === leaving`, and silently drops `AccessibilityInfo.announceForAccessibility('Failed')`. Proved by `docs/reviews/phon-159/repro/use-announced-leaving.test.tsx` (`[['Failed']]` instead of `[['Failed'], ['Failed']]`).
**Recommended fix** — Apply the unified `useLayoutEffect` commit-scoped `Set<string>` fix in finding 2: React runs every commit's `useLayoutEffect` cleanups and setups strictly before that commit's passive `useEffect` phase, so rotating `leaving = new Set()` in `useLayoutEffect` ensures commit 2 starts with an empty `Set` even before commit 1's microtask drains, and commit 1's microtask only calls `batch.delete(text)` on the superseded `Set`.
**Remediation brief**

- **Design intent:** Same as finding 2: `leaving` must hold only the texts cleaned up during the single React commit currently flushing passive effects, never texts from a prior commit.
- **Full surface:** `apps/app/src/use-announced.ts:1-28` (same file and unified fix as finding 2).
- **Must preserve:** Same-commit move suppression (`birthdate.tsx` in `apps/app/test/router/slow-network.test.tsx`) because `useLayoutEffect` runs in the layout phase strictly before passive `useEffect` cleanups populate `leaving` for that commit; repeated announcements across async retries (`oversight-notice`, `reports`, `channel-notices`, `sign-in-flows`, `new-channel`). If a commit has both an unmount and a mount of `useAnnounced`, both run `leaving = new Set()` during layout before any passive cleanup adds to `leaving`, so the passive phase still shares one `Set`.
- **Do not touch:** Do not drop the microtask `batch.delete(text)` fallback, since it frees the reference when a component unmounts and no further `useAnnounced` commit occurs.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-159/repro/jest.config.cjs use-announced-leaving.test.tsx -t "swallows re-announcement"` (currently fails; must pass after the fix).

### 4. `SectionFooter` with `live` and `useAnnounced` hand an empty string `""` to `AccessibilityInfo.announceForAccessibility` — LOW

- **Location:** `apps/app/src/use-announced.ts:19` and `apps/app/src/ui/section-header.tsx:55`
- **Attribution:** pre-existing, exposed — `git show a0aee0c:apps/app/src/use-announced.ts` already checked only `text !== null` (while `apps/app/src/ui/banner.tsx:72` guarded `text !== ''` before calling it), and `424be46` (`phon#159 Hand the status lines to VoiceOver as well as TalkBack`) wired `SectionFooter` (`live ? text : null`) directly into `useAnnounced` without an empty-string guard.
- **Real-world trigger:** LOW (manufactured input — no current caller in `apps/app/` passes `""` to `<SectionFooter live text={...} />` or `useAnnounced(...)`; all 13 `SectionFooter` files and all 8 `useAnnounced` callers pass hardcoded non-empty strings or guard `text !== ''`).
  **Evidence** — `apps/app/src/ui/section-header.tsx:54-55` and `apps/app/src/use-announced.ts:18-20`:
```tsx
export function SectionFooter({ text, tone = 'note', live = false }: SectionFooterProps) {
  useAnnounced(live ? text : null)
```
```ts
  useEffect(() => {
    if (text === null) return
    if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
```
**Failure mode** — Rendering `<SectionFooter live text="" />` passes `""` to `useAnnounced("")`, which bypasses `text === null` and calls `AccessibilityInfo.announceForAccessibility("")`. Proved by `docs/reviews/phon-159/repro/use-announced-leaving.test.tsx` (1 call with `""`).
**Recommended fix** — Guard `text === ''` inside `useAnnounced` (`if (text === null || text === '') return`), as included in the unified diff in finding 2.
**Remediation brief**

- **Design intent:** `useAnnounced` should silently ignore both `null` and `""` so no caller (including `SectionFooter` and `Banner`) ever posts an empty announcement to VoiceOver or TalkBack.
- **Full surface:** `apps/app/src/use-announced.ts:19` (`apps/app/src/ui/banner.tsx:72` already guards `text !== ''` because it also uses `hasText` to omit the `<Text>` element, so `banner.tsx` needs no change).
- **Must preserve:** All existing `useAnnounced` and `SectionFooter` tests (`slow-network.test.tsx`, `channel-notices.test.tsx`, `new-channel.test.tsx`, `sign-in-flows.test.tsx`), and non-empty string announcements.
- **Do not touch:** Do not remove `hasText` from `apps/app/src/ui/banner.tsx:72`, because `Banner` also uses `hasText` to decide whether to render the `<Text>` and `accessibilityRole="alert"` container.
- **Proof:** `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-159/repro/jest.config.cjs use-announced-leaving.test.tsx -t "empty string"` (currently fails; must pass after the fix).

## Reviewed and Dismissed

- held: Attack 4, `<SectionFooter text="Static note" />` stayed silent across mount, text/tone updates, and unmount, and `<SectionFooter live text="Live line" />` omitted `accessibilityLiveRegion` so Android TalkBack does not speak twice.
- held: Attack 5a, `OversightNotice` announced `FAILED_TEXT` on both the initial HTTP 500 failure and an immediate unheld HTTP 500 retry (`[[failed], [failed]]`).
- held: Attack 5b, `OversightNotice` announced `FAILED_TEXT` on both the initial offline network error (`TypeError`) and an immediate offline retry (`[[failed], [failed]]`).
- held: Attack 7, `ChannelList` with an initial load failure stayed silent on mount and after a failed pull-to-refresh, rendering one failure line with `pullLine === null`.
- held: Attack 8, `BirthdateScreen` on a 409 conflict whose slow reload answered 404 (moving `<SectionFooter live text={notice} />` to the `under-13` branch) announced the conflict notice once (`[[conflict]]`).
- held: Attack 9, `Reports` announced the failed-close footer twice across two consecutive immediate offline network failures (`[[failed], [failed]]`).
- held: Attack 12, `ChannelList` pull-to-refresh triggered while the initial `GET /channels` was still loading and failing both requests rendered one failure line with `pullLine === null` and 0 announcements.
- cleared: `apps/app/app/oversight-notice.tsx:48` and `apps/app/src/ui/button.tsx:65-67`, double-submit concurrency on "I understand" is prevented because `Button` sets `disabled={disabled || busy}` while `acknowledge` runs.
- cleared: `apps/app/src/ui/section-header.tsx:54-70`, `SectionFooter` has no async, network, or database failure paths of its own; it only calls `useAnnounced`, `useTheme`, and `useMemo`.
- cleared: `apps/app/src/use-announced.ts:17-28`, if `AccessibilityInfo.announceForAccessibility` threw on mount, React would not register that effect's cleanup, so `leaving` cannot be poisoned by a failed announcement.
- cleared: `apps/app/app/index.tsx:227-228,310-313` and `apps/app/app/oversight-notice.tsx:10`, neither screen accepts external props and both only pass non-empty hardcoded strings to `useAnnounced`; `ChannelList` and `OversightNotice` preserve their exact visual styles and text while dropping `accessibilityLiveRegion`.
- cleared: Ticket `nick-vogel/phon#159` and repo rules check: zero `accessibilityLiveRegion` or `aria-live` props remain anywhere in `apps/`, `SectionFooter`'s `live` JSDoc accurately describes VoiceOver and TalkBack behavior, `pnpm check:private --range a0aee0c..HEAD` passed, all branch commits use GitHub noreply addresses, and 0 em-dashes appear in the diff.

## Verdict

**Not ready to merge**: 4 proven breaks (0 CRITICAL, 0 HIGH, 1 MEDIUM, 3 LOW).

- **Merge blocker (1 MEDIUM):** Finding 1 (`apps/app/app/index.tsx` — obscured `ChannelList` announcing a failed pull over an active channel or Settings screen).
- **Follow-ups (3 LOW):** Findings 2, 3, and 4 (`apps/app/src/use-announced.ts` — single-slot `leaving` overwrite, synchronous follow-up commit suppression, and empty-string announcement), which share a single small fix in `use-announced.ts`.

## Remediation — 2026-12-27

| Finding       | Commit                                                  | Proof                                                                                                                                                | Comments added | Verify verdict                         |
| ------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------- |
| 1 (MEDIUM)    | `43ec499` a failed pull was spoken over the next screen | red→green: `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx`, and both tests of `repro/channel-list-obscured-pull.test.tsx` pass | 1              | proved by execution                    |
| 2, 3, 4 (LOW) | not fixed                                               |                                                                                                                                                      |                | deferred: no screen reaches them today |

One behaviour changes with finding 1, as its brief intends: when a member pulls, opens a channel and comes back, a failure of the load that starts on the way back shows no line. The list they had stays.

## Approach decisions

- A pull on the channel list stops waiting when the list loses focus, in the cleanup of the `useFocusEffect` that also ends its push subscription. The announcement itself is not tied to focus, since a line already on the screen would then be spoken again on return.
