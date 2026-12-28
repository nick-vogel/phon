# Pre-PR review: phon#163 script simplification (adversarial)

**Branch:** `phon-163-scripts` vs `origin/main` (merge-base `d91754e50c34127b21c7b7f6922c623fadaf8388`, Merge pull request #167 from nick-vogel/phon-160-sign-out-limit)
**Reviewed at:** HEAD `660a16bf9c9488781cf2d6b4be690d9aec21198b` (Merge remote-tracking branch 'origin/main' into phon-163-scripts), clean start, 19 files total, +326 / −529
**Reviewed against:** phon#163, parent phon#156, scripts audit entries, AGENTS.md, testing and public-repository
**Date:** 2026-12-28
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The 18 script files account for +178 / −529, a net reduction of 351 lines. The other 148 additions are the first review, excluded from the attacks. Under `scripts/` the surface covers `check-local-env.mjs`, `with-env.mjs`, the private terms, release tag, rollback target and smoke check tests, and under `lib/` the CLI test, JSONC parser, local env, repo root and wrapper modules and tests, run-child and with-env-cli tests, scratch-repo and temp-dirs.

## What was verified and how

| Check                       | Method                                                                                                                                                                       | Result                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Checkout and attribution    | Checked origin, repository instructions, branch, merge base, clean status, script callers, workflow commands and commit messages                                             | Correct checkout and ticket. No project branch ancestor.                                    |
| Standard suites             | `pnpm test` and `pnpm test:scripts` with a fresh temporary directory for the latter                                                                                          | Both passed, including 159 script tests in 11 files. Cleanup checked separately below.      |
| Diff hygiene                | `git diff --check d91754e HEAD`                                                                                                                                              | Trailing whitespace in the excluded first review at lines 72 and 84. No script diagnostics. |
| Rollback parsing            | Compared base and HEAD on all 11 committed Worker configurations plus 200 combinations of comments, escapes, Unicode, malformed endings and strings up to 800,000 characters | Held. Same parsed values or exception class. Error prose was outside the comparison.        |
| Git discovery and rollback  | Pointed five Git discovery variables at an empty decoy during 15 selected privacy, tag and migration tests                                                                   | Held. All passed and the decoy stayed empty.                                                |
| Local audit                 | Invoked both versions from outside temporary checkouts with duplicate and commented names, CRLF, an empty value, missing names, conflicting shell values and retained quotes | Held. Same exit codes and reports. The canary value stayed out of output.                   |
| Development commands        | Ran both wrapper stages with a recording pnpm stand-in, two valid profiles, unknown and inherited object names, quotes, spaces and Unicode                                   | Held. Same argument boundaries, file precedence and refusal codes. No real decryption.      |
| Inherited committer         | Ran the focused privacy test on base and HEAD with only the committer email overridden                                                                                       | Broke on HEAD only, finding 1.                                                              |
| Package wiring              | Added a wrapper invocation with a trailing argument to the build command in temporary package copies                                                                         | Broke. The base caught it and HEAD accepted it, finding 2.                                  |
| Repeated scratch allocation | Counted private-terms folders after the documentation ranges test on each revision                                                                                           | Broke on both, finding 3.                                                                   |
| Checkout order              | Removed the root call from a temporary copy of the local audit entry point                                                                                                   | Held. The surviving order test named the offender.                                          |
| Smoke defaults              | Removed the attempts default in a temporary copy and ran the changed success case                                                                                            | Held. The real CLI refused the missing count and the test failed.                           |
| Private input formats       | Replayed the removed stdin matrix and valid equals-form range test against the current checker in a temporary copy                                                           | Held. Both passed.                                                                          |
| Shared temp helpers         | Inspected the isolated temp root after the normal two-worker run, including failed launches, signal handling and wrapper refusals                                            | Held for all three users of useTempDirs. The separate Git fixture is finding 3.             |
| Release options             | Ran the real tag checker through the new misspelled option case and the required argument case                                                                               | Held. Both refused with status 2 and named the option.                                      |

**Overall:** Two test regressions and one existing cleanup defect reproduced. The production commands exercised here kept their outcomes. The default suites passed without the extra committer setting.

## Confirmed Issues

### 1. A caller's committer email makes the privacy test fail (LOW)

- **Location:** `scripts/check-private-terms.test.mjs:344-358`, `scripts/lib/scratch-repo.mjs:11-14`
- **Attribution:** Introduced. `git show d91754e:scripts/check-private-terms.test.mjs` lines 389-396 explicitly set the second commit's committer email. `git log -S'GIT_COMMITTER_EMAIL' d91754e..HEAD -- scripts` identifies `7ebf034` (phon#163 share the scratch repository and cut repeated script tests).
- **Real-world trigger:** A contributor or build job exports a committer email alone before running the script tests. This creates a false test failure. The checker behaves correctly.

**Evidence**

```js
git('config', 'user.email', 'me@retired-host-01.example')
const clean = 'Maintainer <maintainer@users.noreply.github.com>'
git('commit', '-q', '--allow-empty', '--author', clean, '-m', 'Clean')
```

**Failure mode**

The second commit has a clean author. [Git takes an exported committer email before user.email](https://git-scm.com/docs/git-commit#_commit_information), so both addresses are clean. The checker returns 0 where line 357 expects 1. The same targeted test passed on the base.

**Recommended fix**

In the scratch Git launcher, take a fresh environment from `envWithoutGitDiscovery()` and remove inherited author and committer emails from that copy before spawning Git. Let the local fixture configuration and explicit author determine the two identities.

**Remediation brief**

- **Design intent:** The first commit must exercise a matching author and the second a matching committer alone. Local fixture identities should be repeatable in any caller's shell.
- **Full surface:** Set the policy in `scripts/lib/scratch-repo.mjs:11-14`. Verify its identity setup at lines 28-33 and the consumers in `scripts/check-private-terms.test.mjs:26-41,344-358`, `scripts/check-release-tag.test.mjs:18-35` and `scripts/check-rollback-target.test.mjs:22-54`.
- **Must preserve:** Keep discovery scrubbing, explicit author selection, the two independent range checks, failure propagation and the Git config overrides used by the blank-line and root-commit tests. Do not mutate the parent environment. An unsuccessful Git command must still throw.
- **Do not touch:** Leave the production scanner and script runner alone. See the discovery check below.
- **Proof:** `sh docs/reviews/phon-163/repro/committer.sh` fails at line 357. It should pass along with the normal script suite.

### 2. The remaining package test accepts a wrapped build (LOW)

- **Location:** `scripts/lib/with-env.test.mjs:257-263`, deletion from `scripts/lib/local-env.test.mjs` at base lines 148-162
- **Attribution:** Introduced. `git show d91754e:scripts/lib/local-env.test.mjs` checked each named script by prefix. `git log -S'wraps the dev scripts' d91754e..HEAD -- scripts/lib/local-env.test.mjs` identifies `4c254e8` (phon#163 drop the empty per-lane list from the env wrapper).
- **Real-world trigger:** A future package script edit adds arguments after a wrapper profile. This is lost regression coverage under phon#163. The checked-in build is bare, and the proof changes only a temporary manifest.

**Evidence**

```js
const wrapped = Object.values(scripts)
  .map((line) => /^node scripts\/with-env\.mjs (\S+)$/.exec(line)?.[1])
  .filter(Boolean)
expect(wrapped.sort()).toEqual(Object.keys(PROFILES).sort())
```

**Failure mode**

The pattern ignores a wrapper command with arguments and discards script names. Adding `node scripts/with-env.mjs dev:app --help` as the build command left all 40 current tests in the two files green. The base failed its named-script check. The reproduction never runs the altered build.

**Recommended fix**

Strengthen the one retained wiring test. Select all entries starting with the wrapper prefix, including those with trailing arguments. Compare their sorted script names and full commands with the expected pairs for the two development scripts. Keep the comparison with registered profiles so an unknown or missing profile still fails.

**Remediation brief**

- **Design intent:** Only the two development commands use the wrapper. The build and CI commands must stay independent of local environment provisioning. Each registered profile needs its corresponding command.
- **Full surface:** Change `scripts/lib/with-env.test.mjs:244-263` against `package.json:12-20` and `scripts/lib/with-env.mjs:73-85`. The wrapper accepts appended arguments at `scripts/with-env.mjs:32-35,51`. The old test need not be duplicated.
- **Must preserve:** Keep direct invocation checks, profile completeness, rejection of duplicate and unknown profiles, and the argument forwarding cases at `scripts/lib/with-env.test.mjs:142-172`. A missing command or malformed invocation must fail the assertion instead of disappearing during parsing.
- **Do not touch:** Keep the real manifest and command construction unchanged. See the development command check below.
- **Proof:** `sh docs/reviews/phon-163/repro/wiring.sh` runs a green control, then exits 1 because the invalid manifest passes. It should exit 0 when the tests reject that manifest.

### 3. The documentation ranges test leaves its first repository on disk (LOW)

- **Location:** `scripts/check-private-terms.test.mjs:18-23,39-42,414-416,470-480`
- **Attribution:** Pre-existing, untouched. `git show d91754e:scripts/check-private-terms.test.mjs` lines 18-24, 48-51, 465 and 520-530 already allocate twice into one slot. `git log -S'await named(close' d91754e..HEAD -- scripts/check-private-terms.test.mjs` returns no commit. Both revisions left one folder.
- **Real-world trigger:** Every normal run of this test leaves a small Git repository containing invented fixtures, contrary to testing rule 4.

**Evidence**

```js
const first = await scratch()
await commit('notes.md', `${allowed.join('\n')}\n`, allowed.join('\n'))
// ...
expect(await named(close, HOLDS_IPV4)).toEqual(all(close, true))
```

**Failure mode**

The second allocation in `named` replaces the path used by afterEach. Only the second directory is removed. The surviving directory contained the first repository's README, terms and notes.

**Recommended fix**

Remove the first directory after the three successful mode assertions, immediately before calling `named`, as the two neighboring multi-repository tests already do. Keep the existing forceful afterEach cleanup for the currently assigned directory.

**Remediation brief**

- **Design intent:** The allowed examples and near misses use independent trees. Each must be removed when its assertions finish, including when an assertion fails.
- **Full surface:** Add the cleanup at `scripts/check-private-terms.test.mjs:477-480`. Check the ownership transfer at lines 18-23, 39-42 and 414-416 against the same transitions at 445, 554 and 566.
- **Must preserve:** Keep the tree, range, stdin and near-miss assertions. Await deletion before reassignment. If removal fails, surface the error and leave the original path available for afterEach to retry. If the second assertion fails, afterEach must still own the second repository.
- **Do not touch:** Leave shared read-only fixtures at lines 361-372 and the unrelated temp helper alone. See the shared temp check below.
- **Proof:** `sh docs/reviews/phon-163/repro/cleanup.sh` exits 1 after the test passes and reports the remaining repository. It should exit 0. The probe removes its temporary root on exit.

## Reviewed and Dismissed

- held: Rollback parsing matched the base on 211 inputs, including malformed and large cases.
- held: Inherited Git discovery paths left the decoy untouched across the selected migration, tag and privacy cases.
- held: Both audit entry points agreed on complete, empty, missing and quoted values without printing the canary.
- held: The development commands preserved profile rejection, forwarded arguments and dotenv precedence across repeated launches.
- held: The retained order check caught a missing checkout call in the local audit script.
- held: The changed smoke success case caught a missing attempts default.
- held: All 17 removed stdin examples and the equals-form range case still worked through the checker.
- held: The three users of the shared temp helper cleaned their folders across worker reuse and child failures.
- held: The real release CLI rejected unknown and missing options with the expected exit status and diagnostics.

## Verdict

0 CRITICAL, 0 HIGH, 0 MEDIUM, 3 LOW. No merge blocker from this pass. Findings 1 and 2 are introduced follow-ups. Finding 3 is a pre-existing follow-up.
