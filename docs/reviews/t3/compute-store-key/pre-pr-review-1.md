# Pre-PR review of t3/compute-store-key, shared package transforms in scratch trees

**Branch:** `t3/compute-store-key` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, "Merge pull request #235 from nick-vogel/t3/history-evals-harness")  
**Reviewed at:** HEAD `86dde91b08c9c8b54d51e0d1e34649ff663bd9c8` ("Share compiled packages with scratch trees too"), 3 files, +83 / -10. Clean at review time, 0 uncommitted changes, 0 untracked files.  
**Reviewed against:** `docs/reviews/t3/compute-store-key/brief.md` (no issue), the repository rules, and the store decisions in the first three reviews of phon#192.  
**Date:** 2026-12-31  
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                   | Method                                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and provenance    | Checked both remotes and instruction files, local merge-base, commit types, diff, status, `git diff --check` and `pnpm check:private --range origin/main..HEAD`.                                                                                | Passed. The sole commit changes the wrapper, its unit suite and the brief.                                                                                                                                                                                              |
| Local checks            | Node v26.3.0, pnpm 10.13.1. Ran `pnpm --dir apps/app typecheck`, Biome on both changed code files, and `node --test apps/app/test/shared-transforms.test.ts`.                                                                                   | Passed both app type checks, lint and 49/49 tests.                                                                                                                                                                                                                      |
| Base and mutation       | Ran the current test file beside the merge-base wrapper extracted with `git show` in a temporary directory. Then removed only the lookahead in a temporary copy of the branch wrapper.                                                          | Base passed 48/49. The scratch case failed at line 146 on an unexpected compile. The hyphen case passed on base and failed on the mutation.                                                                                                                             |
| Populate the store      | In the app, ran `PHON_JEST_STORE=verify pnpm exec jest --runInBand` with a temporary home and empty Jest cache.                                                                                                                                 | 30/30 suites and 288/288 tests passed. One store folder held 2,481 entries and 7 compiler lists.                                                                                                                                                                        |
| First scratch run       | Extracted the app and workspace package files into a temporary directory and used the repository's `workspaceFolders` and `borrowPackages` helpers. With a fresh Jest cache, traced store reads and Babel calls through the pnpm Jest launcher. | 30/30 suites and 288/288 tests passed. All 2,481 distinct entries read, 0 installed files compiled, 146 local files compiled. The sorted store file list was identical and there was still one folder.                                                                  |
| Compare warm hits       | Ran the entire scratch router suite again with `PHON_JEST_STORE=verify` over the populated store and warm Jest cache.                                                                                                                           | 30/30 suites and 288/288 tests passed.                                                                                                                                                                                                                                  |
| Harness limits          | Used the package-linking portion of the scratch script in isolation to avoid its clone and fetch. An initial direct invocation of the Jest JS file missed the runtime helper supplied through the pnpm launcher.                                | That invocation ran 0 tests. Retried with the repository launcher and a fresh cache as recorded above. No full base checkout, remote fetch, extra worktree or unrelated server suite.                                                                                   |
| Differential check      | Imported base and branch wrappers in one process and compared serialized outputs and compile counts across two roots.                                                                                                                           | Identical in 15 cases. One compile each for ordinary reuse and suffixes `-2`, `.other`, `test`. Two each for local files, app-specific source, changed lock, source, options or caller, off, verify, no-cache, coverage and instrument. Three divergences in finding 1. |
| CI and file eligibility | Compared the config's transforms with the preset under `CI=1`, checked the only wrapper registration and traced the package filter.                                                                                                             | Equal. The app and workspace files bypassed the store on the measured run.                                                                                                                                                                                              |
| Sibling path            | Ran `node docs/reviews/t3/compute-store-key/repro/siblings.cjs` against the branch and repeated with the extracted base wrapper.                                                                                                                | Base exited 0. Branch exited 1 on the first line of compiled code after a confirmed hit.                                                                                                                                                                                |

**Overall:** The first scratch run reused the entire measured store and the warm comparison passed. A separate real Babel probe found an exception to the brief's path rule for a package that contains an absolute path to a similarly named folder. This is a LOW follow-up.

## Approach decisions

- Keep the Expo preset, native Jest keys, compiler checks and eligibility rules from phon#192. Limit path translation to the shared store.
- In `portable`, recognize the end of a path from its enclosing value or a directory separator. Follow the existing descendant handling and preserve the branch's support for a whole root value.

