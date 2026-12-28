# Pre-PR review: phon#156 The private check prints no path that holds a term

**Branch:** `phon-156-masked-paths` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `d5dfaedc780c5c74c47948cd491babb8c0672664` (phon#156 Private check: a path that holds a term is not printed), with no uncommitted changes and no untracked files. 2 files, +28 / −6
**Reviewed against:** the task brief `brief-mask.md` (its three criteria are quoted under "The brief" below), epic phon#156, `AGENTS.md` and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 1 code-review agent + verify pass ()

This doc is number 5 because the unmerged branch `phon-156-sign-out` already holds numbers 1 to 4 in this folder.

## The brief

1. No finding, in the tree or in a range, prints a path that holds a term, for a finding about the path or about the file's text.
2. The finding still gives the term's line in the list and, in a range, the commit.
3. Every term and address found before is still found.

## What was verified and how

"The base" is a scratch checkout of the merge-base. All terms and names in the runs are invented.

| Check                                                              | Method                                                                                                                                                  | Result                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| The check's own tests                                              | `npx vitest run --config vitest.config.mjs scripts/check-private-terms.test.mjs`                                                                        | 46 pass                                                      |
| The other script tests                                             | the same command without that file                                                                                                                      | 114 pass in 10 files                                         |
| Lint                                                               | `biome check` on the two changed files                                                                                                                  | Pass                                                         |
| Privacy                                                            | `pnpm check:private` on the tree and on `origin/main..HEAD`, with the maintainer's list                                                                 | Exit 0 for both                                              |
| Criterion 1, ordinary names                                        | `repro/masked-paths.sh`, plus the branch's own tests                                                                                                    | Holds                                                        |
| Criterion 1, names git quotes in a diff header                     | `repro/masked-paths.sh`                                                                                                                                 | Fails in a range (finding 1)                                 |
| Criterion 2                                                        | Read, and seen in every run                                                                                                                             | Holds                                                        |
| Criterion 3                                                        | Both versions on this repository's tree and on `HEAD~15..HEAD`, with a list of three common words, comparing each distinct pair of commit and list line | The pairs are identical. Fewer lines are printed (finding 2) |
| New and changed tests against the base                             | The branch's test file run in the base checkout                                                                                                         | 3 of 3 fail there, each on an assertion                      |
| The `core.quotePath` line has a test                               | Removed it in a scratch checkout                                                                                                                        | The new test fails                                           |
| Speed, since `shown` now runs every term for each line of the tree | Tree mode with 15 invented terms, one run each                                                                                                          | 0.52 s on the base, 0.57 s at HEAD                           |
| App and server suites, type check                                  | Not run: neither imports this script                                                                                                                    | Left to CI                                                   |

**Overall:** The branch does what it set out to do for every name git prints plainly, names outside ASCII included. Two LOW findings remain: a file name with a quote, a backslash or a tab can still be printed in a range, and several masked files can share one printed line. Neither lets a term pass the check. One question about hyphenated names is for the maintainer.

## Approach decisions

- A masked path is a fixed text in place of the name, as commit `4a0e6ff` (phon#107 look for IP addresses in the private terms check) did for addresses. Both findings keep that, and change addresses and terms together.
- The path that `shown` tests is the file's real name, never git's printed form of it.

## Confirmed Issues

### 1. In a range, a path that git quotes in the diff header can still be printed — LOW

- **Location:** `scripts/check-private-terms.mjs:378-379`, and the comment at line 357
- **Attribution:** pre-existing, untouched. The repro prints the same names on the base. The branch's `core.quotePath=false` closed the same gap for names outside ASCII only.
- **Real-world trigger:** a commit adds a file whose name holds a term with a double quote or a backslash in it, or with a tab or a line break between its words, and the file's text holds a term too. None is known: on the review date no term in the maintainer's list held a quote or a backslash, and git quoted no path in this repository's history. LOW for that reason. Upgrade to MEDIUM if a term with a double quote (a nickname, for example) goes on the list.

**Evidence**

```js
} else if (width === 0 && line.startsWith('+++ '))
  file = shown(line.replace(/^\+\+\+ (b\/)?/, ''))
```

**Failure mode:** `core.quotePath=false` stops git from quoting letters outside ASCII. Git still quotes a name with a double quote, a backslash or a control character. `shown` then tests the escaped form, which the term does not match:

```text
commit f6d2c2a, "b/Joe \"Bee\" Hall.md"  holds the term on line 2
commit a2a8f4b, "b/Example\tFellowship.md" holds the term on line 2
commit 1070da3, "b/a\tEXF.md" holds the term on line 2
```

The same line trusts the `b/` prefix. With `diff.dstPrefix` set to `new` in the user's git config, `EXF.md` is read as `newEXF.md`, and a `word:` term no longer matches it. The finding about the path itself, and the tree mode, read names with `-z` and are masked in all of these cases.

**Recommended fix**

```diff
+const pathEscapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' }
+const headerPath = (header) => {
+  const name = header.replace(/^\+\+\+ /, '').replace(/\t$/, '')
+  const path = name.startsWith('"')
+    ? name
+        .slice(1, -1)
+        .replace(/\\([0-7]{3}|.)/g, (_, code) =>
+          code.length === 3
+            ? String.fromCharCode(Number.parseInt(code, 8))
+            : (pathEscapes[code] ?? code),
+        )
+    : name
+  return path.replace(/^b\//, '')
+}
```

```diff
       '--no-ext-diff',
+      '--dst-prefix=b/',
       sha,
```

```diff
-      } else if (width === 0 && line.startsWith('+++ '))
-        file = shown(line.replace(/^\+\+\+ (b\/)?/, ''))
+      } else if (width === 0 && line.startsWith('+++ ')) file = shown(headerPath(line))
```

This was run in a scratch checkout together with finding 2's fix: the repro exits 0, the 46 tests pass, and lint passes.

**Remediation brief**

- **Design intent:** the range mode reads each commit twice. `diff-tree -z` gives the real names, for findings about a name. `git show` gives the text, and its `+++` header is the only source of the name in a finding about the text. `shown` can mask a name only when it gets the real one. The decoder reads single octal codes only, so it needs `core.quotePath=false` to stay: with it, git writes letters outside ASCII as they are and uses octal for control characters alone.
- **Full surface:** `scripts/check-private-terms.mjs:378-379` (the header), `:358-370` (the `git show` arguments), and `scripts/check-private-terms.test.mjs`, where a case joins "names no path that holds a term beside a term in the file, in the tree or in a range" at line 303. Use an invented term with a double quote, such as `Joe "Bee" Hall`, in the list and in the file's name, with another term in the file's text, and assert the masked form and the absence of `Bee`. The names at lines 317-332 and 397-408 come from `-z` and need no change.
- **Must preserve:** `core.quotePath=false`; an added line that starts with `++ ` read as a line, not a header (test at line 285); `/dev/null` for a deleted file. Two outputs change on purpose: a finding about the text no longer prints the tab git puts after a name that holds a space, and a harmless quoted name prints as its real name.
- **Do not touch:** the pattern flags and `path.search(pattern)` (see Dismissed).
- **Proof:** `bash docs/reviews/phon-156/repro/masked-paths.sh scripts/check-private-terms.mjs`. The first four cases print `FAIL` now and must print `ok`. The new test must fail before the fix.

### 2. Several masked files can share one printed line, so the output looks like one problem — LOW

- **Location:** `scripts/check-private-terms.mjs:267-272` and `:412`
- **Attribution:** introduced for terms. On the base two such files print two findings, at HEAD one. The mask for addresses, from `4a0e6ff`, already did this.
- **Real-world trigger:** two files named after the same church are tracked, or one commit adds both. The maintainer renames one, runs the check again, and it fails again with the same line. The check still exits 1 until every one is gone, so nothing private passes. That is why it is LOW.

**Evidence**

```js
return terms.some(({ pattern }) => path.search(pattern) >= 0)
  ? '(a name that holds a term)'
  : path
```

```js
for (const each of new Set(found)) console.error(`check:private: ${each}`)
```

**Failure mode:** the mask is the same text for every file, and the `Set` drops equal lines. `retired-host-01-a.md` and `retired-host-01-b.md` give one line, in the tree and in a range. Findings about the text collapse too, when two masked files hold the same term on the same line number, or anywhere in the same commit.

**Recommended fix:** number each masked file from the second one on.

```diff
+const masked = new Map()
 const shown = (path) => {
-  if (holdsIPv4(path) || holdsIPv6(path)) return '(a name that holds an address)'
-  return terms.some(({ pattern }) => path.search(pattern) >= 0)
-    ? '(a name that holds a term)'
-    : path
+  const holds =
+    holdsIPv4(path) || holdsIPv6(path)
+      ? 'an address'
+      : terms.some(({ pattern }) => path.search(pattern) >= 0)
+        ? 'a term'
+        : null
+  if (holds === null) return path
+  if (!masked.has(path)) masked.set(path, masked.size + 1)
+  const number = masked.get(path)
+  return number === 1 ? `(a name that holds ${holds})` : `(name ${number} that holds ${holds})`
 }
```

With both fixes, the comparison run for criterion 3 prints as many lines as the base again.

**Remediation brief**

- **Design intent:** a finding names a place without naming the term. The number separates one hidden file from another within a run and links a file's name finding to its text findings. It says nothing about the name.
- **Full surface:** `shown` alone, for both kinds of mask. Its callers are lines 330-331, 379, 398-399 and 405-407. Do finding 1 first: until then the `+++` header gives a name with a space a trailing tab, so one file would get two numbers in a range.
- **Must preserve:** the first masked name keeps its present text, which the tests at lines 294, 303, 314 and 588 assert. The `Set` stays: one file with a term in several hunks of a commit prints once. An address takes precedence over a term in the label, as now.
- **Do not touch:** the `Set` at line 412.
- **Proof:** the repro of finding 1. Its two "two files" cases print `FAIL` now and must print `ok`. Add a test that commits two files whose names hold one term and expects two findings, in the tree and in a range.

## Needs Further Investigation

### A. A name that spells a term with hyphens is printed — a decision for the maintainer

With the term `Example Fellowship` and a file `example-fellowship.md` whose text holds the term, both versions print `example-fellowship.md:1 holds the term on line 1`. A reader learns the term. This is outside the brief as the check defines it: words match across white space and wrapped lines, never across a hyphen, so to the check that name holds no term. The same definition lets such a name pass with no finding at all, on the base too. What settles it: whether the list should hold the hyphenated form of each name of more than one word (no code change), or whether the check should match hyphens, underscores and joined words in paths (its own ticket).

## Reviewed and Dismissed

- `path.search(pattern)` with a global pattern disturbs `scan`: no. `search` starts at 0 and restores `lastIndex`.
- `shown` slows the tree mode: not in a way that matters. The two single runs were 0.05 s apart.
- `/dev/null` in a deleted file's header: a deletion has no added line, so it prints nothing. The test at line 331 covers the name.
- A path that holds an address and a term shows only the address label: intended precedence. The finding still gives the term's line in the list.
- The findings print the list's own path, and a refused range prints the range: neither is a repository path, both are as on the base, and the person who runs the check chose both.
- A name whose accents are stored as separate characters does not match a term stored with joined ones: a limit of what the check finds, the same on the base, and not a masking fault.

## Minor / nits

- `scripts/check-private-terms.mjs:357`: "so a term in it is seen" holds for letters outside ASCII only. Finding 1's fix makes it true for every name.

## Test quality

Tests added: 1, and 2 changed. Green against the base: 0. Tautology shapes found: 0. The absence checks in them stand beside a check that the masked form is present, so none is a removal test. Missing: a name git quotes (finding 1) and two masked files (finding 2).

## Before opening the PR

- **CI readiness:** script tests, lint and the private check pass. The app and server suites and the type check were not run here.
- **Commit hygiene:** the branch's one commit has the noreply author address. Commit this doc and its repro with it.
- **Likely reviewer asks:** why two files print one line.

## Verdict

**Ready with follow-ups.** No CRITICAL, HIGH or MEDIUM finding. Nothing blocks the pull request. Findings 1 and 2 are LOW and touch the function this branch changes, so fixing them here costs less than a ticket. Criterion 2 holds. Criterion 3 holds for what is found, with fewer lines printed. Criterion 1 holds except for names git quotes and an unusual diff prefix, in a range.
