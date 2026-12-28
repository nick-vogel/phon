# Pre-PR review: phon#162 Remove settled review reproductions

**Branch:** `phon-162-settled-repros` vs `origin/main` (merge-base `4cb9cc4`, Merge pull request #170 from nick-vogel/phon-163-scripts)
**Reviewed at:** HEAD `8ac73d8efef8eab3aad14d575c60e52a12be7b4b` (Merge remote-tracking branch 'origin/main' into phon-162-settled-repros), 0 uncommitted files, 0 untracked files, 23 files total, +0 / −1,924
**Reviewed against:** [phon#162](https://github.com/nick-vogel/phon/issues/162), `AGENTS.md`, `CLAUDE.md`, the global review rules, `public-repository` and `testing`. Fresh review. No earlier review or separate plan for this ticket.
**Date:** 2026-12-28
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check           | Method                                                                                                                                                                               | Result                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope           | Compared the issue's file list, expanding the three whole folders at the merge base, with `git diff --name-status 4cb9cc4`. Checked disk and read each deleted file with `git show`. | All 22 matched, all recoverable. The only other change removes two paths from the phon-75 Jest config. All existing review prose and the phon-74 mutation script remain intact. |
| Coverage        | Compared the old assertions with the running suite cases below. Read the three deleted configurations and searched for callers outside the review records.                           | 18 proofs have matching regression cases, three configurations collected only removed tests, and #162 exempts one obsolete branch check. No active external caller found.       |
| Original proofs | Ran temporary copies of both phon-13 scripts, the phon-73 queued registration shell script and both private term scripts against this checkout.                                      | All five passed. The card ended at 742 before the message at 750. Both panel sizes stayed inside the safe area.                                                                 |
| Retained tests  | Ran `pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-75/repro/jest.config.cjs --listTests --runInBand` and the same check for phon-73.                            | Discovered the three remaining phon-75 tests and the one remaining phon-73 test. Checked discovery only for these open findings.                                                |
| Lint and types  | `pnpm lint`, `pnpm typecheck`                                                                                                                                                        | Passed for 430 files and all three workspace packages respectively.                                                                                                             |
| App and server  | `pnpm test`                                                                                                                                                                          | Passed. App ran 360 Node tests and 181 router tests. Server ran 961 Vitest tests and 16 Node tests. Jest forced a worker to exit after the run.                                 |
| Worker exit     | `pnpm --filter @phon/app exec jest --runInBand --detectOpenHandles`                                                                                                                  | All 181 passed again. Four timer handles traced to the unchanged `apps/app/test/router/crash-reporting.test.tsx:1,54`. The rerun exited 0.                                      |
| Tooling         | `pnpm test:scripts`                                                                                                                                                                  | 159 passed across 11 files.                                                                                                                                                     |
| Public history  | `git diff --check 4cb9cc4`, `pnpm check:private`, `pnpm check:private --range origin/main..HEAD`                                                                                     | Passed.                                                                                                                                                                         |
| Test audit      | Reviewed deletions and the remaining Jest selection against `tests-can-go-red` and `whole-surface-of-a-change`.                                                                      | No test added or rewritten. No production module changed. No base checkout or differential run required.                                                                        |

**Overall:** The branch removes precisely the settled reproductions in #162 and keeps the open ones. Include the coverage map below in the PR so each removal can be checked against a current test.

## Coverage for the PR

Paths in the first column are relative to `docs/reviews/`, with each file in its ticket's `repro/` directory. App files are in `apps/app/test/router/`, server files in `apps/server/test/`. The line numbers identify the tests at the reviewed head.

| Ticket and removed file                                    | Test that holds the finding                                                                                                                                                                  |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| phon-13 • `follow-card-over-message.sh`                    | App `reaction-bar-placement.test.tsx:203,329` checks the new bar and card placement after the keyboard leaves and the card clearing a message that drops near the bottom.                    |
| phon-13 • `follow-panel-off-screen.sh`                     | App `reaction-bar-placement.test.tsx:230` opens the expanded emoji panel after the move and checks both edges.                                                                               |
| phon-44 • `origin-holds-only-main.sh`                      | Explicit exception in #162. The branch-flow paragraph in `AGENTS.md` already distinguishes a ticket branch from an epic branch. Counting every other head would reject ordinary ticket work. |
| phon-67 • `adv1-stale-profile-on-admin-return.test.ts`     | Server `connect.test.ts:860` checks a returning admin at 15 and with no birthdate. Neither inherits an adult profile, photo or private channel access.                                       |
| phon-67 • `f1-child-flag-role-holder.test.ts`              | Server `roster-sync.test.ts:1007,1026` removes an admin marked as a child despite an adult birthdate and a chat admin marked as a child with no birthdate.                                   |
| phon-67 • `vitest.config.ts`                               | Collected only the two files above. Their coverage runs in the server suite.                                                                                                                 |
| phon-68 • `a1-group-type-hold-wiped.test.ts`               | Server `small-group-sync.test.ts:742,758` keeps one Group type held when another is disabled, deleted, switched off mid-sync or toggled before a sync.                                       |
| phon-68 • `a2-turned-off-group-type-held.test.ts`          | Server `small-group-sync.test.ts:718,742` exercises “turned off, with no Group types at all” and checks membership, channel lists and socket closure.                                        |
| phon-68 • `f1-small-groups-empty.test.ts`                  | Server `small-group-sync.test.ts:617` keeps members, channels and the live socket on empty Group reads, with and without Services.                                                           |
| phon-68 • `f2-under-13-only-services.test.ts`              | Server `roster-sync.test.ts:1247,1256` holds the previous roster when only someone under 13 appears on teams.                                                                                |
| phon-68 • `vitest.config.ts`                               | Collected only the four files above. Their coverage runs in the two server files above.                                                                                                      |
| phon-73 • `a1-stop-cancels-in-flight-and-queued.test.tsx`  | App `push-registration.test.tsx:296,313,342` covers a rejected session, a late reply after switching sessions and a stop during the permission prompt.                                       |
| phon-73 • `stop-cancels-queued-registration.sh`            | App `push-registration.test.tsx:296,313` checks the queued event and a registration still in flight when the session ends.                                                                   |
| phon-74 • `pending-entry-reads-planning-center.sh`         | Server `birthdate-entry.test.ts:702` checks the People reads, 409 response, age decision and empty request list for adult self-entry.                                                        |
| phon-75 • `me-after-echo.test.tsx`                         | App `channel-send-delivery.test.tsx:276` settles an echo that arrived before the member read.                                                                                                |
| phon-75 • `send-error-banner-persists.test.tsx`            | App `channel-send-delivery.test.tsx:155` clears the notice after Send again succeeds.                                                                                                        |
| phon-75 • `updated-frame-strips-client-id.test.tsx`        | App `channel-send-delivery.test.tsx:304` settles an echo followed by a pin before the member read.                                                                                           |
| phon-76 • `adv1-legacy-departed-role-resurrection.test.ts` | Server `roster-sync.test.ts:876` seeds both legacy roles and checks that returning members lack oversight and private channel access.                                                        |
| phon-76 • `f1-departed-role-resurrection.test.ts`          | Server `roster-sync.test.ts:818,853` checks that a departing admin and chat admin return to a team as members.                                                                               |
| phon-76 • `vitest.config.ts`                               | Collected only the two files above. Both have cases in the server roster suite.                                                                                                              |
| phon-private-terms-wrap • `trailing-and-spaced-hyphen.mjs` | `scripts/check-private-terms.test.mjs:236` checks range attribution and single versus blank line breaks around hyphens.                                                                      |
| phon-private-terms-wrap • `triple-slash-comment.mjs`       | `scripts/check-private-terms.test.mjs:137,145` includes the triple-slash fixture in tree and range checks. The original script also checks standard input.                                   |

## Confirmed Issues

None. Zero critical, high, medium or low findings.

## Needs Further Investigation

None for this change.

## Reviewed and Dismissed

- The deleted `me-after-echo.test.tsx` had no entry in the phon-75 config at the merge base. The similarly named legacy-server case is a separate open finding and is still discovered.
- Historical review commands refer to removed files by design. The merge base retains the original paths, and #162 explicitly preserves those records.
- The triple-slash fixture exercises the shared pattern through tree and range reads. Standard input calls the same scanner in `scripts/check-private-terms.mjs:270-295`, and the original three-mode proof passed.
- Both instruction files exist at the root. `CLAUDE.md` contains only `@AGENTS.md`, as it did at the merge base.
- The worker warning arose in the regular app suite. Its config selects only router tests. The four handles in the diagnostic run belong to an unchanged test outside the reproduction directories.

## Minor / nits

None.

## Test quality

The branch adds no tests. The new-test audit was skipped. The coverage map identifies the existing assertions that protect each finding. The review did not revert historical fixes or rerun every archived harness.

## Before opening the PR

- **CI readiness:** Lint, type checks, all project suites and both privacy checks passed locally.
- **Commit hygiene:** The checkout was clean before this report. Keep scratch copies out of the branch.
- **PR description:** Include the per-file mapping above and the phon-44 exception. Keep `docs/reviews/phon-74/repro/mutations.sh` for open finding 4.

## Verdict

Ready to open a PR as-is. No fixes or follow-up tickets required for this branch.
