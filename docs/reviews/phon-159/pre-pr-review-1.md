# Pre-PR review: phon#159 Hand the status lines to VoiceOver as well as TalkBack

**Branch:** `phon-159-speak-status-lines` vs `origin/main` (merge-base `09f1386`, Merge pull request #151 from nick-vogel/phon-149-lean-installs)
**Reviewed at:** HEAD `424be46` (`phon#159 Hand the status lines to VoiceOver as well as TalkBack`) + 0 files with uncommitted changes, 5 files total, +154 / −23
**Reviewed against:** `nick-vogel/phon#159` ("Make VoiceOver speak the status lines it skips"), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                               | Method                                                                                                                                                                                                                                                                                            | Result                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                       | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                                                                 | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Lint                                                                | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                     | exit 0, 424 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                                                                                                                                            |
| Typecheck                                                           | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                            | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                           |
| App test suite                                                      | `pnpm --filter @phon/app test`                                                                                                                                                                                                                                                                    | 360 `node --test` tests (80 suites) and all 20 Jest router suites (159 tests, including all 15 in `apps/app/test/router/slow-network.test.tsx`) pass                                                                                                                                                                                                                                                                            |
| Server and script test suites                                       | not run                                                                                                                                                                                                                                                                                           | branch touches only `apps/app/`; `@phon/server` typecheck ran via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                              |
| Commit metadata and public-repo rules                               | `git log --format='%h %an <%ae> \| %cn <%ce> \| %s' 09f1386..HEAD`, em-dash grep on diff                                                                                                                                                                                                          | GitHub noreply author/committer on `424be46`, invented test names, zero em-dashes in diff, no secrets or private paths                                                                                                                                                                                                                                                                                                          |
| Whole-surface audit (live regions, `SectionFooter`, `useAnnounced`) | `git grep` for `accessibilityLiveRegion`, `aria-live`, `useAnnounced`, `announceForAccessibility`, and `SectionFooter`, plus full reads of all 13 `SectionFooter` and 8 `useAnnounced` call sites and `apps/app/node_modules/react-native/Libraries/Components/View/ViewAccessibility.js:237-243` | zero `accessibilityLiveRegion` or `aria-live` props remain anywhere in `apps/`; `ViewAccessibility.js` confirms `accessibilityLiveRegion` is Android-only in React Native 0.88.1; every `SectionFooter` with `live` (9 screens) and both direct screens (`index.tsx`, `oversight-notice.tsx`) now announce through `useAnnounced` with no duplicate callers; non-live `SectionFooter`s and `PersonPicker` never double-announce |
| Base checkout oracle (`$BASE` = `09f1386`, Phase 4.5)               | Jest run of `apps/app/test/router/slow-network.test.tsx` in a `mktemp -d` config mapping the 4 changed source files to `git show 09f1386:<path>` (no `git worktree add`, live worktree untouched), plus a second run mapping only `apps/app/src/use-announced.ts` to `09f1386`                    | all 4 new `phon#159` tests fail red against `$BASE` (4 failed, 11 passed: `announce.mock.calls` is `[]` instead of `[[text]]`); mapping only `use-announced.ts` to `$BASE` fails the birthdate-conflict slow-reload test red (`[[conflict], [conflict]]` vs `[[conflict]]`, 1 failed, 14 passed)                                                                                                                                |
| Tautology and removal-test audit (Phase 4.5)                        | read `apps/app/test/router/slow-network.test.tsx:1-395`                                                                                                                                                                                                                                           | 4 new tests, 0 removal tests, 0 tautology shapes; each observes real screen output and checks exact `AccessibilityInfo.announceForAccessibility` calls and order; file header states the Jest mock limit                                                                                                                                                                                                                        |
| Edge-case probes (Phase 5)                                          | Executed Jest probes in `mktemp -d` against `useAnnounced`, `SectionFooter`, `BirthdateScreen` (409 + slow 404 under-13 reload), `ChannelList` (initial failed load + empty list pull), `OversightNotice`, and `UrgentSetup`                                                                      | confirmed `SectionFooter` `live` transitions, `accessibilityLiveRegion === undefined` on all three updated surfaces, single announcement on birthdate 409 + slow 404 under-13 transition, and single-slot `leaving` clobber when two `useAnnounced` hooks clean up in one commit (Finding 1, LOW)                                                                                                                               |
| Live VoiceOver (iOS) and TalkBack (Android) speech                  | not run                                                                                                                                                                                                                                                                                           | requires a device or Simulator walk; Jest's `jest-expo` preset mocks `AccessibilityInfo.announceForAccessibility`                                                                                                                                                                                                                                                                                                               |

**Overall:** The branch resolves `nick-vogel/phon#159` cleanly and meets every acceptance criterion and invariant. Removing `accessibilityLiveRegion` from `SectionFooter`, `ChannelList`, and `OversightNotice` and routing all three through `useAnnounced` hands every status line to both VoiceOver and TalkBack without TalkBack double-speaking, preserves all styling and non-live silence, and keeps `BirthdateScreen`'s moving conflict line to a single announcement across both slow-reload branches. All 360 app Node tests, 159 Jest router tests, typecheck, lint, and private-term checks pass, with zero CRITICAL, HIGH, or MEDIUM findings and one LOW finding (`useAnnounced`'s module-level `leaving` slot holds only one string per commit).

