# Pre-PR review: phon#63 Trim and speed up the test suite (adversarial)

**Branch:** `phon-63-test-suite-trim` vs `origin/main` (merge-base `24173ea81eb9c35d7e54996bda4d10bf3a6bd19e`, "Merge pull request #62 from nick-vogel/phon-47-glitchtip-crash-reports")
**Reviewed at:** HEAD `e2c0652bfa88c6f8c220a065da056f9470070d45` (phon#63 Address code-review pass 10 findings), clean tree, 102 files total, +2755 / −3120
**Reviewed against:** phon#63 (goal: remove tests "without weakening behavioral coverage or allowing regressions through"), `.claude/rules/testing.md`, `.claude/rules/public-repository.md`, `AGENTS.md`, `docs/merge-rules.md`
**Date:** 2026-12-16
**Reviewer:** Claude Opus 5.5 (effort set by the asking session), adversarial pass

## What was verified and how

Every mutation ran in an APFS clone of the worktree (`cp -cR` into a `mktemp -d` folder, `.git` removed), so no file in the worktree changed. Each mutated file was restored and compared with `cmp` before the next run.

| Check                                                                                                                         | Method                                                                                                                       | Result                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| CI on the branch head runs every suite                                                                                        | `gh run view 49942083934 --json jobs` and its log                                                                            | Setup: all four jobs green; app 323 unit + 57 router tests (12 suites), server 802 tests (42 files), scripts 150 tests (11 files) |
| `pnpm check:private --range origin/main..HEAD`                                                                                | ran it                                                                                                                       | Setup: exit 0                                                                                                                     |
| Em-dash or home path in added lines                                                                                           | `git diff $BASE \| grep '^+' \| grep -E '—\|/Users/[a-z]'`                                                                   | Setup: 0 lines                                                                                                                    |
| 1. Shell quoting lost its unit test (`scripts/lib/shell-quote.test.mjs` deleted)                                              | mutated `shellQuote` to wrap without escaping `'`, ran `pnpm exec vitest run`                                                | Held: `with-env.test.mjs > outerSpawn > quotes an argument so a quote inside it cannot end the shell string` fails                |
| 2. Server tests depend on order now that files share seeded churches, cached answers and unique tokens                        | `vitest run --sequence.shuffle --sequence.seed=1,2,3` in `apps/server`                                                       | Held: 802/802 on each seed                                                                                                        |
| 3. App router tests depend on order now that 32 suites share 8 files through `reset.ts`                                       | `jest --randomize --seed=11` and `--seed=12` in `apps/app`                                                                   | Held: 57/57 on each seed                                                                                                          |
| 4. New `test/unit/pure.test.ts` is wired into `pnpm test` and fails when the code breaks                                      | dropped the IPv4-mapped branch of `callerKey`, ran the package's `node --test 'test/config/*.test.ts' 'test/unit/*.test.ts'` | Held: exit 1, 1 of 15 failing                                                                                                     |
| 5. Script suites leak state under the new `isolate: false`                                                                    | `vitest run --sequence.shuffle --sequence.seed=1..4` at the root                                                             | Held: 150/150 on each seed                                                                                                        |
| 6. Contrast sweep for reaction pills survived the deletion of `reaction-pill-colours.test.ts`                                 | set the chosen pill outline to `border`, ran the app `node --test` suite                                                     | Held: 1 of 323 failing                                                                                                            |
| 7. Stored appearance parsing survived the deletion of `appearance-choices.test.ts`                                            | made `parseAppearanceChoice` case-insensitive                                                                                | Held: 1 of 323 failing                                                                                                            |
| 8. Out-of-range segment fallback survived the same deletion                                                                   | made `appearanceAt` fall back to `light`                                                                                     | Held: 1 of 323 failing                                                                                                            |
| 9. The CI split into `tooling`, `test-app`, `test-server` and an aggregate `check` is valid                                   | `actionlint .github/workflows/ci.yml`                                                                                        | Held: exit 0                                                                                                                      |
| 10. The device-ownership matrix now probes pushes through `pushMessages` and `sendPushes` directly, not the real message path | made only `channel.ts`'s `alert` bypass the registry ownership filter, ran the full server suite                             | Held: 7 failures across `push.test.ts` and `device-ownership.test.ts` ("a move that does not finish")                             |

**Overall:** Ten executed attacks on the trimmed suite, the new shared fixtures, the reset hooks and the CI split all held. Every mutation aimed at behaviour that a deleted or merged test used to guard still fails a remaining test, and shuffled or random order breaks none of the merged files. No proven break.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: shell-quote injection guard, see check 1 (`with-env.test.mjs` `outerSpawn` still pins the `'\''` escape).
- held: server order independence, see check 2 (3 shuffled seeds, 802/802).
- held: app router order independence within merged files, see check 3 (2 random seeds, 57/57).
- held: `node --test` wiring of `apps/server/test/unit/*.test.ts`, see check 4.
- held: root script suite under `isolate: false`, see check 5 (4 shuffled seeds, 150/150).
- held: reaction pill outline contrast, see check 6.
- held: stored appearance choice parsing, see check 7.
- held: appearance segment fallback, see check 8.
- held: CI workflow syntax and job graph, see check 9.
- held: push ownership on the real message path, see check 10.
- cleared: `apps/app/test/router/sign-in-flows.test.tsx:94`, the "not an administrator" connect outcome lost its own test but the screen-reader test still answers `/auth/connect` 403 `not-administrator` and finds its line.
- cleared: `apps/app/test/theme.test.ts:289`, the native header style and stack background wiring from the deleted `header-options.test.ts` is asserted for both modes.
- cleared: `apps/server/src/church-directory.ts:3019`, the unconnected-church loop in `email-sign-in.test.ts` cut from 61 to 21 requests still crosses `EMAIL_LOOKUPS_PER_PERIOD = 20`.
- cleared: `apps/server/src/church-directory.ts:3038`, the unknown-address checks cut from 101 to 5 still prove they do not count as misses: 99 misses plus 5 counted would pass the 100 limit and refuse the right code the test expects to succeed.
- cleared: `apps/server/test/email-sign-in.test.ts`, the deleted "counts each church's wrong codes separately" case lives on in the combined church-wide test, which checks a second church's right code answers 200 while the first is limited.
- cleared: `apps/server/test/quiet-hours.test.ts`, `read-markers.test.ts:336`, `alert-levels.test.ts:192`, the 405 cases were folded into one loop per route with the same methods, each labelled.
- cleared: `apps/server/test/caller-limits.test.ts`, the per-caller key rules moved to `test/unit/pure.test.ts` with the same inputs, and the route tests keep the real binding's 100-request limit plus counting-binding checks for caller isolation, the IPv6 /64 and the no-address key.
- cleared: `apps/app/test/router/bubble-gestures.test.tsx:111-133`, the double-tap windows advance by the same 220, 110 and 1000 ms as the deleted `double-tap.test.tsx`, so no negative-assertion window shrank.
- cleared: `.github/workflows/ci.yml:104`, the aggregate `check` runs on `always()` and fails on any dependency result that is not `success` (skipped and cancelled included), and the `check` jobs that `release.yml:45` and `rollback.yml:54` need are their own jobs, untouched.
- cleared: `apps/app/test/router/crash-reporting.test.tsx`, both privacy tests (no person named, nothing a person wrote) are kept, and the change only wraps them in one `describe` and resets the Sentry client between tests.
- cleared: `apps/server/test/support/church.ts:509`, `imageBytes` now fills only the first 256 bytes, but it keeps the signature and the requested length, so a truncated or resized upload still differs from the original.
- cleared: `apps/app/jest.config.js:19`, the restored `.jest-cache` holds only transform results keyed by file content and transformer config, so a stale cache restore cannot pass a changed test.

## Verdict

No proven break. Nothing here blocks the merge.
