# Pre-PR review: phon#163 Cut the app code that nothing needs (adversarial)

**Branch:** `phon-163-app-source` vs `origin/main` (merge-base `5305cee`, Merge pull request #169 from nick-vogel/phon-162-settled-repros)
**Reviewed at:** HEAD `c229316` (phon#163 pre-PR review 3) + 0 files with uncommitted changes, 25 files total, +381 / −319. Without the two files of review 3: 23 files, +102 / −319.
**Files:** `README.md`; `apps/app/app/channels/[channelId].tsx`, `apps/app/app/reports.tsx`; `channel-messages.ts`, `chat-bubbles.tsx`, `chat-composer.tsx`, `image-picker.ts`, `pending-sends.ts`, `push.ts` and `theme/theme.ts` in `apps/app/src`; `avatar.tsx`, `banner.tsx`, `button.tsx`, `control-colours.ts`, `initials.ts`, `list-row-colours.ts`, `list-row.tsx` and `reaction-pill-colours.ts` in `apps/app/src/ui`; `channel-messages.test.ts`, `pending-sends.test.ts`, `theme.test.ts`, `router/channel-send-delivery.test.tsx` and `router/photo-upload.test.tsx` in `apps/app/test`; and review 3 with its repro
**Reviewed against:** phon#163, the app rows of the audit's `ledger.csv`, the body of PR #171, `AGENTS.md` and `.claude/rules/`. The prior review docs were not used as a source of attacks. Item A of review 3 was read for one fact, the maintainer's decision on the text fallback.
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

"Old" is the app at `5305cee` and "new" is the app at `c229316`, each in a scratch copy outside the repository.

| Check                                              | Method                                                                                                                                         | Result                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Setup: app tests and types                         | Node tests, Jest in two shards, both `tsc` projects, on a copy of HEAD                                                                         | 359 Node and 179 Jest tests pass, types pass                             |
| Setup: lint and privacy                            | `biome check .`, `check-private-terms.mjs --range origin/main..HEAD`, and `--stdin` on the PR's title and body                                 | Pass                                                                     |
| Setup: the server's side of the client ID          | `vitest run test/send-delivery.test.ts` in `apps/server`, on the real channel object                                                           | 20 pass, with the ID on the author's pinned, unpinned and deleted copies |
| 1. Names that break `initials`                     | Old against new on 168,421 strings of up to 4 pieces from 20: blanks, joined emoji, a lone surrogate, a combining mark, a zero-width space     | Held                                                                     |
| 2. Theme output changed by the cut                 | Old against new `resolveTheme` on 504 combinations of base, choice, scheme and font scale                                                      | Held                                                                     |
| 3. Frame orders that settle the wrong send         | Old against new on 20,000 generated sessions (118,833 frames): sends, lost echoes, pins, removals, reconnects, and frames before `/me` answers | Held                                                                     |
| 4. Props that draw or speak differently            | Old against new render of 120 cases of `Banner`, `Button`, `ListRow` and `Avatar`, with the spoken announcements                               | Held                                                                     |
| 5. EAS project ID missing, empty or in two places  | Old against new `push.ts` on the real `expo-notifications` JavaScript, 6 configurations, each with a token event                               | Held                                                                     |
| 6. Odd picked files                                | Old against new picker on 6 files with 8 MIME types each, and a cancelled pick                                                                 | Held                                                                     |
| 7. The composer notice remounts or goes            | Old against new channel screen under oversight, read-only and both, with `/me` failing first and then answering                                | Held                                                                     |
| 8. A photo whose caption matches an unsent message | Old against new channel screen                                                                                                                 | Held                                                                     |
| 9. A server rolled back to before client IDs       | Old against new channel screen, plus the rollback workflow's own check                                                                         | **Broke**, finding 1                                                     |
| 10. The contrast sweep lost strength               | 36 weakened colours, one at a time, against the old and the new `theme.test.ts`                                                                | Held                                                                     |
| 11. The merge with PR #172                         | Merged `c229316` into `25c94a3` in a scratch clone                                                                                             | Held                                                                     |

**Overall:** The cuts hold. Old and new gave the same result in every comparison except the two that the dropped text fallback changes: a photo's caption, which is now right, and a rollback to a server from before client IDs, which is now wrong. The maintainer approved dropping the fallback, so what is left of the second is a missing line in the rollback steps.

## Confirmed Issues

### 1. The rollback steps do not say that the app no longer works with a server older than `server-2026-12-23.2` — LOW

- **Location:** `README.md:257-265`, with the cause at `apps/app/src/pending-sends.ts:40-44`
- **Attribution:** Introduced by `f08309f` (phon#163 drop the app's fallbacks for a server that echoes no client ID). At `5305cee`, `pending-sends.ts:43-47` settled the oldest send with the same text, and the README said so. The commit removed both.
- **Real-world trigger:** An operator rolls production back to `server-2026-12-23.1` or older while members run an app build with this change. The workflow accepts that version. The README's usual target is the version just before a broken one, and both `.2` and `.3`, the newest release, send the client ID. So this takes a rollback past at least two releases.
- **Severity:** LOW, by that distance. The rule that keeps deploy findings at MEDIUM or higher was considered and not applied: the rollback itself works, the failure is in what the app shows, and the maintainer approved the removal (review 3, item A, answered 2026-12-28). Upgrade to MEDIUM if a rollback past `.2` is a step the maintainer expects to take.

**Evidence**

```ts
const { clientId } = frame.message
if (clientId === undefined) return pending
return pending.filter((send) => send.clientId !== clientId)
```

`node scripts/check-rollback-target.mjs`, given a version file with the commit of `server-2026-12-23.1` (`16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop), exits 0 and prints that commit. `git show server-2026-12-23.1:apps/server/src/channel.ts` holds no client ID at all.

**Failure mode**

A member sends a message, and the older server stores it and sends it back with no client ID. After 15 seconds the screen shows the message twice, once stored and once as "Not sent". The new app gave 2 copies and 1 "Not sent". The old app gave 1 copy and none. "Send again" would then store it a second time for the whole channel, since that server ignores the client ID. That last step was read in the code, not run.

**Recommended fix**

Name the oldest safe version in the rollback steps, as a paragraph of its own between the `wrangler versions list` block and "Then run the workflow":

```diff
+Roll back no further than `server-2026-12-23.2`. A server from before it sends no client ID back, so the app shows each message it stored a second time, as not sent, and sending that one again stores it twice.
+
 Then run the workflow on the newest release's tag, which `gh release list --repo nick-vogel/phon --limit 1` shows:
```

**Remediation brief**

- **Design intent:** The app settles a pending send by its client ID alone. A photo carries none, so matching by text took an unsent message off the screen when a photo had the same caption. That is why the fallback went, and it stays gone. The rollback steps are the place an operator reads before choosing a version, so the limit belongs there.
- **Full surface:** `README.md`, "Rolling back", between the `wrangler versions list` block (line 268) and "Then run the workflow" (line 271). No code changes.
- **Must preserve:** `settleByFrame` as it is, with "with no client ID settles no send, even one with the same text" in `apps/app/test/pending-sends.test.ts`. The diff removes no existing line.
- **Do not touch:** `scripts/check-rollback-target.mjs`. It refuses only what Cloudflare refuses, a rollback across a Durable Object migration. Do not put the text fallback back: see the photo caption line under Reviewed and Dismissed.
- **Proof:** `grep -c 'Roll back no further than' README.md` prints 0 now and 1 after. The behaviour the line warns of is in `repro/rollback-before-client-ids.test.tsx`, run from the repo root with `cd apps/app && npx jest --config ../../docs/reviews/phon-163/repro/rollback.jest.config.cjs`. It fails at `c229316` with `copies: 2, notSent: 1`, and it still fails after this fix, since the app does not change. The same test, copied into `apps/app/test/router`, passes at `5305cee`.

## Reviewed and Dismissed

- held: `initials` on 168,421 strings, blank names, lone surrogates and joined emoji included. Old and new agree on each.
- held: `resolveTheme` on 504 combinations. The same result apart from the removed `contrast`.
- held: frame orders in `settleByFrame`, `settleByHistory`, `mergeMessages` and `mergeHistory`. The 10,000 sessions with no photo end the same. Of the 10,000 with photos, 88 end differently, each time because the new app keeps one unsent message whose text matches a photo's caption.
- held: `Banner`, `Button`, `ListRow` and `Avatar` in 120 renders. The trees and the 8 spoken announcements are identical.
- held: the EAS project ID. Found in the same place, in the same order, in the 3 configurations that have one. In the 3 that have none, no request leaves and nothing is registered, as before. The new app then asks the phone for its device token once, with no loop. `app.json` carries an ID, so no build of this repository gets there.
- held: 49 picks, with a null or wrong MIME type, no extension, an upper-case extension and a broken file. The same file, format and size, or the same error, each time.
- held: the composer notice under oversight, read-only and both. It shows once, keeps the same node when `/me` answers late, and the composer never shows.
- held: a photo posted with the same caption as an unsent message. The new app keeps the message as "Not sent". The old app took it off the screen. This changes behaviour, which the ticket rules out by its letter, and it is the approved fix for audit row batch04-21.
- held: the strength of the contrast sweep. 28 of 36 weakened colours are caught by the new test and the same 28 by the old one.
- held: the merge with PR #172. No conflict, types pass, and 341 Node and 176 Jest tests pass.
- cleared: callers of a cut export or prop. `git grep` finds no use of `chevron`, `align`, `renderComposerNotice`, `ContrastPair` or `easProjectId`, and both `tsc` projects pass.
- cleared: the `group` style in `apps/app/app/reports.tsx`. Nothing in that file reads it. The screens that use `styles.group` each define their own.
- cleared: an empty `Banner` text. `apps/app/src/notice-banner.ts:86-100` makes a banner only from a notice, and every refusal in `apps/server/src/channel.ts` has a text.
- cleared: the picked photo's extra fields. The library's `resolveAttachmentMessages` hands them to `onPick`, which answers null, and `postImage` builds the upload from the file's bytes and name (`apps/app/src/api/image-part.ts:27-30`).
- cleared: the comments in the three `*-colours.ts` files, `list-row.tsx` and the moved comment in `[channelId].tsx`. Each describes the code beside it, and there is no behaviour to attack.
- cleared: concurrency in the theme, `ui/` and picker changes. They hold no shared state. The one module-level store in the diff, the notice map, is gone.
- not run: a real push token request, and the phones' own image encoders. Both need a device, and the tests stand in for the native modules.

## Verdict

**Ready with follow-ups.** 1 proven break: 0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW. Nothing blocks the merge. Finding 1 is a follow-up, one line in the README.

```
```
