# Pre-PR review: phon#45 release workflow, tag check, smoke check and /health (adversarial)

**Branch:** `phon-45-release-deploy` vs `origin/main` (merge-base `ed9312a37954501a9c51d49ccb6e016e7fd0acdf`)
**Reviewed at:** HEAD `4d7f6ae10fdfee9638d48ad5bc28303ac41ab270` (phon#45 Code review 2: the tag check refuses a main branch git does not know), 13 files, +668 / −8
**Reviewed against:** nick-vogel/phon#45 acceptance criteria, `AGENTS.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-06
**Reviewer:** Claude Sonnet 5.5 (medium), adversarial pass

## What was verified and how

| Check                                        | Method                                                                                                                          | Result                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Setup: root suite on the branch head         | `pnpm exec vitest run`                                                                                                          | held: 9 files, 118 tests pass    |
| Tag check, malformed tags                    | ran `scripts/check-release-tag.mjs` on `.01`, `.0`, year 0000, trailing space and newline, upper-case prefix, a 20-digit number | held: all exit 1                 |
| Tag check, impossible and leap dates         | temp git repo: `2026-02-30` refused, `2028-02-29` accepted                                                                      | held                             |
| Tag check, commit forms                      | temp repo: commit on main, commit off main, a tree SHA, `-x` as the commit, a tag as the main ref                               | held: 0 / 1 / 1 / 2-or-usage / 1 |
| Tag check, missing `origin/main`             | temp repo with no remote                                                                                                        | held: exit 2 naming git's error  |
| Smoke check, `null` JSON body from `/health` | local HTTP server                                                                                                               | held: exit 1, names `null`       |
| Smoke check, redirect from `/health`         | local HTTP server                                                                                                               | held: exit 1                     |
| Smoke check, body that never finishes        | local HTTP server, 500 ms timeout                                                                                               | held: exit 1, "not JSON"         |
| Smoke check, commit in another case          | local HTTP server                                                                                                               | held: exit 1                     |
| Smoke check, `/churches` answers 429         | local HTTP server                                                                                                               | held: exit 1 naming 429          |
| Smoke check, a good origin                   | local HTTP server                                                                                                               | held: exit 0                     |

**Overall:** Ten attacks ran against the branch head and none broke it. The remaining angles were cleared by reading code or could not be run here. No proven break.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: tag check malformed-tag set (`node scripts/check-release-tag.mjs` over eight spellings), all refused.
- held: tag check impossible date and leap day, in a temp git repo.
- held: tag check commit forms, including a tree SHA and an option-shaped value.
- held: tag check with no `origin/main`, exit 2.
- held: smoke check against a `null` body, a redirect, a hung body, an upper-case commit and a 429, all fail with the right sentence.
- cleared: `apps/server/src/worker.ts:79`, `/health` runs before the caller limits, and `/churches` is the only smoke-check route inside `ROUTES_BEFORE_SIGN_IN` (`caller-limits.ts`). Twelve attempts stay far under the limit of 100 a minute.
- cleared: `apps/server/src/health.ts:17`, a version with an empty tag answers `null` through `|| null`, and the Worker test covers the untagged case.
- cleared: `apps/server/src/worker.ts:75`, `refuseOutdatedApp` returns null for a request without the app-version header, so the smoke check is never answered 426.
- cleared: `.github/workflows/release.yml:33`, a pre-release skips `check`, so `deploy` (which needs it) is skipped too.
- not run: `.github/workflows/release.yml:19` `queue: max` under `concurrency`, GitHub's schema cannot be executed here. Check it with `actionlint` or the first real run.
- not run: a release whose tag names an old commit on main, or a re-run of a failed deploy after a newer release, redeploys older code over newer. It needs a live GitHub run, and the README's re-run advice and the "on main" rule are the stated design, not a defect I could prove.
- not run: the Worker `/health` route under the Workers runtime pool. The plain-script angle does not apply to a Workers handler, and the branch's own `apps/server/test/health.test.ts` already passes in the suite above.

## Verdict

No proven break. No merge blocker and no follow-up from this pass. Two items to eyeball on the first real release: the `queue: max` syntax and what a re-run of an old failed deploy does after a newer release.
