# Pre-PR review: phon#156 The private check prints no path that holds a term (adversarial)

**Branch:** `phon-156-masked-paths` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `e0e2d9f6112f799c01a78d05f02b58ac1f8400bb` (phon#156 pre-PR review 5), with no uncommitted changes and no untracked files. 3 files, +220 / −6: `scripts/check-private-terms.mjs`, `scripts/check-private-terms.test.mjs`, `docs/reviews/phon-156/pre-pr-review-5.md`
**Reviewed against:** the task brief `brief-mask.md` (its criteria are quoted below), epic phon#156, `AGENTS.md` and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

The brief's criteria:

1. No finding, in the tree or in a range, prints a path that holds a term, for a finding about the path or about the file's text.
2. The finding still gives the term's line in the list and, in a range, the commit.
3. Every term and address found before is still found.

The attacks were chosen and run without reading the findings of review 5. Its header and its table of checks were seen afterwards, while this doc was prepared. That table names the same two faults, so expect both findings below to overlap with it.

## What was verified and how

"Base" is the script at the merge-base, run beside the branch's script on the same scratch repository. Every term and name in the runs is invented.

| Check                                                                                          | Method                                                                                                                | Result                                                                                  |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| The script's own tests at HEAD                                                                 | `pnpm exec vitest run scripts/check-private-terms.test.mjs`                                                           | 46 pass                                                                                 |
| Attack 1: a term with a double quote, in a file's name                                         | Tree and range, base and head                                                                                         | **Broke** in a range (finding 1)                                                        |
| Attack 2: a tab between a term's words, in a file's name                                       | Tree and range, base and head                                                                                         | **Broke** in a range (finding 1)                                                        |
| Attack 3: two files whose paths hold the same term, each with a term or an address in its text | Tree and range, base and head                                                                                         | **Broke** in both (finding 2)                                                           |
| Attack 4: an accented name written decomposed on macOS                                         | Tree and range, base and head                                                                                         | Held                                                                                    |
| Attack 5: `diff.noprefix=true`, with a top folder named `b`                                    | Tree and range, base and head                                                                                         | Held                                                                                    |
| Attack 6: a path and a text that hold a term and an address                                    | Tree and range, base and head                                                                                         | Held                                                                                    |
| Attack 7: a merge commit that adds a term to a file with a term and an accent in its name      | Range, base and head                                                                                                  | Held                                                                                    |
| Attack 8: a file deleted from disk, then its folder replaced by a file                         | Tree, base and head                                                                                                   | Held                                                                                    |
| Attack 9: other letter case, two spaces, and a hyphenated form of a term                       | Tree and range, base and head                                                                                         | Held                                                                                    |
| Attack 10: a decomposed name committed on another machine                                      | Range, base and head                                                                                                  | Held                                                                                    |
| Attack 11: every finding of base against head, on this repository                              | Its tree and `origin/main~2..HEAD` (24 commits), four common words as the list, both scripts changed to print repeats | Held: 928 and 33 findings in both, each with the same list line, line number and commit |
| Attack 12: time with a list of 150 terms on this repository's tree                             | One run each                                                                                                          | Held: 1.48 s on base, 1.55 s on head                                                    |
| Privacy of the two repro files                                                                 | `pnpm check:private --stdin` over both                                                                                | Exit 0                                                                                  |

**Overall:** The mask works for ordinary and accented names, in the tree, in a range and in a merge. It misses a path that git still quotes in a diff header, and it makes findings from several files print as one. Neither fault lets the check pass when it should fail. Both are LOW, so neither blocks the merge.

## Confirmed Issues

### 1. A range finding still prints a path that holds a term when git quotes that path — LOW

- **Location:** `scripts/check-private-terms.mjs:378`
- **Attribution:** pre-existing, untouched. `git show e243281:scripts/check-private-terms.mjs` has the same `file = shown(line.replace(...))` line, and base prints the same quoted path. The branch closes the accented-letter case with `core.quotePath=false` and leaves this one, so criterion 1 is not met in full.
- **Real-world trigger:** a listed person's name with a nickname in double quotes, used as a file name. LOW because no such entry exists: on 2026-12-28 the maintainer's list held 0 terms with a double quote or a backslash, and no tracked file had either in its name. Upgrade to MEDIUM if the list gains one, check via `grep -v '^#' ~/.config/phon/private-terms.txt | grep -c '["\\]'`, which prints only a count.

**Evidence**

```js
} else if (width === 0 && line.startsWith('+++ '))
  file = shown(line.replace(/^\+\+\+ (b\/)?/, ''))
```

**Failure mode**: with `core.quotePath=false`, git still quotes a path that holds a double quote, a backslash or a control character. The header reads `+++ "b/Robert \"Bob\" Sample.md"`. The term `Robert "Bob" Sample` does not match that text, so `shown` returns it, and the finding about the file's text prints the name. The finding about the path is masked, since `diff-tree -z` gives the path unquoted. A tab between a term's words does the same, as `\t`.

**Recommended fix**: read git's quoted form back to the real path before `shown` sees it. Tested in a temporary copy together with finding 2's fix: both repros exit 0 and all 46 tests pass once the strings named in finding 2 are updated.

```diff
+const pathEscapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' }
+const unquoted = (path) =>
+  path.startsWith('"')
+    ? path
+        .slice(1, path.lastIndexOf('"'))
+        .replace(/\\([0-7]{3}|.)/g, (_, code) =>
+          code.length === 3
+            ? String.fromCharCode(Number.parseInt(code, 8))
+            : (pathEscapes[code] ?? code),
+        )
+    : path.replace(/\t$/, '')
```

```diff
-        file = shown(line.replace(/^\+\+\+ (b\/)?/, ''))
+        file = shown(unquoted(line.slice('+++ '.length)).replace(/^b\//, ''))
```

**Remediation brief**

- **Design intent:** `shown` decides from the path's real characters whether a finding may print it. The tree and the path findings pass it the real path, from `-z` output. The range's text findings pass it a line of `git show`, which is the only place a quoted path arrives. After the fix, all of them pass the same string for the same file.
- **Full surface:** `scripts/check-private-terms.mjs:378` is the only place that reads a path from diff text. The other callers of `shown` (lines 330, 331, 398, 399, 405 and 407) take paths from `-z` output and need no change. Keep `core.quotePath=false` at lines 361 and 362: without it an accented letter arrives as octal bytes, which `unquoted` would read as separate characters.
- **Must preserve:** the `b/` prefix is removed once only, after the unquoting. `/dev/null`, the header of a deleted file, stays as it is. Two display changes are intended: a clean path that git quotes prints unquoted, as path findings print it already, and the tab git adds after a path with a space is gone. The suite that pins this is `scripts/check-private-terms.test.mjs`. If the quoted form is malformed, `unquoted` drops only what follows the last quote and the scan of the file's text is unaffected, so the finding still surfaces.
- **Do not touch:** how terms match (`SPACE`, `BREAK`, `pattern`). See the dismissed lines on decomposed names and on hyphenated forms.
- **Proof:** `node docs/reviews/phon-156/repro/quoted-path.mjs` from the repo root. It exits 1 now, and must exit 0. Turn it into a case in the test at `scripts/check-private-terms.test.mjs:303`.

### 2. Findings in several files print as one when their paths hold a term — LOW

- **Location:** `scripts/check-private-terms.mjs:269` and `:412`
- **Attribution:** introduced. Base prints each file's own path, so the lines differ. The branch gives each such path the same words, and the `new Set(found)` that was already there then drops the repeats. Paths that hold an address already behaved this way on base.
- **Real-world trigger:** a commit adds two files whose names hold the church's name, or a folder with that name and several files in it. The check still fails, and it still names each list line, so nothing private passes. The person who fixes it sees one finding, fixes one file, and learns of the next only on the next run. LOW for that reason.

**Evidence**

```js
return terms.some(({ pattern }) => path.search(pattern) >= 0)
  ? '(a name that holds a term)'
  : path
```

```js
for (const each of new Set(found)) console.error(`check:private: ${each}`)
```

**Failure mode**: two files in `Example Fellowship/`, each with a listed term on line 1, give 4 findings on base and 2 on head, in the tree and in a range. Two files that each hold an address on the same line give one address finding in place of two. In attack 11, removing repeats took the tree's findings from 928 to 893 on head, against 928 on base, with a list of common words chosen to match many paths.

**Recommended fix**: number each masked path, so two files stay two findings and one file keeps one number in all its findings.

```diff
-const shown = (path) => {
-  if (holdsIPv4(path) || holdsIPv6(path)) return '(a name that holds an address)'
-  return terms.some(({ pattern }) => path.search(pattern) >= 0)
-    ? '(a name that holds a term)'
-    : path
-}
+const masked = new Map()
+const mask = (path, held) => {
+  if (!masked.has(path)) masked.set(path, masked.size + 1)
+  return `(name ${masked.get(path)}, which holds ${held})`
+}
+const shown = (path) => {
+  if (holdsIPv4(path) || holdsIPv6(path)) return mask(path, 'an address')
+  return terms.some(({ pattern }) => path.search(pattern) >= 0) ? mask(path, 'a term') : path
+}
```

**Remediation brief**

- **Design intent:** a finding names a place, and each place is named once for each term. The mask must hide the name without making two places look like one. The number says only the order in which the run met the paths, so it reveals nothing about the name.
- **Full surface:** `shown` at `scripts/check-private-terms.mjs:267` and the printed strings in `scripts/check-private-terms.test.mjs` at lines 299, 309, 310, 319, 327, 593, 594 and 595. Each reads `(name 1, which holds a term)` or `(name 1, which holds an address)` after the fix. Apply finding 1's fix in the same change: without it, a path with a space carries git's trailing tab in a range, and one file gets two numbers.
- **Must preserve:** `new Set(found)` stays, since one file with several hunks in one commit pushes the same finding more than once. An address still wins over a term when a path holds both.
- **Do not touch:** `scan` and `scanAddresses`, which find the same terms and addresses as base (attack 11).
- **Proof:** `node docs/reviews/phon-156/repro/two-files-one-finding.mjs` from the repo root. It exits 1 now with 2 findings, and must exit 0 with 4. Add the two-file case to `scripts/check-private-terms.test.mjs`.

## Reviewed and Dismissed

- held: an accented name written decomposed on this Mac. Git composes it on `git add`, and the path is masked in the tree and in a range.
- held: `diff.noprefix=true` with a top folder named `b`. The path is still masked.
- held: a path and a text that hold both a term and an address. All four findings appear, in the tree and in a range, with the address mask.
- held: a merge's combined diff. The path with a term and an accent is masked, with the merge's own commit and the right list line.
- held: a file deleted from disk is still found by its path, and masked. When its folder is replaced by a file, git's own error line prints the path, on base too. That line is git's and not a finding, so criterion 1 does not cover it.
- held: another letter case and two spaces between a term's words are masked. The path `docs/example-fellowship.md` is printed beside a text finding for `Example Fellowship`, because the check does not read a hyphen as a space. The path is no match for the term on base either, so the list needs the hyphenated form as its own line.
- held: a decomposed name committed on another machine is no match for a composed term, on base too, so the check does not count that path as holding it. Head now prints its letters where base printed octal codes. The maintainer's list holds no term outside ASCII.
- held: criterion 3 on this repository. Before repeats are removed, base and head give the same 928 tree findings and 33 range findings, and no finding on head prints a path that matches a listed word.
- held: the added pattern search on each line of the tree. 1.48 s on base and 1.55 s on head, from one run each with 150 terms.
- cleared: a shared `lastIndex` between `shown` and `scan`. `scripts/check-private-terms.mjs:269`, `String.prototype.search` starts at 0 and restores `lastIndex`, and `scan` sets it to 0 at line 278.
- cleared: no list on the machine. `scripts/check-private-terms.mjs:96`, `terms` is empty, so `shown` prints the path and no term exists to reveal.
- cleared: the old name of a renamed file. `scripts/check-private-terms.mjs:378`, only the `+++` line is read, and `diff-tree --name-only` gives the new name.
- cleared: `--stdin`. `scripts/check-private-terms.mjs:297-300`, it prints no path.
- cleared: concurrency. `scripts/check-private-terms.mjs`, one synchronous process that writes nothing.
- cleared: callers that read the output. `package.json:20` and `docs/merge-rules.md:23-24` use only the exit code, which the change leaves alone.
- not run: a file name that is not valid UTF-8. The limit of 12 executed attacks was reached.

## Verdict

Ready with follow-ups. Two proven breaks, both LOW: finding 1 (a quoted path in a range) and finding 2 (several files printed as one finding). No CRITICAL, HIGH or MEDIUM break, so nothing here blocks the merge.
