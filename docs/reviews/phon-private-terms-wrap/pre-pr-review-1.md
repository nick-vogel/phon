# Pre-PR review: phon-private-terms-wrap

**Branch:** `phon-private-terms-wrap` vs `origin/main` (merge-base `5f39c28`, Merge pull request #86 from nick-vogel/phon-security-fixes-2026-12)
**Reviewed at:** HEAD `d33ef13` (Keep blank context lines when the private terms check reads a range) + 0 files with uncommitted changes, 2 files total, +249 / -17
**Reviewed against:** `docs/specs/phon-private-terms-wrap.md` (no GitHub issue by design), commits `71b52de` (Trim the term after word: in the private terms list), `ffce2c4` (Find a private term of two or more words when a wrap parts them), `d33ef13` (Keep blank context lines when the private terms check reads a range), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-23
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Script test suite | `pnpm test:scripts` (`vitest run`) | 11 files (160 tests) pass, including all 36 tests in `scripts/check-private-terms.test.mjs`; slowest test 1.08 s (well under Vitest's 5 s timeout) |
| Lint | `pnpm lint` (`biome check .`) | exit 0, 363 files checked |
| App and server test suites | not run | branch touches only `scripts/check-private-terms.mjs` and `scripts/check-private-terms.test.mjs`; spec directs running only the script suite while this machine is busy |
| Commit metadata and public-repo rules | `git log --format=fuller 5f39c28..HEAD`, em-dash grep on added diff lines | all 3 commits use a GitHub noreply author and committer address, invented test terms only, 0 em-dashes, no private paths or secrets |
| Base-checkout oracle (Phase 4.5) | ran `scripts/check-private-terms.test.mjs` in `mktemp -d` against `git show 5f39c28:scripts/check-private-terms.mjs` (and test 10 against `git show ffce2c4:scripts/check-private-terms.mjs`) | 9 of 10 new test cases fail red on `5f39c28`; the 10th (`keeps a blank line between two words in a range where git is set to print blank context lines empty`) passes on `5f39c28` and fails red on `ffce2c4` (the commit that introduced the bug fixed by `d33ef13`); 0 removal tests, 0 tautology shapes |
| Differential parity (`$BASE` vs HEAD) | harness in `mktemp -d` comparing `5f39c28` and HEAD on 10 unchanged single-line and CLI cases (clean/hit tree, clean/hit/full range, clean/hit stdin, invalid flags, empty range, both flags) | 10/10 matched identically in exit status, stdout, and stderr (tree hit set matched identically) |
| Tree-mode performance benchmark | 5 runs each of `5f39c28` vs HEAD against this working tree with a 50-term invented list (0 matches, `PRIVATE_TERMS_FILE` in `mktemp -d`) | `5f39c28`: 261-285 ms (median 266 ms); HEAD: 218-243 ms (median 230 ms); HEAD is ~14% faster |
| Adversarial probes (merges, CRLF, blank lines, prefixes, `word:`, git config) | probe scripts in `mktemp -d` using invented terms only | clean 2-parent merges (3-word, 5-word, 3-line hyphenated, add+delete), 3-parent octopus merge, dual-deletion merge conflict, evil merge (edited and new file), merge with `context = 0`, merge line starting with `"+ "`, line starting with `"@@ "`, CRLF join + blank context, files with no trailing newline, multi-word `word:` across wraps, and git config overrides (`log.diffMerges`, `diff.noprefix`, `diff.mnemonicPrefix`, `diff.interHunkContext`, `diff.algorithm`, `diff.context`) all behaved as intended; blank lines, whitespace-only lines, and blank blockquote lines stayed clean |
| Worktree state | `git status --porcelain`, `git rev-parse HEAD` | clean at `d33ef13` apart from this review doc |

**Overall:** All three commits meet every requirement and constraint in `docs/specs/phon-private-terms-wrap.md`. Trimming after `word:` and refusing an empty `word:` line with exit 2 work as specified; multi-word and hyphenated terms are caught across whitespace and single line breaks (including CRLF and common quote, list, and comment prefixes) in tree, range, commit-message, and stdin modes; range diffs attribute hunks accurately across added lines, deletion joins, overlapping unchanged copies, and combined merge diffs while keeping blank context lines intact under `diff.suppressBlankEmpty=true`; finding output reveals no more than `origin/main`; and tree mode runs ~14% faster than `origin/main` on this repo. Zero confirmed defects were found. Ready to open a PR as-is.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `scripts/check-private-terms.mjs:83-84` (`SPACE` and `BREAK` regex backtracking) - dismissed: the prefix alternation `(?:>|\\*|-|\\+|#|;|//|\\d+[.)])` uses disjoint leading characters and cannot match whitespace or empty strings, so repetition inside `BREAK` is deterministic and linear rather than subject to catastrophic backtracking.
- `scripts/check-private-terms.mjs:100,135` (`--unified=${context}` window for multi-word and multi-parent clean merges) - dismissed: each `BREAK` matches at most one line break, so a match spans at most `breaks + 1` lines; any pair of edits that can form a term lies within `breaks` lines of each other, which git's dense combined diff (`--cc`) merges into one hunk (verified with 3-word, 5-word, 3-line hyphenated, add+delete, and 3-parent octopus merges).
- `scripts/check-private-terms.mjs:115-123` (`scan` overlap stepping and per-hunk deduplication) - dismissed: on skipped unchanged matches (`at === null`), advancing `pattern.lastIndex` by one code point (1 or 2 UTF-16 code units) finds overlapping matches that extend onto an added or joined line; in tree mode a non-null match already fails the run and reports the starting line; finding text remains `<where><at> holds the term on line <number> of <termsFile>`, matching `origin/main` with no matched text or term leaked.
- `scripts/check-private-terms.mjs:124-128` (`lineOf` counting `\n` only on CR-only files) - dismissed: in tree mode, CR-only files still fail with exit 1 and report `:1`, matching `origin/main`'s `split('\n')` behaviour; in range mode, `lineOf` must count only `\n` so line numbers align 1-to-1 with `hunk`, which is split and joined on `\n`.
- `scripts/check-private-terms.mjs:167-197` (merge diff parsing, `diff.suppressBlankEmpty=true`, and git config overrides) - dismissed: `git -c diff.suppressBlankEmpty=false show` preserves blank context lines in both single-parent and combined merge diffs; `width = @count - 1` handles 2-parent and 3-parent merges; `width === 0` guards `+++ ` header parsing against added lines starting with `"++ "` or `"+ "`; and testing `log.diffMerges` (`off`, `none`, `first-parent`, `separate`, `combined`, `dense-combined`, `remerge`), `diff.noprefix`, `diff.mnemonicPrefix`, `diff.interHunkContext`, `diff.algorithm`, and `diff.context` showed all still detect the merge-joined term.
- `scripts/check-private-terms.mjs:94-97` (terms ending in `-` or containing a lone `-` word, and merge conflicts next to an unchanged term from `main`) - dismissed: explicitly documented in `docs/specs/phon-private-terms-wrap.md` as intentional safe-side false alarms.
- `scripts/check-private-terms.mjs:8-15,82-84,99,109-110,131-134,167-169` (comments and top-of-file usage note) - dismissed: all added comments explain external formats, git protocol quirks, or non-obvious invariants (load-bearing per `comments-must-be-load-bearing`), and the brief usage summary on line 8 matches `.claude/rules/public-repository.md:18`.
- `scripts/check-private-terms.test.mjs:243-260` (`keeps a blank line between two words in a range where git is set to print blank context lines empty` passing on `5f39c28`) - dismissed: `git log -S` confirms it was added in `d33ef13` as the regression test for the bug introduced in `ffce2c4`, and running it against `ffce2c4` fails red as expected.
- `CLAUDE.md` alongside `AGENTS.md` at repo root - dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `scripts/check-private-terms.test.mjs:180-189`: the `--stdin` split-term test calls `await scratch()` (which runs `git init` and an initial commit) even though `--stdin` never invokes git; it already finishes in ~1.1 s under load (well inside Vitest's 5 s timeout), so no change is required.

## Test quality

Tests added: 10 (1 `it` for trimmed `word:`, 3 `it.for` cases for empty `word:`, 6 `it` cases for split terms, range attribution, overlapping unchanged copies, merge conflict joins, and `diff.suppressBlankEmpty=true`) · green against `$BASE` (assert nothing new): 1 (`keeps a blank line between two words in a range where git is set to print blank context lines empty`), kept per `tautology-audit.md` because it was added by `d33ef13` to guard against the bug introduced in `ffce2c4` and fails red against `ffce2c4` · removal tests: 0 · tautology shapes found: 0.

## Before opening the PR

- **CI readiness:** `pnpm test:scripts` (160/160 tests, including all 36 in `scripts/check-private-terms.test.mjs`) and `pnpm lint` (363 files) pass cleanly on `d33ef13`.
- **Commit hygiene:** working tree is clean on `d33ef13` with 3 focused commits (`71b52de`, `ffce2c4`, `d33ef13`); all commits use a GitHub noreply address. Commit this review doc if keeping it on the branch (`phon-private-terms-wrap pre-PR review 1`), or leave it untracked per gate flow.
- **Likely reviewer asks:** confirm the intentional safe-side false alarms listed in the spec (`foo-` trailing hyphen, lone `-` word, and conflict resolution next to a split term kept verbatim from `main`) match expectations.

## Verdict

**Ready to open a PR as-is.** Zero CRITICAL, HIGH, MEDIUM, or LOW confirmed findings; all requirements, constraints, parity checks, performance checks, and red-on-base/parent test audits pass.