## Confirmed Issues

### 1. A cache hit can rename a sibling folder in compiled code — LOW

- **Location:** `apps/app/test/router/shared-transforms.js:53-64`, especially line 59, and `apps/app/test/shared-transforms.test.ts:154-163`.
- **Attribution:** Introduced. `git show 6d2423a:apps/app/test/router/shared-transforms.js` lines 49-57 required a slash after the folder. `git log --oneline --reverse -S'RegExp.escape(folder)' 6d2423a..HEAD` identifies `86dde91` ("Share compiled packages with scratch trees too"). The same probe passes on the base.
- **Real-world trigger:** Two local checkouts would need to load identical installed source containing an absolute sibling path such as `one copy/index.js` beside checkout `one`. The probe supplies that source. No affected dependency was observed in the router run. LOW for a manufactured package input. Reassess if an installed file in a normal router run shows this difference against a fresh compile.

**Evidence**

```js
.map(([mark, folder]) => [mark, folder, new RegExp(`${RegExp.escape(folder)}(?![\\w.-])`, 'g')])
```

**Failure mode**

The matcher treats a space, plus sign or `é` as the end of the root even when the folder name continues. All three cases changed output in the differential check. The preserved probe creates a real sibling file and uses the installed Babel transformer. After one compile across two checkouts, the hit exports a path ending in `two copy/index.js`. A fresh compile in the same receiving checkout exports `one copy/index.js`. The original file is still under `one copy`.

**Recommended fix**

Match a root only as a complete path value or before a slash. Account for both JSON string boundaries and quoted paths inside serialized code. Keep the current longest-first ordering and literal replacement on read. Exercise a bare root and sibling paths together so a fix that reverts to slash-only matching also fails.

**Remediation brief**

- **Design intent:** The store shares a package's output after translating checkout-specific paths. A consuming tree can borrow its packages from another root. Only those two roots and their descendants should move. A sibling path must survive in code and source maps.
- **Full surface:** Change `apps/app/test/router/shared-transforms.js:53-64` and extend `apps/app/test/shared-transforms.test.ts:129-163`. Check the same packing rule at options line 103, cwd line 314, serialized code and maps lines 237-248 and 331-338, and the inverse at lines 369-370. Registration is in `apps/app/jest.config.js:14-22`.
- **Must preserve:** Keep the bare app path in both Babel options and quoted output portable, including the separated package root. Keep slash descendants, literal dollar signs, the existing hyphen case, inline maps, verification failures and the no-recompile assertion. Include a sibling with a space, `+` and a non-ASCII letter in the two-checkout test. Compare the hit with a fresh compile and confirm it was a hit.
- **Do not touch:** Keep the CI bypass, cache-key delegation and package eligibility described below. Neither disabling reuse nor modifying the preset fixes path translation.
- **Proof:** From the repository root run `node docs/reviews/t3/compute-store-key/repro/siblings.cjs`. It must go from exit 1 to 0 with one compile before the fresh comparison. Then run `node --test apps/app/test/shared-transforms.test.ts` and `PHON_JEST_STORE=verify pnpm --dir apps/app exec jest --runInBand`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The root `CLAUDE.md` contains only `@AGENTS.md`. Both were read and the include carries the same rules.
- CI delegates directly to the preset. The branch changes neither that selection nor the native key methods. The existing tests cover native keys in all three store modes.
- The prefix test is green on base because the former slash requirement already protected hyphens. Removing the new boundary check alone turned the test red. It guards a real regression, with incomplete coverage addressed in finding 1.
- The direct Jest startup failure was confined to the probe launcher. The normal package command resolved the helper with the same borrowed dependencies.

## Minor / nits

None.

## Test quality

Two tests added, one green on base, zero tautologies or removal-only assertions. Both observe returned code, maps and compile counts. The scratch test checks two receiving roots. The sibling test should include both a whole root and the wider set of sibling names in finding 1.

## Before opening the PR

- **CI readiness:** Targeted checks passed. The repository gate and independent adversarial pass remain separate from this review.
- **Commit hygiene:** Keep this review and its reproduction together. No implementation changes were made during review.
- **Likely reviewer ask:** The reuse count comes from a cold Jest cache against a populated store. Verification was also run separately because it deliberately recompiles.

## Verdict

Ready to open a PR with one LOW follow-up. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW. No blocking finding. Carry finding 1 in the branch report.
