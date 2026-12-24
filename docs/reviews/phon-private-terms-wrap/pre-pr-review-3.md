# Pre-PR review: phon-private-terms-wrap Wrap-aware private terms check (adversarial)

**Branch:** `phon-private-terms-wrap` vs `origin/main` (merge-base `5f39c289c5b4ee81723b1adbcf5a168755a8d4f8`, "Merge pull request #86 from nick-vogel/phon-security-fixes-2026-12")
**Reviewed at:** HEAD `cb884829fed42c7c39a17949c99377ca044299b0` ("phon-private-terms-wrap pre-PR review 2: closure table"), 8 files total vs merge-base (+853 / -18, working tree clean); 2 files changed across the fix commits (`475b95f..d13892a`, +42 / -5)
**Re-checking:** `docs/reviews/phon-private-terms-wrap/pre-pr-review-2.md` (added at `475b95f610d471e29f61ee00d5185d2dad2e215a`, "phon-private-terms-wrap pre-PR review 2")
**Scope (fix commits):** `a97de724360a29279ebe94d6764ab3c8c7df08ef` ("phon-private-terms-wrap pre-PR review 2 finding 1: let a break follow only a hyphen inside a word") and `d13892a719781d04f799e55ba2d8b24d57317c6b` ("phon-private-terms-wrap pre-PR review 2 finding 2: read a run of slashes as one comment prefix")
**Date:** 2026-12-23
**Reviewer:** Gemini Neon (high), adversarial pass (re-check)

## Prior-review closure

- **Fully fixed (2 of 4):** Finding 1 (MEDIUM, `a97de72`) and Finding 2 (MEDIUM, `d13892a`). Both match the fix commit list from `git log --reverse 475b95f..HEAD --grep "pre-PR review 2 finding"` and the closure table in `pre-pr-review-2.md`.
- **Partially fixed (0 of 4):** None.
- **Untouched / deferred (2 of 4):** Finding 3 (LOW, combined-diff merge parent columns) and Finding 4 (LOW, CR-only line numbers), both marked deferred in `pre-pr-review-2.md`.

## What was verified and how

| Check                                                                                          | Method                                                                                                                                              | Result                                                                                                                                            |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script test suite (setup)                                                                      | `pnpm test:scripts`                                                                                                                                 | Passed: 11 files (162 tests), including all 38 tests in `scripts/check-private-terms.test.mjs`                                                    |
| Typecheck (setup)                                                                              | `pnpm typecheck`                                                                                                                                    | Passed across `@phon/api-types`, `@phon/app`, `@phon/server`                                                                                      |
| Lint (setup)                                                                                   | `pnpm lint` (`biome check .`)                                                                                                                       | Passed: 369 files checked, 0 errors                                                                                                               |
| Private terms range check (setup)                                                              | `pnpm check:private --range origin/main..HEAD`                                                                                                      | Passed: exit 0                                                                                                                                    |
| Finding 1 closure: preserved repro and regression test                                         | `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs` and `vitest run` targeted test from `a97de72`                      | Held: repro exits 0 on HEAD; regression test passes                                                                                               |
| Finding 1 closure: extended triggers (delete/quote/comment below trailing hyphen, blank lines) | Executed `a97de72^` (`git show` in `mktemp -d`) vs HEAD on `retired-`, `word:acme-`, `Example retired-`, `Example - Fellowship`, and `Alpha- Beta`  | Held: `a97de72^` exited 1 on all false-positive cases; HEAD exited 0 while still catching real additions and single-break wraps (including range) |
| Finding 1 regression: internal, consecutive, leading, and metacharacter hyphens                | Executed `a97de72^` vs HEAD in `mktemp -d` on `retired-host-01`, `foo--bar`, `-leading`, `foo--`, `foo-.bar`, `foo-(bar)`, `Example retired-host-`  | Held: HEAD matches `a97de72^` across all stdin wraps and single-term `--range` context completions                                                |
| Finding 2 closure: preserved repro and regression tests                                        | `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs` and `vitest run` targeted tests (`triple.ts` in `SPLIT`, slash run test) | Held: repro exits 0 on HEAD; all 3 `SPLIT` modes (tree, `--range`, `--stdin`) and slash linear-time/single-slash test pass                        |
| Finding 2 closure and regression: slash runs, mixed prefixes, single slash, ReDoS              | Executed `d13892a^` (`git show` in `mktemp -d`) vs HEAD on `//` through `/////`, no-space `///`, mixed `/// >` / `> ///`, `/`, 50k `/`, 5k `/// `   | Held: HEAD catches all 2+ slash runs, rejects single `/`, finishes 50k `/` in 57 ms and 5k `/// ` in 61 ms; `//` and `////` match `d13892a^`      |
| Finding 2 regression: terms whose second word begins with `/`                                  | Executed `d13892a^` vs HEAD in `mktemp -d` on `Example /Fellowship` and `Example //Fellowship` across `/`, `// `, `/// `, and spaceless `///`       | Cleared: `/`, `// `, and `/// ` all hold (HEAD also fixes `/// /Fellowship`); spaceless `///Fellowship` is now parsed as a `///` comment prefix   |

