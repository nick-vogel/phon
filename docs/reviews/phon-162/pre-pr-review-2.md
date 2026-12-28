# Pre-PR review: phon#162 Remove settled reproductions (adversarial)

**Branch:** `phon-162-settled-repros` vs `origin/main` (merge-base `4cb9cc42de51989a35a7708243623d192b209fbc`, Merge pull request #170 from nick-vogel/phon-163-scripts)  
**Reviewed at:** HEAD `7e17c274ffaff3c28b07fed89ce339f074d22f04` (phon#162 pre-PR review 1: write the empty findings block as the gate tool reads it), clean checkout, 24 files total, +87 / −1924. The diff deletes 22 reproductions, edits the phon-75 Jest configuration and adds the first review record.  
**Reviewed against:** [phon#162](https://github.com/nick-vogel/phon/issues/162), [PR #169](https://github.com/nick-vogel/phon/pull/169), AGENTS.md, testing and public-repository rules  
**Date:** 2026-12-28  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                     | Method                                                                                        | Result                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Checkout                  | Compared the origin, loaded instructions, PR head and target                                  | Phon, matching HEAD, main                              |
| CI                        | Read the checks on #169                                                                       | Four passed, one skipped                               |
| Local checks              | `pnpm lint`, `pnpm typecheck`, `pnpm check:private`                                           | Passed                                                 |
| Project suites            | `pnpm test`, `pnpm test:scripts`                                                              | App 360 and 181, server 961 and 16, scripts 159 passed |
| Removal boundary          | Compared the issue list, expanding whole directories from the base, against all deleted paths | Held                                                   |
| Historical recovery       | Resolved each deleted blob at the base and checked for modified or deleted review records     | Held                                                   |
| Dangling callers          | Searched tracked code, workflows, scripts and remaining harnesses for deleted names and paths | Held                                                   |
| Lost discovery            | Listed the phon-73 and phon-75 Jest selections and checked the deleted Vitest globs           | Held                                                   |
| Broken harness            | Ran the phon-75 Jest configuration in band                                                    | Held, three expected assertion failures                |
| Moved popup               | Piped both phon-13 scripts from the base into the shell against the installed app dependency  | Held                                                   |
| Missing replacement tests | Compared removed cases with the app and server tests cited by the PR and ran both suites      | Held                                                   |
| Wrong replacement test    | Resolved the PR's private-term references to their enclosing tests                            | Broke, finding 1                                       |
| Obsolete branch assertion | Compared the phon-44 condition with the dated branch rule                                     | Cleared                                                |
| Concurrent writes         | Checked the only changed executable file for mutable state and asynchronous work              | Cleared                                                |

**Overall:** The deletion set matches the ticket. The surviving harnesses still select the outstanding cases. Two citations in the PR description lead to the wrong tests.

## Confirmed Issues

BEGIN FINDINGS

### 1 Two private-term references in the PR lead to unrelated tests

severity: LOW
verified: confirmed
where: PR #169, the two private-terms rows, scripts/check-private-terms.test.mjs:261 and :188
evidence: The citation check exited 1 on the live description and 0 on a local copy pointing to lines 236 and 145.
END FINDINGS

**Attribution:** Introduced in the PR's coverage table. At `523efe9` (phon#162 Remove 22 review reproductions whose findings are fixed), lines 261 and 188 started the hyphen and standard-input tests. The base already includes `7ebf034` (phon#163 share the scratch repository and cut repeated script tests), which moved the hyphen test and removed that separate standard-input case. `git show origin/main:scripts/check-private-terms.test.mjs` shows the current locations. `git log --oneline --reverse -S'suppressBlankEmpty' origin/main..HEAD -- scripts/check-private-terms.test.mjs` is empty. The branch leaves the suite unchanged.

**Real-world trigger:** A reviewer follows the table to verify the deletion condition in phon#162.

**Failure mode:** Line 261 now sets up a blank-context test. Line 188 checks whether a changed range joins parts of a term. Line 160 still belongs to the correct test for triple slashes, but the additional reference at 188 does not. The triple-slash fixture at line 137 runs through tree and range checks at lines 160 and 169.

**Recommended fix:** In the PR description, cite the hyphen test at line 236 and the split-term test at line 145 with its triple-slash fixture at line 137. Include short descriptions so the cases remain identifiable when lines move. Drop the obsolete standard-input citation.

**Remediation brief**

- **Design intent:** The PR maps each retired proof to the permanent test that still exercises the finding. Readers need to be able to verify the mapping at the current head.
- **Full surface:** Only the two private-terms rows of #169 need editing. The respective files are `trailing-and-spaced-hyphen.mjs` and `triple-slash-comment.mjs`.
- **Must preserve:** Keep the other mappings, the phon-44 exception, the config explanation and the open phon-74 case. If the description update fails or the suite changes again, read the published rows back and resolve each reference against the latest head before claiming closure.
- **Do not touch:** Leave the tests, old review records and deletion list alone. The proof concerns the table only.
- **Proof:** Run the following from the repository root to replay the reviewed rows. For a live recheck, feed the current PR body on standard input to the same script. The reviewed rows exit 1. Replacing `:261` with `:236` and `:160`, `:188` with `:145` exits 0.

```sh
sh docs/reviews/phon-162/repro/check-pr-citations.sh <<'ROWS'
| private-terms `trailing-and-spaced-hyphen.mjs` | `check-private-terms.test.mjs:261` |
| private-terms `triple-slash-comment.mjs` | `check-private-terms.test.mjs:160`, `:188` |
ROWS
```

## Reviewed and Dismissed

- held: All 22 paths matched exactly. The retained phon-74 mutation script and all other base reproductions outside the list survived.
- held: All 22 old blobs resolved at the merge base. No existing review document changed.
- held: No live caller depended on a removed path. The similar legacy echo filename resolves to a separate retained file.
- held: Jest found one phon-73 case and three phon-75 cases. Each deleted Vitest config covered only tests removed with it.
- held: The three retained phon-75 cases reached their original assertions about the deleted message, thrown send and duplicate echo. No load or discovery error replaced those failures.
- held: The card ended at 742 above the message at 750. Both panel layouts stayed between 476 and 816 inside the safe interval of 62 to 840.
- held: The app and server mappings cover placement, admin returns, child flags, empty and disabled groups, push cancellation, birthdate conflict, delivery and returning roles. The current suites passed. This pass did not repeat the PR author's individual fix reversions.
- cleared: AGENTS.md records a dated observation and allows ticket branches. The old phon-44 check rejected every extra branch.
- cleared: `docs/reviews/phon-75/repro/jest.config.cjs:9` constructs a fixed list at load time. The deleted files and the list edit add no concurrent writer or retry path.

## Verdict

0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW. Finding 1 is a PR description follow-up. No merge blocker.

## Follow-up — 2026-12-28

Finding 1 is fixed in the PR description. The two rows now name lines 236 and 145 and the tests by title, and the check above exits 0 on the published text. Its script, `check-pr-citations.sh`, had no further use and is not kept.
