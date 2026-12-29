# Pre-PR review: phon#156 a message has a length limit (adversarial)

**Branch:** `phon-156-message-limit` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `e0598f9` (phon#156 pre-PR review 1) + 0 files with uncommitted changes, 10 files total, +296 / −41
**Reviewed against:** the brief for this part of the epic (`brief-limit.md`, "a message has a length limit", kept in the asking session's scratchpad), `nick-vogel/phon#156` (the epic), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high) (effort not shown to the session), adversarial pass

## What was verified and how

Eleven attacks ran. Each S attack ran in the server's Vitest setup, with the real Worker, Durable Objects, SQLite and test R2 bucket. Each A attack ran in the app's Jest router setup, with the real screen and chat library and a fake socket. The scratch files were deleted, since every attack held.

| Check                                                                                                        | Method                                                                                                                                              | Result           |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Setup: the branch's own tests                                                                                | In `apps/server`, `vitest run` on `send-delivery`, `images` and `sessions`. In `apps/app`, `jest` on `channel-composer` and `channel-send-delivery` | 95 and 39 passed |
| Setup: types                                                                                                 | `pnpm -r typecheck`                                                                                                                                 | Passed           |
| Setup: the full suite and lint                                                                               | Not run in this pass                                                                                                                                | Not run          |
| S1. A 3,000,000-character text with an @mention, sent three times, then a short one with the same `clientId` | Server, live socket                                                                                                                                 | Held             |
| S2. Emoji at the boundary                                                                                    | Server, live socket                                                                                                                                 | Held             |
| S3. Long, short and long again with one `clientId`, sent without waiting                                     | Server, live socket                                                                                                                                 | Held             |
| S4. A too-long text on a socket whose session ended and whose close failed                                   | Server, live socket                                                                                                                                 | Held             |
| S5. Captions with a line break at the limit, and longer ones                                                 | Server, `FormData` and a hand-built multipart body                                                                                                  | Held             |
| A1. The server's refusal reaches the app                                                                     | App, router test                                                                                                                                    | Held             |
| A2. A picked @mention takes the text past the limit                                                          | App, router test                                                                                                                                    | Held             |
| A3. Alerts opened over a too-long text, then Back                                                            | App, router test                                                                                                                                    | Held             |
| A4. The connection drops under a too-long text                                                               | App, router test                                                                                                                                    | Held             |
| B1. The Worker's production bundle                                                                           | `wrangler deploy --dry-run` to a temporary folder                                                                                                   | Held             |
| B2. The app's production bundles                                                                             | `expo export` for iOS and Android to a temporary folder                                                                                             | Held             |
| The notice on a phone at the largest text size with the keyboard up                                          | Needs a device or simulator build                                                                                                                   | Not run          |

**Overall:** No attack broke the branch. The five acceptance criteria held on every path that ran. What no run covers is the look of the notice on a real phone.

## Confirmed Issues

None.

## Reviewed and Dismissed

- S1, a text of the size that used to fail at the INSERT: held: each of three sends got an `error` frame that names 4,000 characters and carries the `clientId`, Ben's mention total stayed 0, and the short text sent next with the same `clientId` was stored once and counted once.
- S2, characters of two code units: held: 2,000 thumbs-up emoji (length 4,000) were stored whole, and one more letter or one more emoji was refused.
- S3, one `clientId` on a long, a short and a long text in a row: held: the answers were `error`, the stored short message, and that same stored message again, with one mention counted.
- S4, a too-long text from an ended session: held: nothing was stored, and the socket got no message of the channel. It got the length error and stayed open until the channel's next broadcast, which closed it with 4403, where a storable text closes it at once (`apps/server/test/sessions.test.ts`, "sends nothing more to a socket whose close failed"). An empty text from such a socket is answered the same way, so a text refused for its own shape is refused before the session is looked at. The brief asks for that order.
- S5, captions: held: a caption of 4,000 characters that ends in a line break answered 201 as `FormData` and as a hand-built part, so the line break is not counted twice. One of 4,001 characters and one of 2,001 emoji answered 400, and the bucket held no new image.
- A1, an installed app and the refusal: held: the message showed "Not sent" with its text and the server's reason, and did so again after Send again. It ran on this branch's app. `pending-sends.ts` and `notice-banner.ts`, which decide this, are unchanged from the base.
- A2, a mention picked near the limit: held: the text stayed whole with the name in it, the notice showed, Send was off, and nothing was sent. The shortened text then went out with the mention.
- A3, leaving for Alerts and coming back: held: the text, the notice and the Urgent choice were still there, and a tap on Send sent nothing.
- A4, a dropped connection: held: the Reconnect banner and the length notice both showed, the text stayed, and nothing was sent, also after the text was shortened while offline.
- B1, `@phon/api-types` now holds a runtime value in the Worker: held: the bundle built, and the constant and both checks are in it.
- B2, the same in the app: held: both bundles built, and each holds the notice's text.
- A too-long message sent again from the app's memory: cleared: `apps/app/app/channels/[channelId].tsx:159`, not-sent messages live only in the screen's state, and each came through the Send button, which takes no text over the limit.
- Another way out of the composer, such as Return, the greeting sticker or an attachment: cleared: `apps/app/app/channels/[channelId].tsx:975` turns the greeting off, and the library's `Composer.js` sends on Return only for a one-line field, which this screen does not ask for.
- A photo or GIF picked while the text is too long: cleared: `apps/app/app/channels/[channelId].tsx:761` and `:792`, neither handler touches the text.
- A long caption typed in the app: cleared: `apps/app/app/channels/[channelId].tsx:813`, the photo grid is off, and the library shows its caption field only for photos picked in that grid.
- A caption of more than 4,000 spaces, which was posted as no caption before and is now refused: cleared: `apps/app/app/channels/[channelId].tsx:813`, the app always sends an empty caption, so no client in the repository sends one.
- A huge or repeated `mentions` list that passes the post gate and then fails at the INSERT: cleared: `apps/server/src/church-directory.ts:2943`, `keptMentions` keeps each reachable person once, up to `MAX_MENTIONS`.
- An image posted past the Worker's caption check: cleared: `apps/server/src/worker.ts:551`, the only caller of the channel's `postImage` is that route, after the check.
- The notice cut or squeezed on a phone at the largest text size with the keyboard up: not run: it needs a device or simulator build, and this pass ran none. By reading, `apps/app/src/ui/banner.tsx` sets no line limit and its row wraps.

## Verdict

No proven break. Nothing from this pass blocks the pull request, and it leaves no follow-up.