## Confirmed Issues

### 1. `useAnnounced` tracks only one leaving string per commit, so a sibling cleanup in the same commit clobbers it — LOW

- **Location:** `apps/app/src/use-announced.ts:5,20-25`
- **Attribution:** introduced (`git show 09f1386:apps/app/src/use-announced.ts` had no `leaving` state; `git log --oneline --reverse -S'let leaving' 09f1386..HEAD` points to `424be46`)
- **Real-world trigger:** No plausible user path on current HEAD (LOW, capped: upgrade to MEDIUM if any screen renders a moving `useAnnounced` line ahead of a sibling `useAnnounced` that unmounts or clears in the same React commit; check via `git grep -n "useAnnounced\|<SectionFooter[^>]*live" apps/app/`). Today `BirthdateScreen` is the only screen that moves a `useAnnounced` line across component instances in one commit; it renders at most one live `SectionFooter` at a time, and the only other mounted `useAnnounced` in the stack (`ChannelList` at the stack root) sits earlier in fiber tree order so its cleanup runs before `BirthdateScreen`'s.

**Evidence** — `apps/app/src/use-announced.ts:4-27`

```ts
/** The text a line took off the screen in the update React is applying, or null between updates. */
let leaving: string | null = null
...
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

**Failure mode** — React runs all passive cleanups for a commit before any passive effects. When two `useAnnounced` hooks clean up in the same commit (first `"First"`, then `"Second"`) and `"First"` remounts in a new place in that same commit, the second cleanup overwrites `leaving` with `"Second"`. When `"First"`'s new effect runs, `"First" !== "Second"` evaluates true and `AccessibilityInfo.announceForAccessibility("First")` fires a second time. Executed in a Jest probe rendering two `useAnnounced` siblings (`"First"` and `"Second"`) then rerendering to a new instance of `"First"`, which produced `[["First"], ["Second"], ["First"]]` instead of `[["First"], ["Second"]]`.

**Recommended fix**

```diff
--- a/apps/app/src/use-announced.ts
+++ b/apps/app/src/use-announced.ts
@@ -2,7 +2,7 @@ import { useEffect } from 'react'
 import { AccessibilityInfo } from 'react-native'
 
