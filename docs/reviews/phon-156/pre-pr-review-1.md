# Pre-PR review: phon#156 a message has a length limit

**Branch:** `phon-156-message-limit` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `b644dc8` (phon#156 Keep a message over 4,000 characters in the composer and say it is too long) + 0 files with uncommitted changes, 9 files total, +216 / −41
**Reviewed against:** the brief for this part of the epic (`brief-limit.md`, "a message has a length limit", kept in the asking session's scratchpad), `nick-vogel/phon#156` (the epic), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 1 code-review agent + verify pass

## What was verified and how

| Check                                                                             | Method                                                                                                                                               | Result                                                                                                                       |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Lint, types                                                                       | `pnpm lint`, `pnpm typecheck`                                                                                                                        | Pass                                                                                                                         |
| Server tests                                                                      | `npx vitest run` in `apps/server`, and the package's `node --test` files                                                                             | 975 and 29 tests pass                                                                                                        |
| App tests                                                                         | `pnpm --filter @phon/app test`                                                                                                                       | 332 `node --test` and 181 Jest tests pass                                                                                    |
| Script tests                                                                      | `pnpm test:scripts`                                                                                                                                  | 159 tests pass                                                                                                               |
| Private terms                                                                     | `pnpm check:private --range origin/main..HEAD`                                                                                                       | Pass. Authors and committers are noreply addresses                                                                           |
| Bundles, since `@phon/api-types` now holds a runtime value and CI bundles nothing | `pnpm build` in `apps/app` (iOS and Android) and `apps/server` (Wrangler dry run), in a scratch worktree at HEAD                                     | Both build. The notice is in both app bundles, and the constant in the Worker bundle                                         |
| New tests against the base code                                                   | The branch's three test files and its `packages/api-types/src/index.ts` copied into a scratch worktree at `e243281`                                  | 5 of the 7 new test cases fail on an assertion. The other 2 pass there, see "Test quality"                                   |
| Mutations at HEAD                                                                 | 7 single edits: text `>=`, caption `>=`, caption unchecked, text limit before the repeated-send lookup, Send not blanked, untrimmed count, no banner | Each one turns a new test red                                                                                                |
| Every way a body is stored                                                        | Read of `apps/server/src`                                                                                                                            | One `INSERT INTO messages`, in `Channel.post`, reached only from `handleSend` and `postImage`. Both are limited              |
| Every way the app sends text                                                      | Read of the chat library 7.2.0's `Send.js`, `Composer.js` and attachment menu                                                                        | Send disables itself on empty text and trims before `onSend`. The caption field shows only with the photo grid, which is off |
| An installed app and a refused message                                            | Read of `settleByFrame` in `apps/app/src/pending-sends.ts`, unchanged by this branch, and its tests in `channel-send-delivery.test.tsx`              | An `error` frame with the `clientId` marks the send not sent, and its reason is shown                                        |
| A too-long text on a socket whose session ended and whose close failed            | `sessions.test.ts`'s own case, with a 4,001-character body and then a short one, run at HEAD and at `e243281`                                        | Differs from the base, dismissed below                                                                                       |
| On a device                                                                       | Not run. The router tests drive the real chat library in Jest                                                                                        | Layout of the banner above a very tall field is not observed                                                                 |
| Node 24 (`.node-version`)                                                         | Not run. The local Node is 26.3.0                                                                                                                    | CI covers it                                                                                                                 |

**Overall:** All five acceptance criteria hold, on the server and in the app, and each new check has a test that goes red when the check is broken. The one confirmed finding is a README line that the branch made untrue. Nothing blocks the pull request.

## Approach decisions

- The limit is one exported constant, `MAX_MESSAGE_LENGTH` in `packages/api-types/src/index.ts`, read by the server and the app. That package may now hold a runtime value.
- The server checks a text after the repeated-`clientId` lookup and before the directory is asked, so a longer message stored before the limit is still answered as stored.
- The app refuses at the Send button and keeps the text. The field has no `maxLength`, which would cut a paste without a word.

## Confirmed Issues

### 1. The README still says the shared package holds types only — LOW

Attribution: introduced. The base package held types only, and this branch corrected the same claim in `packages/api-types/src/index.ts:1-3` but not here.

- `README.md:14`: "the wire types the server and the phone app share. Types only." → "the wire types the server and the phone app share, and the message limit both of them check."

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **A too-long text on a socket whose session has ended, or whose holder lost the channel, no longer closes the socket** (`apps/server/src/channel.ts:913`). Real, and executed: at the base the sender got "You can no longer post in this channel." and close code 4403. At HEAD they get the limit's error frame, and the next short send gets that refusal and the 4403. It needs a close that failed first. It is not a defect: the brief asks for the refusal before the post gate, nothing is stored, no channel content goes to the socket, and every broadcast still passes `audience()`. A malformed send and a reaction that is not an emoji are already answered before the gate the same way (`handleSend`, `handleReaction`). Do not move the check behind the directory.
- **A read-only or overseeing holder is told "too long" and not that they may not post.** The app shows them no composer, and a shorter try names the real reason.
- **The caption is checked after `acceptImage` has read the image** (`apps/server/src/worker.ts:546-551`). The criterion is before the image is stored, which holds, and the neighbouring caption type check sits in the same place.
- **A blank caption over 4,000 characters answers 400, though it would be stored as empty.** Only a hand-made request sends one: the app's caption is always empty.
- **"is refused past it without asking the church directory" overlaps the @mention test** (`apps/server/test/send-delivery.test.ts`). It fails on the base code, and it holds a rule the README states, that a longer text is refused before the directory is asked. Keep it.
- **The runtime import from `@phon/api-types` breaks a bundler.** Both bundles build, see above.
- **The app counts trimmed text and the server the raw text.** The library trims the same text before it sends, so the two agree for the app.

## Minor / nits

- `apps/server/src/worker.ts:515-521`: the reworded paragraph breaks its lines early. Reflow it if the block is touched.
- `README.md:15` says the app "holds no rules". It now checks one limit first, and the server still decides. The sentence reads as intent, so no change is asked for.

## Test quality

Tests added: 7 cases (5 in `send-delivery.test.ts`, counting the two rows of its table, 1 in `images.test.ts`, 1 in `channel-composer.test.tsx`). Green against `e243281`: 2. Tautology shapes found: 0. Removal tests: 0.

The two that pass on the base code both guard against a wrong form of this change, so keep them as they are:

- "is stored whole when it is exactly that long" fails when the check is `>=`.
- "still reads whole when it was stored longer before the limit, and its repeated send is answered as stored" fails when the check moves above the repeated-send lookup.

## Before opening the PR

- **CI readiness:** lint, types and all suites pass locally at `b644dc8`.
- **Commit hygiene:** three commits, each one step with its reason. The tree was clean.
- **Likely reviewer asks:** the README line in finding 1. No migration, and no change to sign-in or permissions.

## Verdict

**Ready to open a PR.** 0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW. No finding is a gate. The README line is a one-line fix that can go in before the pull request opens.