**Overall:** Both MEDIUM merge blockers from `pre-pr-review-2.md` are closed and proved by execution. Neither fix commit (`a97de72` nor `d13892a`) introduces a regression against its parent commit, and `pnpm test:scripts`, `pnpm typecheck`, `pnpm lint`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Finding 1 closure (`a97de72`): preserved repro `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs` exits 0 on HEAD, the added regression test passes, and extended parent-vs-HEAD checks (`a97de72^` vs HEAD) confirm trailing-hyphen terms no longer blame commits editing or deleting lines beneath them (including indented, quoted, and commented lines) and spaced-hyphen terms no longer match across LF/CRLF blank lines while still catching single-break wraps and real additions.
- held: Finding 1 regression check (`a97de72^` vs HEAD): `/-(?!$)/g` on `escapeRegExp(each)` and `/-(?!\s|$)/g` on `term` agree on all tested hyphen positions; internal (`retired-host-01`), consecutive (`foo--bar`), leading (`-leading`), double-trailing (`foo--`), metacharacter-followed (`foo-.bar`, `foo-(bar)`), and mixed (`Example retired-host-`) wraps produce identical exit 1 results on HEAD and `a97de72^` in both `--stdin` and isolated single-term `--range` context checks.
- held: Finding 2 closure (`d13892a`): preserved repro `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs` exits 0 on HEAD, the `triple.ts` row in `SPLIT` passes in tree, `--range`, and `--stdin` tests, and parent-vs-HEAD checks confirm `///`, `/////`, spaceless `///`, and mixed `> ///` / `/// >` / `/// //` prefixes are caught while single `/` stays rejected and 50,000 slashes (57 ms) plus 5,000 `/// ` repeats (61 ms) stay linear.
- held: Finding 2 regression check (`d13892a^` vs HEAD): `//`, `////`, and all other prefix kinds in `SPLIT` (`>`, `*`, `-`, `+`, `#`, `;`, `1.`, `2)`) behave identically on HEAD and `d13892a^`.
- cleared: `scripts/check-private-terms.mjs:84` terms whose second word starts with `/` (`Example /Fellowship` or `Example //Fellowship`): plain `\n/Fellowship`, `// /Fellowship`, `// //Fellowship`, `/// /Fellowship`, and `/// //Fellowship` all match on HEAD (the `///` spaced forms were missed on `d13892a^` and now match). Spaceless `Example\n///Fellowship` stopped matching `Example /Fellowship` only because `d13892a^` failed to parse `///` as one triple-slash comment prefix and left the third `/` behind; consuming the whole `///` run as one comment prefix is the intended design of `d13892a`.

## Verdict

No proven break. Both MEDIUM findings from `pre-pr-review-2.md` (findings 1 and 2) are closed with no regressions introduced by `a97de72` or `d13892a`; the two LOW findings from `pre-pr-review-2.md` (findings 3 and 4) remain deferred follow-ups.
