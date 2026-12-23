# Pre-PR review: phon#74 Read Planning Center before writing a birthdate (re-check of review 1)

**Branch:** `phon-74-birthdate-overwrite` vs `origin/main` (merge-base `16946e8`, Merge pull request #79 from nick-vogel/phon-73-push-registration-loop)
**Reviewed at:** HEAD `b25b51c` (phon#74 pre-PR review 1 remediation closure) + 0 files with uncommitted changes, 0 untracked files
**Delta under review:** `--recheck docs/reviews/phon-74/pre-pr-review-1.md`. The doc was added in `e1e457a` (phon#74 pre-PR review 1). The fix commits after it, from `git log --grep "pre-PR review 1 finding"`:

- `64bad5b` phon#74 pre-PR review 1 finding 1: read Planning Center on 18+ self-entry too
- `f25ebe6` phon#74 pre-PR review 1 finding 2: refresh member and channel caches on every 409 and test it
- `d19f0fb` phon#74 pre-PR review 1 finding 3: strengthen readBirthdate validation and fallback tests
- `8bfa8fd` phon#74 pre-PR review 1 finding 1: format test (formatting only, of the test `64bad5b` added)

The closure table in review 1 names `64bad5b`, `f25ebe6` and `d19f0fb`; the list adds the format commit `8bfa8fd`, which changes no behaviour. `b25b51c` only appends the closure table.
**Reviewed against:** `docs/reviews/phon-74/pre-pr-review-1.md` (findings 1 to 3, their briefs and the Approach decisions), `.claude/rules/testing.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-23
**Reviewer:** single re-check reader (no fan-out, per the re-check procedure) + verify pass

## What was verified and how

| Check                                 | Method                                                                                                                                                                                         | Result                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finding 1 repro                       | `bash docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh`                                                                                                                       | green at `b25b51c`: 1 passed. Red at `a0c18d3` per review 1                                                                                                                                                                                                                                                                                    |
| Finding 2 and 3 mutations             | `bash docs/reviews/phon-74/repro/mutations.sh`                                                                                                                                                 | finding 2: red (caught); finding 3: red (caught); finding 4: green (missed), expected, since finding 4 was deferred                                                                                                                                                                                                                            |
| Finding 2, old placement              | scratch worktree at HEAD, `forgetMe()` and `channelsChanged()` moved back inside the `try` after `getBirthdate()`, then `pnpm exec jest test/router/birthdate-conflict.test.tsx` in `apps/app` | 1 failed, 3 passed: the new test catches the reload-fails case the finding named, not only a deleted call                                                                                                                                                                                                                                      |
| Finding 1 fallback paths              | read `apps/server/test/birthdate-entry.test.ts`                                                                                                                                                | a failed read on an 18+ entry stays pending and pushes 3 alerts ("keeps an 18+ self-entry pending and still alerts admins when reading Planning Center fails"); a church with no sync connection still answers 200 on an 18+ entry (`:861`, inside the approval 503 test at `:852`)                                                            |
| Lint                                  | `pnpm lint`                                                                                                                                                                                    | exit 0, 334 files                                                                                                                                                                                                                                                                                                                              |
| Typecheck                             | `pnpm typecheck`                                                                                                                                                                               | exit 0, all workspace packages                                                                                                                                                                                                                                                                                                                 |
| Full suite                            | `pnpm test`                                                                                                                                                                                    | exit 0. App: 325 `node --test` + 70 Jest (14 suites). Server: 817 Vitest (42 files) + 16 `node --test`                                                                                                                                                                                                                                         |
| Script suite                          | not run                                                                                                                                                                                        | no fix commit touches `scripts/`                                                                                                                                                                                                                                                                                                               |
| Regression read, finding 1            | diff of `64bad5b` against its parent `e1e457a`                                                                                                                                                 | `writeBirthdate` split into `heldBirthdate` plus the write with no change to the under-18 and approval paths (502 on a failed read or token refresh, 503 with no connection, 409 on a held date). The pending path returns only on `conflict` and falls through on `unavailable` and `write-failed`, as the brief's Approach decision requires |
| Regression read, finding 1 test edits | same diff                                                                                                                                                                                      | `peopleCalls()` `[]` became `people.writes()` `[]` in the two 18+ tests, as the brief's Must preserve asked. Three approval-conflict tests now seed Planning Center with no date and set it after the entry, which is needed because the entry now reads, and each still asserts the approval's read and the 409                               |
| Regression read, finding 2            | `apps/app/src/api/client.ts:140-180`, `apps/app/app/index.tsx:130-175`                                                                                                                         | `forgetMe()` only clears the cached member and `channelsChanged()` makes the channel list call `getMe()` and `getChannels()` again. On an under-13 conflict that refresh may now run where before it did not; a 401 there clears the session through `checked()`, the same outcome the reload already produced                                 |
| Private terms                         | not run                                                                                                                                                                                        | the re-check commits no code; the doc names only the invented fixture people already in the tree                                                                                                                                                                                                                                               |

**Overall:** All three gating findings from review 1 are closed. The 18+ self-entry now reads Planning Center first and gets the age rule for the date it holds, with the failed-read and no-connection fallbacks kept and tested; the client cache refresh now runs on every 409, and its test goes red both when the calls are deleted and when they are moved back behind the reload; the wrong-record and other malformed-read cases now go red when their guards break. No regression found. Findings 4 and 5 from review 1 were deferred and stay open as LOW.

## Approach decisions

Carried forward from review 1 unchanged: one read helper (`heldBirthdate` in `apps/server/src/birthdates.ts:85`) for every path that may write or store a birthdate; a failed read on the 18+ path falls back to the pending request; `planningCenterBirthdate` stays the one parser of a Planning Center date.

## Confirmed Issues

### 1. `heldBirthdate` has no doc comment, and `writeBirthdate` lost its own — LOW [outside re-check]

- **Location:** `apps/server/src/birthdates.ts:85` and `:113`
- **Attribution:** introduced by `64bad5b`, which deleted the doc comment on `writeBirthdate` when it split out the read.
- **Real-world trigger:** none for users. A maintainer reading `heldBirthdate` gets no statement that a held date is stored, the request dropped and sockets closed as a side effect, which the old `writeBirthdate` doc said.

**Recommended fix** — add the old comment back, split between the two: on `heldBirthdate`, "Reads the person from Planning Center with the sync account's token. When Planning Center already holds a birthdate, stores that one, drops any pending request, closes any lost sockets if it makes them under 13, and answers `conflict`; otherwise answers the token for a write."; on `writeBirthdate`, "Writes the birthdate to Planning Center after `heldBirthdate` finds none there, and stores it once Planning Center takes it." Fold it into the deferred comment hygiene batch (review 1 finding 5) rather than a fix round.

### 2. Review 1 findings 4 and 5, deferred — LOW (carried)

- Finding 4 (the photo delete in `recordBirthdate`, `apps/server/src/church-directory.ts:283-285`) is unchanged: `mutations.sh` still prints "finding 4: green (missed)". Its brief in review 1 stands, including the "If Nick wants the guard kept" alternative.
- Finding 5 (comment hygiene): entries 2 and 3 were superseded by finding 1's fix, which rewrote the `enterBirthdate` doc and the README sentence. Entry 1 is still open: `apps/server/src/worker.ts:711-712`, "502 when Planning Center refused the write." → "502 when Planning Center refused the read or the write."

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The pending path ignoring `unavailable` and `write-failed` from `heldBirthdate` — intended by review 1's Approach decision: the 18+ path writes nothing and the approval reads again before any write.
- Extra reads from a repeated 18+ entry — the same date again still reads Planning Center, unpaced. Review 1 dismissed the unpaced read for the paths a person waits on, and the re-check does not reopen it.
- The changed `people.reads()` expectation in the "writes and stores…" test (`['ned', 'oli', 'oli']`) — the extra `oli` read is the entry's own read, which finding 1 adds by design.
- The cache refresh running on an under-13 conflict — see the regression row above; the session ends either way.

## Minor / nits

- The module comment at `apps/server/src/birthdates.ts:9-14` says the person is read "before any write"; it is now also read before an 18+ request goes to the admins. Optional wording fix with the comment batch.

## Test quality

Tests added or modified by the fix commits: 2 new Miniflare tests and 6 modified ones in `birthdate-entry.test.ts`, 1 modified in `age-rules.test.ts`, 1 new router test in `birthdate-conflict.test.tsx`. The new tests go red for the rule they state: finding 1's repro is red at `a0c18d3`, finding 2's test is red both with the calls deleted and with them in their old place, and finding 3's cases are red with the id check deleted. Tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** lint, typecheck and the full suite are green at `b25b51c`.
- **Commit hygiene:** commit this doc as `phon#74 pre-PR review 2`. Run `pnpm check:private --range origin/main..HEAD` before the push, as the repo rule requires.
- **Likely reviewer asks:** why an 18+ entry now reads Planning Center (the issue's "on entry and on approval"), and what the photo delete in `recordBirthdate` is for (review 1 finding 4, still open).

## Verdict

**Ready to open a PR, with follow-ups.** Review 1's three MEDIUM findings are all closed by code and tests, none only by a comment or doc edit, and no fix broke anything. The open items are LOW: review 1 finding 4 (the undeclared photo delete), the last comment hygiene entry from review 1 finding 5, and the missing doc comments on the split read helper. They can land before the PR or as follow-ups.
