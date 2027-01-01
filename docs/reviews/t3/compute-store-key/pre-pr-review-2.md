# Pre-PR review: Phon compiled packages in scratch trees (adversarial)

**Branch:** `t3/compute-store-key` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)  
**Reviewed at:** HEAD `1cf876ac6e306101784b1e9c493b1161da10b290` (t3/compute-store-key pre-PR review 1), clean working tree, 5 files total, +225 / −10  
**Reviewed against:** `docs/reviews/t3/compute-store-key/brief.md`, `AGENTS.md` and repository rules. The brief stands in for an issue.  
**Date:** 2027-01-01  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check                                   | Method                                                                                                                                                                  | Result                                                                                                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                      | Checked origin, repository instructions, review source, ancestry, status and commit objects.                                                                            | The change covers `apps/app/test/router/shared-transforms.js` (+13 / −6), `apps/app/test/shared-transforms.test.ts` (+47 / −4) and the brief, review 1 and its repro (+165). Prior review prose excluded.     |
| Focused suite                           | Ran `node --test --test-concurrency=2 test/shared-transforms.test.ts` from the scratch app.                                                                             | 49/49 passed on HEAD.                                                                                                                                                                                         |
| Router setup                            | Used two trees from `scripts/scratch-tree.mjs`, distinct empty Jest caches and a single temporary home. Counted Babel process calls for installed files with a preload. | Direct Node launch could not resolve a Babel runtime helper. Retried via the project's pnpm environment. All three full runs exited successfully. The last two warned about delayed exit.                     |
| 1. Sibling with a space                 | Used the installed Expo preset to compile a literal path under `app copy` and read it from a second borrower.                                                           | Broke on HEAD only. The hit changed the exported path.                                                                                                                                                        |
| 2. Literal marker                       | Compiled a bare marker as package data, then read it again in the same checkout.                                                                                        | Broke on HEAD only. The hit exported the app directory.                                                                                                                                                       |
| 3. Quoted root                          | Compiled the installed Expo entry in a borrower with a double quote in its name, then in another borrower.                                                              | Broke on both revisions. Two compiles and two folders.                                                                                                                                                        |
| 4. First router run in a fresh borrower | Ran the entire router suite with `pnpm exec` and Jest in band, first to populate the isolated store and then in the other tree.                                         | Held. Each run passed 288 tests across 30 suites. Package compilations went from 2,481 to zero. The same single folder retained 2,481 entries.                                                                |
| 5. Verification with a warm Jest cache  | Ran the second tree's full suite under `PHON_JEST_STORE=verify` and compared the unique filenames with the first run.                                                   | Held. The same 2,481 installed files compiled again. All 288 tests passed.                                                                                                                                    |
| 6. Concurrent borrowers                 | Released two child processes together against a cold store with the same package and different app roots. Each read again through a new wrapper.                        | Held. One folder, two hits on reread, each with its own root and the correct package map.                                                                                                                     |
| 7. Invalidation and app exclusion       | Exercised the focused suite's source, lockfile, options, caller, environment, edited compiler, coverage and app-file cases.                                             | Held. Changed inputs compiled again and app files bypassed the store.                                                                                                                                         |
| 8. CI                                   | Loaded the scratch app's Jest config with `CI=true` and compared the transform object by identity with the Expo preset.                                                 | Held. CI used the preset directly.                                                                                                                                                                            |
| 9. Failure paths                        | Ran the focused suite's damaged entry, refused read/write, unavailable store, verification mismatch and unexpected disk error cases.                                    | Held. The expected fallbacks and errors remained observable.                                                                                                                                                  |
| 10. New tests and helper                | Ran HEAD's tests over the base implementation and removed the boundary check in a temporary copy of the module.                                                         | Held. Base failed the borrower assertion. The hyphen case passed on base and failed on the mutation. The synchronous helper has no independent writer and restores the temporary compiler in a finally block. |

**Overall:** Ordinary scratch trees shared every eligible transform observed in this router run. Two controlled inputs changed the JavaScript returned on a hit. A quoted directory prevented reuse even with the installed package's own source.

## Confirmed Issues

### 1. A sibling name containing a space gets rewritten on a hit (LOW)

- **Location:** `apps/app/test/router/shared-transforms.js:53-63`.
- **Attribution:** Introduced. The base's `portable` at lines 49-57 required a trailing slash. The history search for `RegExp.escape(folder)` in this file identified `86dde91` (Share compiled packages with scratch trees too). The base returned the original literal.
- **Real-world trigger:** A dependency would need to embed a path beginning with the app root and continuing with a space. The test supplies that text. LOW cap for manufactured input. Reassess if any installed package in a normal run produces this path and a second checkout changes it.

**Evidence**

```js
.map(([mark, folder]) => [mark, folder, new RegExp(`${RegExp.escape(folder)}(?![\\w.-])`, 'g')])
```

**Failure mode:** The space after `app` passes the guard. The second borrower exports `second/apps/app copy/index.js` in place of the original `tree/apps/app copy/index.js`. Babel did not run on the hit.

**Recommended fix:** Match a folder only when a path continues through a slash or the folder ends the path value. Handle quoted paths inside generated code as well as whole option values. Use the same boundary rule for both roots.

**Remediation brief**

