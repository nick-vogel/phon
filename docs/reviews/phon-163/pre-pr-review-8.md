# Pre-PR review: phon#163 Cut the rest of the app source nothing needs (adversarial)

**Branch:** `phon-163-app-source-2` vs `origin/main` (merge-base `b45c98e`, Merge pull request #172 from nick-vogel/phon-163-app-tests)
**Reviewed at:** HEAD `a2e6c6c` (phon#163 pre-PR review 7) + 0 files with uncommitted changes, 38 files total, +613 / −420
**Reviewed against:** phon#163 (its acceptance criteria and "What must stay true"), pull request #174's own claims, `.claude/rules/testing.md`, `.claude/rules/public-repository.md`, and the audit's ledger rows for the removed refusal
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

| Check                                       | Method                                                                                                                                            | Result                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Setup: lint and types                       | `pnpm lint`, `pnpm typecheck` at HEAD                                                                                                             | Both exit 0                                                              |
| Setup: app tests                            | `pnpm --filter @phon/app test`                                                                                                                    | 342 Node and 178 Jest tests pass                                         |
| Setup: server tests                         | `pnpm --filter @phon/server test`                                                                                                                 | 1,009 Vitest and 28 Node tests pass                                      |
| Setup: scripts tests                        | `pnpm test:scripts`                                                                                                                               | 159 pass                                                                 |
| Setup: private terms                        | `pnpm check:private`, and with `--range origin/main..HEAD`                                                                                        | Both exit 0                                                              |
| 1. Birthdate text, every day and time zone  | The branch's `readable` body against the old month table, 1900-01-01 to 2035-12-31, in Kiritimati, Pago Pago, New York and Kathmandu, in Node     | Held: 49,673 days in each zone, 0 mismatches                             |
| 2. Birthdate text through Apple's formatter | macOS `DateFormatter`, `en-US`, UTC, template `MMMMdy`, over the same days. A stand-in for a phone, not a phone                                   | Held: 0 mismatches                                                       |
| 3. Birthdate on the real screen             | Router test in the Pago Pago zone: a pending January 1, 1900, then a saved February 29, 2012                                                      | Held: both read right                                                    |
| 4. Sign-in start query                      | The old encoder against `whatwg-url-minimum`, which Expo installs as `URLSearchParams` on a phone, on 20,000 random challenges, states and nonces | Held: 0 mismatches                                                       |
| 5. A build with no API URL                  | Jest with `apiOrigin` throwing: all seven sign-in calls                                                                                           | Held: each gives the outcome `main`'s code gives, no request sent        |
| 6. A 401 on the first channel list          | Router test: held `GET /channels`, answered 401                                                                                                   | Held: sign-in shows, the failed line does not                            |
| 7. A 401 during a pull                      | Router test: a pull whose list is answered 401                                                                                                    | Held: the same                                                           |
| 8. A 500, then a good list                  | Router test                                                                                                                                       | Held: the line shows, then goes                                          |
| 9. The strengthened tests can fail          | The three source mutants of `surviving-mutants.mjs`, taken from the base                                                                          | Held: all three caught                                                   |
| 10. The README's rollback limit             | `clientId` counted in `channel.ts` at every release tag, and `scripts/check-rollback-target.mjs` on the commits of `server-2026-12-23.1` and `.2` | Held: `.2` is the first tag with client IDs, and the check allows it     |
| 11. The README's rollback warning           | The base's `rollback-before-client-ids.test.tsx` against HEAD                                                                                     | Held: 2 copies and 1 "Not sent", as the README says                      |
| 12. The contrast comment in `list-row.tsx`  | Muted text on the pressed surface, from the real theme                                                                                            | Held: 4.14:1 in mist light and 6.06:1 in mist dark, the only base in use |

**Overall:** Twelve attacks ran and none broke the branch. No phone or simulator was used, so the date text and the sign-in query are proved only on stand-ins for the phone's own engine. One promise cannot be settled by running code: the ledger marks the `already-connected` cut as an owner decision, and this pass found no record of the answer (last line of Reviewed and Dismissed).

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: birthdate text shifted by time zone, or different at a boundary. The comparison in row 1 ran over every day the server accepts today and on to 2035.
- held: birthdate text different under Apple's formatter. Row 2 ran on macOS. Hermes's current source (`PlatformIntlApple.mm` on GitHub, not the installed version) also accepts `UTC` as a time zone, through `abbreviationDictionary`.
- held: birthdate wrong on the screen, pending or saved. Row 3 ran.
- held: sign-in start URL encoded differently by `URLSearchParams`. Row 4 ran.
- held: a missing API URL now throws or hangs a sign-in call. Row 5 ran.
- held: a refused session leaves "Channels could not be loaded" on screen, now that "Not signed in" is gone. Row 6 ran.
- held: the same during a pull. Row 7 ran.
- held: a server error no longer shows its line, or the line sticks. Row 8 ran.
- held: the strengthened contrast and settle tests still pass on broken code. Row 9 ran.
- held: the README names the wrong oldest release, or one the workflow refuses. Row 10 ran.
- held: the README's reason for the limit is untrue of this app. Row 11 ran.
- held: the new wording of the contrast comment is untrue. Row 12 ran.
- cleared: a malformed or empty birthdate now reads "Invalid Date". `apps/server/src/age.ts:44` and `:53` let only calendar dates from `EARLIEST_BIRTHDATE` on reach a person's record.
- cleared: a GIF is refused because its type is no longer passed. `apps/app/src/api/client.ts:320` builds the part from the file's bytes, and the base's `postImage` never read `mimeType` either.
- cleared: an importer of a constant that is no longer exported. The type check covers the app, its router tests and the server, and `git grep` finds each of the four names only in its own file.
- cleared: a double tap or two sign-in calls at once share state through the new `api` function. `apps/app/src/api/sign-in.ts:36` holds none, and each call builds its own request.
- cleared: a network failure or a 426 is lost in the new `api` function. It still goes through `serverFetch`, and each caller awaits it inside its own `try` (`apps/app/src/api/email-sign-in.ts:26`, `apps/app/src/api/sync-account.ts:23`).
- cleared: a server still answers `already-connected`. No server tag from `server-2026-12-23.2` on holds the text in `apps/server/src`, and the README now rules out the older ones.
- cleared: the shared `signIn` changes what three router tests sign in as. `apps/app/test/fixtures.ts:4` holds the same nine fields as the literals removed, and `CHANNELS` is the same list.
- cleared: a removed test leaves behaviour uncovered. One test goes, and its outcome goes with it. The `not-eligible` test at `apps/app/test/router/sign-in-flows.test.tsx:89` still covers a refused connect that shows its own line.
- cleared: a cut touches a file other open work changes. Pull request #174 was the only one open.
- cleared: concurrency and failure angles on the comment, JSDoc and README edits, and on the un-exported constants. None of them changes code that runs.
- not run: the birthdate text and the sign-in query on a real iPhone or Android phone. This pass started no simulator or device. Pull request #174 already says the same of the birthdate text.
- not run: whether the `already-connected` cut was approved. The audit's ledger marks it `owner-decision` (batch02-22 and batch04-13, "Ask Nick first, since keeping it was a decision"), while phon#163 says it holds only low-risk cuts nobody could defend. No comment on #163 or #174, and not the commit `d88686b`, records an answer. Running code cannot show it. The runtime effect is nil on every release the README allows.

## Verdict

No proven break. Nothing here blocks the merge. Nick should confirm the `already-connected` cut if that has not happened elsewhere.

**Answered, 2026-12-28:** the `already-connected` cut was approved. The audit's report recommends "Remove" for this row (batch02-22), and the maintainer approved every recommendation in the report.
