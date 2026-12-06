# Pre-PR review: phon#44 Test the merged tree, and name the per-ticket flow (adversarial)

**Branch:** `phon-44-strict-mode-per-ticket-flow` vs `origin/main` (merge-base `bb35eb19efa60d6cf2bbe4aa9202c8c611a5acc3`, "Merge pull request #52 from nick-vogel/phon-51-cap-test-workers")
**Reviewed at:** HEAD `8553c700bedab3343183cf030c98364545ee0bc5` (phon#44 Code review 2: name which epics run the per-ticket flow, and say GitHub blocks a merge behind main), 3 files total, +40 / −8
**Reviewed against:** phon#44 (title, acceptance criteria), `.claude/rules/public-repository.md`
**Date:** 2026-12-05
**Reviewer:** Claude Sonnet 5.5 (medium), adversarial pass

## What was verified and how

| Check                                                                            | Method                                                                                               | Result                                                                                                                    |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Ruleset has strict mode on, as merge-rules.md says                               | `gh api repos/nick-vogel/phon/rulesets/28264247`                                                     | Held: `strict_required_status_checks_policy: true`, required check `Lint, type check and test`, merge method `merge` only |
| CI skips a push to `main`                                                        | read `.github/workflows/ci.yml` `on.push.branches-ignore: [main]`                                    | Held                                                                                                                      |
| Required check name exists in CI                                                 | `grep name: ci.yml`                                                                                  | Held: job `Lint, type check and test`                                                                                     |
| "Merge commit holds the same tree the PR's check passed" when head contains main | scratch repo: update PR branch with main, `--no-ff` merge, compare trees                             | Held: both trees `2c03282b…`                                                                                              |
| Push run standing down on a PR branch leaves the PR check as the one that counts | read `open-pr` and `check` jobs                                                                      | Held: the PR run tests the merge ref, and a failed lookup runs the check anyway                                           |
| `README` "Flags", `apps/server/src/flags.ts` registry holds only `ops`           | read both                                                                                            | Held                                                                                                                      |
| `~/.claude/docs/worktrees.md` has "The per-ticket flow (trial)"                  | `grep -n`                                                                                            | Held (line 85)                                                                                                            |
| phon#53 exists and has a "Release Strategy" section                              | `gh issue view 53`                                                                                   | Held                                                                                                                      |
| Archive branches share no history with `main`                                    | `git merge-base origin/main archive/*`                                                               | Held: no common history for all four archive refs                                                                         |
| `pnpm check:private --range origin/main..HEAD` and `--stdin`                     | ran both                                                                                             | Held: exit 0 (no private-terms list is present here beyond the note, so this is the floor only)                           |
| Em-dash or home path in added lines                                              | `git diff` grep for `—` and `/Users/`                                                                | Held: none                                                                                                                |
| AGENTS.md: "On 2026-12-05 `origin` holds only `main`"                            | `repro/origin-holds-only-main.sh`                                                                    | **Break**, finding 1                                                                                                      |
| `git ls-remote --heads origin 'phon-<epic>-*'` glob over-matching                | ran `'phon-44-*'` and `'phon-4-*'`                                                                   | Held: 1 and 0 matches, so `phon-4-*` does not catch `phon-44-*`                                                           |
| Two PRs racing a merge under strict mode                                         | not run: needs a second live PR against the real ruleset, and the ruleset write is outside this pass | Not run                                                                                                                   |

**Overall:** The ruleset, CI and merge-rules claims all hold against their sources, and the tree-equality argument for skipping the push run holds in a scratch repo. One sentence in AGENTS.md is false as written the moment the PR branch is pushed. Nothing blocks the merge.

## Confirmed Issues

### 1. AGENTS.md says `origin` holds only `main`, and it already holds the PR's own branch — LOW

- **Location:** `AGENTS.md:15`
- **Attribution:** Introduced. `git show bb35eb1:AGENTS.md` does not exist, and `git log --oneline --reverse -S'holds only' bb35eb1..HEAD` shows the sentence arrives in this branch's `6bc949e` ("phon#44 Code review 1…").
- **Real-world trigger:** Any reader checking the sentence with `git ls-remote --heads origin`, which is the command the same paragraph tells them to run. While any ticket PR is open, `origin` holds that ticket's branch, so the sentence is false for the whole life of the per-ticket flow it describes.
  **Evidence** — `AGENTS.md:15`: "On 2026-12-05 `origin` holds only `main`, so no epic is in flight."
  **Failure mode** — `git ls-remote --heads origin` prints `refs/heads/main` and `refs/heads/phon-44-strict-mode-per-ticket-flow`. The conclusion (no epic in flight) is still right, because the epic test is the `phon-<epic number>-*` glob, but the stated premise contradicts the evidence a reader gets, and the rule's own test is the glob, not "only main". Cap: LOW, because the wrong sentence does not change what anyone does.
  **Recommended fix** — in `AGENTS.md`, replace "On 2026-12-05 `origin` holds only `main`, so no epic is in flight." with "On 2026-12-05 `origin` holds no epic branch, only `main` and a ticket's own branch, so no epic is in flight."
  **Remediation brief**
- **Design intent:** An epic is in flight exactly when a `phon-<epic number>-*` head is on `origin`. Ticket branches are named `phon-<ticket number>-*` and never match an epic's glob, so they do not count.
- **Full surface:** `AGENTS.md:15` only. `git grep -n "holds only" -- AGENTS.md docs` shows no other copy.
- **Must preserve:** the `git ls-remote --heads origin 'phon-<epic number>-*'` test, the date, and the archive sentence that follows. `pnpm check:private --range origin/main..HEAD` must still pass.
- **Do not touch:** the strict-mode reasoning in `docs/merge-rules.md`, dismissed below as holding.
- **Proof:** `sh docs/reviews/phon-44/repro/origin-holds-only-main.sh` exits 1 now because `origin` holds the ticket branch. It tests the old premise, so after the fix it stays red by design: the proof of the fix is `git grep -n "holds only" -- AGENTS.md` printing nothing, and `git ls-remote --heads origin 'phon-*-*'` listing no epic number.

## Reviewed and Dismissed

- Strict mode claim in `docs/merge-rules.md` — the live ruleset read back `strict_required_status_checks_policy: true`.
- "Merged tree is a tested tree" — scratch repo showed the `--no-ff` merge tree equals the PR head tree when the head contains `main`.
- Push run standing down hides the check — it stands down only when an open PR exists, and then the pull_request run tests the merge ref.
- `ls-remote` glob catching the wrong epic — `phon-4-*` does not match `phon-44-*`.
- Private material in the added lines — `check:private` passed, and the grep found no em-dash and no home path (`~/.claude/docs/worktrees.md` is written with `~/`).
- `CLAUDE.md` containing only `@AGENTS.md` — matches AC 4 and the sibling repos' pattern.
- Two PRs racing under strict mode — not run, needs a second live PR and the real ruleset.

## Verdict

One proven break: 1 LOW (a follow-up, not a merge blocker). No MEDIUM or higher. The acceptance criteria hold except for the PR-body items (the ruleset readback quote and `check:private --stdin` on the real title and body), which only exist once the PR is opened.