-let leaving: string | null = null
+const leaving = new Set<string>()
 
 export function useAnnounced(text: string | null): void {
   useEffect(() => {
     if (text === null) return
-    if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
+    if (!leaving.has(text)) AccessibilityInfo.announceForAccessibility(text)
     return () => {
-      leaving = text
+      leaving.add(text)
       void Promise.resolve().then(() => {
-        leaving = null
+        leaving.delete(text)
       })
     }
   }, [text])
```

**Remediation brief**

- **Design intent:** `useAnnounced` announces a non-null line once when it appears or changes, and treats a line that moves from one mounted component to another within a single React commit as the same line by recording leaving texts across that commit's passive-cleanup phase and clearing them once the microtask queue drains after passive effects finish. Using a `Set<string>` keyed per leaving text preserves every text leaving in a commit and ensures each microtask clears only its own entry.
- **Full surface:** `apps/app/src/use-announced.ts:4-5,20-25` (including updating the line 4 JSDoc to describe the set of leaving texts). No other module reads or writes `leaving`; all callers (`apps/app/app/connect.tsx`, `apps/app/app/email-sign-in.tsx`, `apps/app/app/index.tsx`, `apps/app/app/oversight-notice.tsx`, `apps/app/app/sign-in.tsx`, `apps/app/src/person-picker.tsx`, `apps/app/src/ui/banner.tsx`, `apps/app/src/ui/section-header.tsx`) call `useAnnounced` through its unchanged signature.
- **Must preserve:** Single announcement on same-commit move (`apps/app/test/router/slow-network.test.tsx`, birthdate conflict slow reload), repeat announcements across separate async retries (`apps/app/test/router/slow-network.test.tsx`, `apps/app/test/router/sign-in-flows.test.tsx`), silence on `null`, and multi-banner announcements (`apps/app/test/router/channel-notices.test.tsx`, `apps/app/test/router/new-channel.test.tsx`).
- **Do not touch:** `apps/app/src/person-picker.tsx:50,84` and `apps/app/src/ui/banner.tsx:73` (Reviewed and Dismissed below).
- **Proof:** `pnpm --filter @phon/app exec jest test/router/slow-network.test.tsx test/router/sign-in-flows.test.tsx test/router/channel-notices.test.tsx test/router/new-channel.test.tsx` (plus a unit test asserting that moving `"First"` in the same commit that unmounts sibling `"Second"` announces `"First"` once).

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/app/src/use-announced.ts:21-25` (effect-triggered synchronous `text -> null -> text` bounce within a single flush) — dismissed: a Jest probe confirmed `leaving` suppresses the re-announcement when a `useEffect` in Commit 1 synchronously re-sets the cleared string before microtasks drain, but no caller in Phon re-sets an announced status line synchronously from a `useEffect` (every retry goes through an async network or native call), and a line that never leaves the screen for a frame visually stayed on screen.
- `apps/app/app/urgent-setup.tsx:25-28,70-76` (`Linking.openSettings` retry re-announcement) — dismissed: an immediate microtask rejection batches `setSettingsFailed(false)` and `setSettingsFailed(true)` inside React 19 into a single `true` render (pre-existing React batching, unrelated to `leaving`), while a real async native rejection renders `false` then `true` and announces both failures cleanly.
- `apps/app/app/birthdate.tsx:127,143,190` (conflict notice moving from the form branch to the `under-13` branch on a 404 reload, as well as to the `birthdate !== null` branch on a 200 reload) — dismissed: executed in a Jest probe; both transitions unmount the form's `SectionFooter` and mount the target branch's `SectionFooter` in one React commit, so `useAnnounced` announces the conflict line once in both cases and neither renders `accessibilityLiveRegion`.
- `apps/app/app/index.tsx:227-243` (`pullLine` gating when initial load fails or channel list is empty) — dismissed: `pullLine = view.kind === 'failed' ? null : pullFailure` matches the prior JSX predicate `pullFailure !== null && view.kind !== 'failed'`, keeps the failed-load screen silent on pull retries, announces once when a pull fails over an empty or loaded list, and removes `accessibilityLiveRegion`.
- `apps/app/app/oversight-notice.tsx:10,25,49` (`FAILED_TEXT` extraction and retry lifecycle) — dismissed: preserves the exact string and `failedStyle`, announces on every failed acknowledgement after clearing during the request, stays silent before any failure, and removes `accessibilityLiveRegion`.
- `apps/app/src/person-picker.tsx:50,84` (calls `useAnnounced(noMatch ? NO_MATCH_TEXT : null)` alongside `<SectionFooter text={NO_MATCH_TEXT} />`) — dismissed: `SectionFooter` defaults `live` to `false`, so it passes `null` to `useAnnounced` and does not double-announce; refactoring `PersonPicker` is outside this branch's path.
- `apps/app/src/ui/banner.tsx:73` (`Banner` calls `useAnnounced` with `accessibilityRole="alert"` and no `accessibilityLiveRegion`) — dismissed: unchanged on this branch, already uses `useAnnounced` without `accessibilityLiveRegion`, and all `channel-notices.test.tsx` assertions pass.
- `apps/app/src/ui/section-header.tsx:43-47` and `apps/app/src/use-announced.ts:4-16` comments — dismissed: every comment is load-bearing, cites verifiable React Native 0.88.1 (`ViewAccessibility.js`) and React passive-effect ordering facts, and matches the shipped code with zero em-dashes.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

None.

## Test quality

Tests added: 4 (all in `apps/app/test/router/slow-network.test.tsx`) · green against `$BASE` (assert nothing new): 0 (all 4 failed red against `09f1386`, and swapping only `use-announced.ts` to `09f1386` failed the birthdate-conflict slow-reload test red) · removal tests: 0 · tautology shapes found: 0. Every new test observes real rendered screen output through the router harness, asserts exact `AccessibilityInfo.announceForAccessibility` calls and ordering, and documents Jest's `AccessibilityInfo` mock boundary in the file header.

## Before opening the PR

- **CI readiness:** `pnpm typecheck`, `pnpm lint`, `pnpm --filter @phon/app test` (360 Node + 159 Jest tests), and `pnpm check:private` (both `--range origin/main..HEAD` and full tree) are all green.
- **Commit hygiene:** Working tree is clean at `424be46` with GitHub noreply author/committer metadata; commit this review doc separately as `phon#159 pre-PR review 1` if desired.
- **Likely reviewer asks:** Manual VoiceOver (iOS) and TalkBack (Android) spot-check in the Simulator/device walk covering the oversight notice failure, a failed channel-list pull, a birthdate conflict, and a failed report close, since Jest mocks `AccessibilityInfo.announceForAccessibility`.

## Verdict

**Ready to open a PR as-is** (0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW). Finding 1 is LOW with no plausible user path on current HEAD and can be fixed in-branch or tracked as a follow-up ticket; nothing blocks opening the PR.