- **Design intent:** Checkout-relative paths must refer to the reader's checkout. A distinct absolute path must retain its identity even when it shares a prefix with a root.
- **Full surface:** `apps/app/test/router/shared-transforms.js:53-63` encodes and decodes both roots. Check the option key at 103, cwd at 314, output at 331 and hit at 369. Extend `apps/app/test/shared-transforms.test.ts:130-163` for a borrowed app and a sibling separated by a space.
- **Must preserve:** The focused suite's exact root, slash descendant, hyphen sibling, longest-root precedence and reader-specific paths. Compare the complete code and serialized map with direct Babel output. If a path is ambiguous, leave unrelated text intact.
- **Do not touch:** The compiler checks or Jest cache keys, which passed checks 5 and 7.
- **Proof:** `env -u CI NODE_ENV=test node docs/reviews/t3/compute-store-key/repro/portable.cjs sibling`

### 2. A bare marker in package source becomes a directory (LOW)

- **Location:** `apps/app/test/router/shared-transforms.js:54-63`.
- **Attribution:** Introduced for bare markers. The base at lines 51-56 expanded only markers followed by a slash. Searching this file's history for `['@@phon-app@@', appRoot]` found `86dde91` (Share compiled packages with scratch trees too). The same hit on base preserved the value.
- **Real-world trigger:** A dependency would have to emit the exact internal marker. The probe supplies it and no such dependency was identified in the router run. LOW cap for manufactured input. Reassess if a real package emits one of the two markers and a hit changes its export.

**Evidence**

```js
marks.reduce((all, [mark, folder]) => all.replaceAll(mark, () => folder), text)
```

**Failure mode:** Even in a single checkout the first compile exports `@@phon-app@@` and the second call exports an absolute app path. A literal marker and an encoded root cannot be distinguished at read time.

**Recommended fix:** Encode literal text and root references distinctly, for example as a sequence of strings and typed references. Decode once so inserted folder names are never rescanned as markers. Apply the distinction to key material too.

**Remediation brief**

- **Design intent:** Reading a stored result must reproduce fresh code and its map. A package can contain arbitrary string literals, including the store's own notation.
- **Full surface:** `apps/app/test/router/shared-transforms.js:53-63,103,291,314,331-337,369-370` covers both marks, normalized keys, verification, writes and reads. Add the same-checkout repeat case beside `apps/app/test/shared-transforms.test.ts:120-128`.
- **Must preserve:** Keep deterministic keys, literal dollar signs in folder names, the focused suite's inline map reconstruction and verify comparison. Malformed stored data must still take the existing recompile path. Keep the transformer source in the toolchain key so old encodings cannot mix with new ones.
- **Do not touch:** Atomic writes, refusal handling or compiler lists, covered by checks 6 and 9.
- **Proof:** `env -u CI NODE_ENV=test node docs/reviews/t3/compute-store-key/repro/portable.cjs marker`

### 3. A double quote in the scratch path defeats package reuse (LOW)

- **Location:** `apps/app/test/router/shared-transforms.js:59-61,103`.
- **Attribution:** Pre-existing, untouched for this input. Base line 96 also packed already serialized options. The history search for `RegExp.escape(folder)` found the boundary change in `86dde91` (Share compiled packages with scratch trees too). Both revisions created a second folder for the same installed file.
- **Real-world trigger:** A temporary directory whose path contains a double quote gives each borrower a root with that character. The probe uses a real directory with this name and the installed Expo entry. The observed cost is extra local compilation and disk space.

**Evidence**

```js
pack(JSON.stringify(options)),
```

**Failure mode:** The serialized option contains an escaped quote. The raw folder matcher misses it. The second borrower compiles again and increases the store's folder count from one to two.

**Recommended fix:** Normalize path-valued options before JSON serialization, preserving the original option structure and every other value. Keep raw cwd handling separate from JSON escaping. Use the same representation for encoded output paths on both write and read.

**Remediation brief**

- **Design intent:** Equivalent options in two locations should identify the same compiler even when JSON escapes a character in the location. A change in any meaningful option must still change the key.
- **Full surface:** `apps/app/test/router/shared-transforms.js:53-63,97-110,290-291,314,331,369` and the borrowed-root test at `apps/app/test/shared-transforms.test.ts:130-152`. Cover both scalar and array forms of the roots and an installed preset under the package root.
- **Must preserve:** Keep the focused suite's option invalidation, custom configuration exclusions and cache bypasses. If an option cannot safely be normalized, retain its full distinguishing value. Confirm one folder, a second-call hit and unchanged code and map.
- **Do not touch:** The scratch-tree linker or the CI bypass, covered by checks 4 and 8.
- **Proof:** `env -u CI NODE_ENV=test node docs/reviews/t3/compute-store-key/repro/portable.cjs quote`

## Reviewed and Dismissed

- held: 4. Fresh borrower reused every stored package in the full router run without adding a folder.
- held: 5. Verification recompiled the same installed files with no reported mismatch.
- held: 6. Concurrent readers recovered their respective roots and the same package path.
- held: 7. Changed inputs invalidated entries and the app's own files stayed outside the store.
- held: 8. CI selected the preset directly.
- held: 9. Damaged or inaccessible entries exercised the intended fallbacks and verification errors.
- held: 10. Both added tests failed when the respective behavior was removed.

## Verdict

0 CRITICAL, 0 HIGH, 0 MEDIUM, 3 LOW. All three are follow-ups. No merge blocker from this pass.
