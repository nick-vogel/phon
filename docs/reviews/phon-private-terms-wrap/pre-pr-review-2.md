# Pre-PR review: phon-private-terms-wrap Wrap-aware private terms check (adversarial)

**Branch:** `phon-private-terms-wrap` vs `origin/main` (merge-base `5f39c289c5b4ee81723b1adbcf5a168755a8d4f8`, "Merge pull request #86 from nick-vogel/phon-security-fixes-2026-12")
**Reviewed at:** HEAD `be6962aa5bda7fdadb39802bbc74e1a2ece64c78` (phon-private-terms-wrap pre-PR review 1), 3 files total, +310 / −17 (working tree clean)
**Reviewed against:** commit messages (`71b52de`, `ffce2c4`, `d33ef13`), `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/merge-rules.md` (no linked GitHub issue or open PR)
**Date:** 2026-12-23
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                                                                                | Method                                                                                                                            | Result                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script test suite (setup)                                                                                                                                            | `pnpm test:scripts`                                                                                                               | Passed: 11 files (160 tests), including all 36 tests in `scripts/check-private-terms.test.mjs`                                                                                                          |
| Typecheck (setup)                                                                                                                                                    | `pnpm typecheck`                                                                                                                  | Passed across `@phon/api-types`, `@phon/app`, `@phon/server`                                                                                                                                            |
| Lint (setup)                                                                                                                                                         | `pnpm lint` (`biome check .`) and `pnpm exec biome check scripts/check-private-terms.mjs scripts/check-private-terms.test.mjs`    | Both changed script files pass biome (0 errors); full `pnpm lint` exits 1 only on markdown table formatting in committed `docs/reviews/phon-private-terms-wrap/pre-pr-review-1.md`                      |
| Private terms & public-repo rules (setup)                                                                                                                            | `pnpm check:private --range origin/main..HEAD`, `git log --format` author/committer check, diff grep for em-dashes and `/Users/`  | Passed: exit 0, GitHub noreply author/committer on all 4 commits, no em-dashes or home paths in `scripts/`                                                                                              |
| Attack 1: Clean auto-merge joining a 3-word (`Alder Birch Cedar`) or 2-hyphen (`retired-host-01`) term across `main` and `feature`                                   | Executed in scratch git repo (`--range main..HEAD`, at merge and after follow-up removal)                                         | Held: `--unified=2` overlapped both hunks in `git show`'s combined diff and caught both terms (exit 1)                                                                                                  |
| Attack 2: Trailing-hyphen terms (`retired-`, `word:acme-`) in `--range` when commit edits only the next line                                                         | `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs`                                                  | **Break**, finding 1                                                                                                                                                                                    |
| Attack 3: Spaced-hyphen terms (`Example - Fellowship`, `Alpha- Beta`) against a blank line (`\n\n`)                                                                  | `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs`                                                  | **Break**, finding 1                                                                                                                                                                                    |
| Attack 4: Merge commit resolving a conflict near a term already intact on `origin/main` (`--range main..HEAD`)                                                       | `node docs/reviews/phon-private-terms-wrap/repro/merge-preexisting-term.mjs`                                                      | **Break**, finding 3                                                                                                                                                                                    |
| Attack 5: Merge commit with blank context line under `diff.suppressBlankEmpty=true`                                                                                  | Executed in scratch git repo with `GIT_CONFIG_COUNT=1 diff.suppressBlankEmpty=true`                                               | Held: exit 0, blank context kept its 2-space prefix                                                                                                                                                     |
| Attack 6: Git config overrides (`diff.mnemonicPrefix=true`, `diff.noprefix=true`, `diff.relative=true`) and subdir invocation                                        | Executed in scratch git repo                                                                                                      | Held for `diff.mnemonicPrefix=true`, `diff.noprefix=true`, and subdir `--range` (all exit 1); `diff.relative=true` from subdir and subdir tree `git grep` exit-1 behavior are pre-existing at `5f39c28` |
| Attack 7: CR-only (`\r`) file line numbers and multi-occurrence reporting in tree mode                                                                               | `node docs/reviews/phon-private-terms-wrap/repro/cr-only-line-numbers.mjs`                                                        | **Break**, finding 4                                                                                                                                                                                    |
| Attack 8: Comment prefixes (`///`, `--`, `/* ... *`) and ReDoS benchmark (50k spaces + 20k `> ` prefixes)                                                            | `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs`; SQL `--`, block `/*`, and ReDoS ran in scratch script | **Break**, finding 2 (`///` missed in tree, `--range`, and `--stdin`); SQL `--`, block `/*`, and ReDoS (61 ms) held                                                                                     |
| Attack 9: `terms.txt` edge inputs (empty/comments-only, UTF-8 BOM + CRLF, `word:` multi-word boundaries, `foo--bar`, regex metacharacters, CR-only `terms.txt`)      | Executed in scratch git repo                                                                                                      | Held on empty, BOM+CRLF, `word:` multi-word, `foo--bar`, and regex metacharacters; CR-only `terms.txt` split on `\n` is pre-existing at `5f39c28`                                                       |
| Attack 10: Overlapping surrogate-pair emoji matches, top/bottom deletion around pre-existing term, multi-line deletion in 3-word term, diff-header-like file content | Executed in scratch git repo                                                                                                      | Held: emoji overlap, `mid3.md`, and `tricky.md` caught; `topdel.md` not falsely blamed                                                                                                                  |
| Attack 11: Spaces in filename, no-trailing-newline file, empty commit in `--range`                                                                                   | Executed in scratch git repo                                                                                                      | Held: term caught and empty commit ignored (trailing `\t` in git `+++` header for spaced filenames is pre-existing at `5f39c28`)                                                                        |
| Attack 12: Concurrency (concurrent runs / shared mutable state)                                                                                                      | Code inspection of `scripts/check-private-terms.mjs`                                                                              | Cleared: script is read-only over git and filesystem, holds no locks or shared temp files                                                                                                               |

**Overall:** Core wrap detection, clean multi-parent merge context overlap, `word:` trimming, and blank-context preservation hold across the tested edge inputs. Four breaks were proved by execution, all introduced in `ffce2c4`: two MEDIUM merge blockers (end-of-word hyphens causing `--range` false positives and blank-line matches, plus `///` triple-slash comments silently bypassing the check) and two LOW follow-ups (merge commits blaming a branch for a term already intact on `origin/main`, and wrong line numbers on CR-only files).

## Confirmed Issues

### 1. End-of-word hyphens attach a greedy optional `BREAK`, causing `--range` false positives and blank-line matches: MEDIUM

- **Location:** `scripts/check-private-terms.mjs:96-100`
- **Attribution:** Introduced by `ffce2c4` ("Find a private term of two or more words when a wrap parts them"). Confirmed via `git log --oneline --reverse -S"replaceAll('-'" 5f39c28..HEAD` (`ffce2c4`); at `5f39c28`, both cases in the repro exit 0.
- **Real-world trigger:** A private terms list containing a prefix term ending in a hyphen (such as `retired-` or `word:acme-` to guard a hostname or service prefix) or a name with a spaced hyphen (`Example - Fellowship`). Any commit editing an indented, quoted, list, or commented line directly below a pre-existing trailing-hyphen term fails `--range`, and prose with a blank line after a hyphen fails tree, `--range`, and `--stdin` checks.

**Evidence**: `scripts/check-private-terms.mjs:96-100`:

```js
const words = term.split(/\s+/u)
const body = words
  .map((each) => escapeRegExp(each).replaceAll('-', `-(?:${BREAK})?`))
  .join(`(?:${SPACE}+|${BREAK})`)
// The most line breaks one match can hold: one between each two words, and one after each hyphen.
const breaks = words.length - 1 + (term.match(/-/g)?.length ?? 0)
```

**Failure mode**: `replaceAll('-', ...)` appends `-(?:${BREAK})?` even when `-` is the final character of a word:

1. For a trailing-hyphen term (`retired-` or `word:acme-`), the greedy `(?:${BREAK})?` at the end of `body` consumes the newline and leading spaces/prefixes on the next line (`"retired-\n  "` or `"acme-\n "`). In `--range`, `lineOf(text, end - 1)` lands on that next line; if the commit added (or deleted a line above) that unrelated line while leaving the pre-existing term line untouched, `flush()` exits 1 and blames the commit.
2. For an end-of-word hyphen before whitespace (`Example - Fellowship` or `Alpha- Beta`), `-(?:${BREAK})?` sits directly before `(?:${SPACE}+|${BREAK})`, so the combined pattern consumes two consecutive line breaks (`-\n\n`) and matches across a blank line, violating the one-line-break contract.

Executed proof: `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs` exits 1 on HEAD with both failures (`--range` blames the unrelated edit for `retired-` and `word:acme-`; `--stdin` matches `Example -\n\nFellowship` and `Alpha-\n\nBeta`).

**Recommended fix**: Only allow an optional break after a hyphen that is not at the end of its word, and count only those internal hyphens in `breaks`:

```diff
     const words = term.split(/\s+/u)
     const body = words
-      .map((each) => escapeRegExp(each).replaceAll('-', `-(?:${BREAK})?`))
+      .map((each) => escapeRegExp(each).replace(/-(?!$)/g, `-(?:${BREAK})?`))
       .join(`(?:${SPACE}+|${BREAK})`)
-    // The most line breaks one match can hold: one between each two words, and one after each hyphen.
-    const breaks = words.length - 1 + (term.match(/-/g)?.length ?? 0)
+    const breaks =
+      words.length -
+      1 +
+      words.reduce((sum, each) => sum + (each.match(/-(?!$)/g)?.length ?? 0), 0)
```

**Remediation brief**

- **Design intent:** A term's words match across horizontal whitespace or at most one line break (`BREAK`), and an internal hyphen inside a word may also end a line before the remainder of that word. Trailing hyphens at the end of a term must not spill matches onto the next line, and hyphens before whitespace must rely on the word-join separator so blank lines still break a match.
- **Full surface:** `scripts/check-private-terms.mjs:96-100` (pattern and `breaks` calculation) and `scripts/check-private-terms.test.mjs` (add regression tests for trailing-hyphen `--range` isolation and hyphen-before-space across blank lines). No other file builds term patterns.
- **Must preserve:** Internal-hyphen wraps (`retired-\nhost-01`, `retired-\nhost-\n01`), consecutive hyphens (`foo-\n-bar`), leading hyphens (`-\nfoo`), single-break wraps across `Example -\nFellowship` and `Alpha-\nBeta`, and all 36 tests in `scripts/check-private-terms.test.mjs` (`pnpm test:scripts`).
- **Do not touch:** `SPACE`, `BREAK`, `scan()`, and the existing `SPLIT` table in `scripts/check-private-terms.test.mjs`.
- **Proof:** `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs` fails (exit 1) now and must exit 0 after the fix, alongside `pnpm test:scripts`.

### 2. Triple-slash (`///`) comments silently bypass wrapped-term detection: MEDIUM

- **Location:** `scripts/check-private-terms.mjs:84`
- **Attribution:** Introduced by `ffce2c4` ("Find a private term of two or more words when a wrap parts them"). Confirmed via `git log --oneline --reverse -S"const BREAK" 5f39c28..HEAD` (`ffce2c4`).
- **Real-world trigger:** A multi-word private term wrapped across `///` comment lines in TypeScript, Swift, Rust, or C# notes/code (for example `/// At Example\n/// Fellowship.`). MEDIUM, capped: consequence is a missed private term silently passing a public-repo privacy gate, but `///` prose comments are uncommon in this repo today; upgrade to HIGH if the repo adopts `///` doc comments (check via `git grep -n '^\s*///' -- ':!docs/reviews/'`, currently 1 line at `apps/app/src/env.d.ts:1`).

**Evidence**: `scripts/check-private-terms.mjs:84`:

```js
const SPACE = '[^\\S\\r\\n]'
const BREAK = `${SPACE}*(?:\\r\\n|[\\r\\n])${SPACE}*(?:(?:>|\\*|-|\\+|#|;|//|\\d+[.)])${SPACE}*)*`
```

**Failure mode**: The repeated prefix group matches `//` only in pairs (`//`, `////`). An odd run of slashes such as `///` consumes two slashes and fails on the third `/`, so `/// At Example\n/// Fellowship.` exits 0 in tree mode, `--range` mode, and `--stdin` mode.

Executed proof: `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs` fails (exit 1) on HEAD because tree mode, `--range`, and `--stdin` all return exit 0.

**Recommended fix**: Match any run of two or more slashes atomically with `/{2,}(?!/)` (the negative lookahead prevents exponential backtracking inside the outer `*` quantifier on long runs of `/`):

```diff
-const BREAK = `${SPACE}*(?:\\r\\n|[\\r\\n])${SPACE}*(?:(?:>|\\*|-|\\+|#|;|//|\\d+[.)])${SPACE}*)*`
+const BREAK = `${SPACE}*(?:\\r\\n|[\\r\\n])${SPACE}*(?:(?:>|\\*|-|\\+|#|;|/{2,}(?!/)|\\d+[.)])${SPACE}*)*`
```

**Remediation brief**

- **Design intent:** `BREAK` strips any run of quote, list, or comment line prefixes on a wrapped continuation line without matching a single leading `/` (such as a POSIX path) and without introducing super-linear regex backtracking.
- **Full surface:** `scripts/check-private-terms.mjs:84` (`BREAK`) and `scripts/check-private-terms.test.mjs` (add a `///` case to `SPLIT` and verify single `/` still does not match as a prefix).
- **Must preserve:** All existing prefix cases in `SPLIT` (`>`, `*`, `-`, `+`, `#`, `;`, `//`, `1.`, `2)`), single `/` not matching as a comment prefix, linear-time matching on long slash runs (never use bare `/{2,}` without `(?!/)`, which causes catastrophic backtracking inside `(?:...)*`), and all 36 tests in `scripts/check-private-terms.test.mjs` (`pnpm test:scripts`).
- **Do not touch:** `SPACE` and the other alternation tokens in `BREAK`.
- **Proof:** `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs` fails (exit 1) now and must exit 0 after the fix, alongside `pnpm test:scripts`.

### 3. Combined-diff merge parsing ignores parent columns, blaming a merge commit for a term already intact on `origin/main`: LOW

- **Location:** `scripts/check-private-terms.mjs:169-180, 202-213`
- **Attribution:** Introduced by `ffce2c4` ("Find a private term of two or more words when a wrap parts them") for wrapped matches and one-parent deletions (`columns.includes('-')`); confirmed via `git log --oneline --reverse -S"columns.includes" 5f39c28..HEAD` (`ffce2c4`) and by running the repro against `5f39c28`, where it exits 0. (Single-line terms inherited from parent 2 with `'+ '` were pre-existing at `5f39c28` via `line.startsWith('+')` and widened here to multi-line terms, `' +'` lines, and single-parent deletions.)
- **Real-world trigger:** A listed term already exists intact on `origin/main` (for instance, added to the private terms list retroactively after landing on `main`), and a feature branch that predates it merges `origin/main` with a conflict in the same hunk. Low attainability because `main` is gated before merge, and consequence is a false positive rather than a missed term.

**Evidence**: `scripts/check-private-terms.mjs:171-180, 206-213`:

```js
    const flush = () => {
      if (hunk.some(({ added, joined }) => added || joined)) {
        const text = hunk.map(({ line }) => line).join('\n')
        scan(`commit ${short}, ${file}`, text, (start, end) => {
          const lines = hunk.slice(lineOf(text, start) - 1, lineOf(text, end - 1))
          return lines.some(({ added }) => added) || lines.slice(1).some(({ joined }) => joined)
            ? ''
            : null
        })
      }
```

```js
      else if (width > 0 && line.length >= width && !line.startsWith('\\')) {
        const columns = line.slice(0, width)
        if (columns.includes('-')) removed = true
        else {
          hunk.push({ line: line.slice(width), added: columns.includes('+'), joined: removed })
          removed = false
        }
      }
```

**Failure mode**: Collapsing all `width` parent columns with `columns.includes('+')` and `columns.includes('-')` treats a line as added or joined whenever _any_ parent lacked it or dropped a line before it. When `main` already held `At Example\nFellowship.` intact while `feature` held `At Example\nspacer\nFellowship.` and conflicted on line 4, `git show` emits `- spacer` (column 0 only) and `  Fellowship.`. Setting `removed = true` globally marks `Fellowship.` as `joined: true`, so `--range main..HEAD` exits 1 and blames `feature`'s merge commit for a term already intact in `main`.

Executed proof: `node docs/reviews/phon-private-terms-wrap/repro/merge-preexisting-term.mjs` fails (exit 1) on HEAD.

**Recommended fix**: Track added and removed status per parent column, and attribute a match to the commit only when _every_ parent either lacked one of the match's lines (`columns[p] === '+'`) or had a deletion between its lines (`joined[p]`):

```diff
     let file = ''
     let width = 0
     let hunk = []
-    let removed = false
+    let removed = []
     const flush = () => {
-      if (hunk.some(({ added, joined }) => added || joined)) {
+      if (hunk.some(({ columns, joined }) => columns.includes('+') || joined.some(Boolean))) {
         const text = hunk.map(({ line }) => line).join('\n')
         scan(`commit ${short}, ${file}`, text, (start, end) => {
           const lines = hunk.slice(lineOf(text, start) - 1, lineOf(text, end - 1))
-          return lines.some(({ added }) => added) || lines.slice(1).some(({ joined }) => joined)
+          const created = Array.from(
+            { length: width },
+            (_, parent) =>
+              lines.some(({ columns }) => columns[parent] === '+') ||
+              lines.slice(1).some(({ joined }) => joined[parent]),
+          ).every(Boolean)
+          return created
             ? ''
             : null
         })
       }
       hunk = []
-      removed = false
+      removed = []
     }
@@ -201,13 +207,17 @@
       } else if (/^@{2,} /.test(line)) {
         flush()
         width = line.match(/^@+/)[0].length - 1
+        removed = Array(width).fill(false)
       } else if (width === 0 && line.startsWith('+++ ')) file = line.replace(/^\+\+\+ (b\/)?/, '')
       else if (width > 0 && line.length >= width && !line.startsWith('\\')) {
         const columns = line.slice(0, width)
-        if (columns.includes('-')) removed = true
-        else {
-          hunk.push({ line: line.slice(width), added: columns.includes('+'), joined: removed })
-          removed = false
+        if (columns.includes('-')) {
+          for (let parent = 0; parent < width; parent++)
+            if (columns[parent] === '-') removed[parent] = true
+        } else {
+          hunk.push({ line: line.slice(width), columns, joined: removed })
+          removed = Array(width).fill(false)
         }
       }
```

**Remediation brief**

- **Design intent:** A commit owns a match in its diff hunk iff the match did not already exist contiguously in any of its parents. For single-parent commits (`width === 1`), this reduces to the existing `added || joined` check. For merges (`width >= 2`), a term newly created by combining parts from different parents (such as `Alder` from parent 2, unchanged `Birch`, and `Cedar` from parent 1) or by deleting separating lines in all parents has a `+` or `-` in every parent column, whereas a term inherited intact from one parent has a clean column for that parent (and if that parent is on the PR branch, that parent's own commit in `commits` is still scanned and blamed).
- **Full surface:** `scripts/check-private-terms.mjs:169-214` and `scripts/check-private-terms.test.mjs` (add regression tests for both keeping a pre-existing term from `main` during a conflict merge and a clean auto-merge joining a 3-word term across two parents).
- **Must preserve:** Accumulating `removed[parent]` across consecutive `-` lines (e.g. `- main` followed by ` -side`) without overwriting earlier parents' flags; catching clean merges that combine parts from both parents (`Alder` + `Birch` + `Cedar`); catching conflict resolutions that join parts by dropping lines in both parents (`scripts/check-private-terms.test.mjs:225-242`); single-parent commits (`width === 1`); and all 36 tests in `scripts/check-private-terms.test.mjs` (`pnpm test:scripts`).
- **Do not touch:** `git diff-tree` path checking (`scripts/check-private-terms.mjs:158-168`) and `-c diff.suppressBlankEmpty=false` (`scripts/check-private-terms.mjs:184-185`).
- **Proof:** `node docs/reviews/phon-private-terms-wrap/repro/merge-preexisting-term.mjs` fails (exit 1) now and must exit 0 after the fix, alongside `pnpm test:scripts`.

### 4. `lineOf()` counts only `\n`, misreporting line numbers and suppressing later matches in CR-only (`\r`) files: LOW

- **Location:** `scripts/check-private-terms.mjs:126-130, 220`
- **Attribution:** Introduced by `ffce2c4` ("Find a private term of two or more words when a wrap parts them"), which added CR support in `BREAK` and introduced `lineOf` (`git log --oneline --reverse -S"const lineOf" 5f39c28..HEAD` -> `ffce2c4`).
- **Real-world trigger:** A tracked text file with classic CR-only (`\r`) line endings containing a private term after line 1. Rare on modern systems, and the check still exits 1 and names the file; impact is limited to wrong line numbers and collapsed duplicate findings in the report.

**Evidence**: `scripts/check-private-terms.mjs:126-130, 219-220`:

```js
const lineOf = (text, index) => {
  let line = 1
  for (let at = text.indexOf('\n'); at !== -1 && at < index; at = text.indexOf('\n', at + 1)) line++
  return line
}
```

```js
const text = readFileSync(file, 'utf8')
scan(file, text, (start) => `:${lineOf(text, start)}`)
```

**Failure mode**: `BREAK` matches CR (`\r`) line breaks, so tree mode finds wrapped terms in CR-only files, but `lineOf()` only counts `\n`. Every match in `one\rtwo\rAt Example\rFellowship.\rfive\rAt Example\rFellowship.\r` gets `:1`, reporting `cr.md:1` instead of `cr.md:3` and suppressing `cr.md:6` via `named.has(':1')`.

Executed proof: `node docs/reviews/phon-private-terms-wrap/repro/cr-only-line-numbers.mjs` fails (exit 1) on HEAD (`cr.md:1` printed, `cr.md:3` and `cr.md:6` absent).

**Recommended fix**: Keep `lineOf` LF-only for `--range` hunk indexing, and count `\r\n`, `\n`, and bare `\r` in tree mode:

```diff
 const lineOf = (text, index) => {
   let line = 1
   for (let at = text.indexOf('\n'); at !== -1 && at < index; at = text.indexOf('\n', at + 1)) line++
   return line
 }
+const fileLineOf = (text, index) => {
+  let line = 1
+  for (let at = 0; at < index; at++) {
+    if (text[at] === '\n' || (text[at] === '\r' && text[at + 1] !== '\n')) line++
+  }
+  return line
+}
@@ -217,7 +224,7 @@
   for (const file of git('grep', '-I', '-z', '--name-only', '-e', '', '--', '.', ':!pnpm-lock.yaml')
     .split('\0')
     .filter(Boolean)) {
     const text = readFileSync(file, 'utf8')
-    scan(file, text, (start) => `:${lineOf(text, start)}`)
+    scan(file, text, (start) => `:${fileLineOf(text, start)}`)
   }
 }
```

**Remediation brief**

- **Design intent:** Tree mode reports 1-based file line numbers matching the three line-break kinds `BREAK` accepts (`\r\n`, `\n`, `\r`). By contrast, `flush()` in `--range` mode indexes into `hunk`, which is built from `git show`'s `\n`-delimited lines, so `flush()` must continue counting only `\n` (otherwise a bare `\r` inside a single `hunk` entry would shift the slice past `hunk.length` and silently miss a CR-only commit in `--range`).
- **Full surface:** `scripts/check-private-terms.mjs:126-130, 220` and `scripts/check-private-terms.test.mjs` (add a CR-only tree test and a CR-only `--range` test).
- **Must preserve:** LF and CRLF line numbers in tree mode (`break.md`, `crlf.md`, `three.md`, `words.md`), `--range` detection on CR-only files (via untouched LF-only `lineOf` in `flush()`), and all 36 tests in `scripts/check-private-terms.test.mjs` (`pnpm test:scripts`).
- **Do not touch:** `lineOf` call in `flush()` (`scripts/check-private-terms.mjs:175`) and `git(...).split('\n')` (`scripts/check-private-terms.mjs:193`).
- **Proof:** `node docs/reviews/phon-private-terms-wrap/repro/cr-only-line-numbers.mjs` fails (exit 1) now and must exit 0 after the fix, alongside `pnpm test:scripts`.

## Reviewed and Dismissed

- held: Clean 2-parent auto-merge joining `Alder Birch Cedar` (`breaks = 2`) and `retired-host-01` (`breaks = 2`) across `main` and `feature`: ran in scratch git repo (`--range main..HEAD`, both at the merge commit and after a follow-up removal commit); `--unified=2` merged both hunks in `git show`'s combined diff and exited 1 as expected.
- held: Merge commit with blank context line under `diff.suppressBlankEmpty=true`: ran in scratch git repo with `GIT_CONFIG_COUNT=1 diff.suppressBlankEmpty=true`; exited 0 with no false positive.
- held: Git config overrides `diff.mnemonicPrefix=true`, `diff.noprefix=true`, and `--range` invoked from a subdirectory: ran in scratch git repo; all exited 1 and caught the wrapped term. (`diff.relative=true` from a subdirectory and `git grep` exiting 1 from an empty subdirectory in tree mode are pre-existing at `5f39c28`, untouched here.)
- held: SQL `--` comments, block comment `/* ... *` wraps, and ReDoS resistance on 50,000 spaces plus 20,000 repeated `> ` prefixes: ran in scratch script; `--` and `/*` caught the wrapped term (exit 1) and the 50k/20k non-matching input finished in 61 ms (exit 0).
- held: `terms.txt` edge inputs (empty/comments-only file with `context = 0`, UTF-8 BOM + CRLF, `word: Example Fellowship` boundaries, `foo--bar` consecutive hyphens, regex metacharacters `a.b (c)`): ran in scratch git repo; all produced the expected exit status and findings. (CR-only `terms.txt` splitting on `\n` is pre-existing at `5f39c28` and synthetic.)
- held: Overlapping surrogate-pair emoji matches (`🔥\n🔥\n🔥`), deleting lines directly above and below a pre-existing term (`topdel.md`), deleting multiple lines inside a 3-word term (`mid3.md`), and file content starting with `diff --git`, `@@`, `+++`, and `\ No newline at end of file` (`tricky.md`): ran in scratch git repo; all handled cleanly with no false positive on `topdel.md`.
- held: Spaces in filename, file with no trailing newline, and empty commit in `--range`: ran in scratch git repo; term was caught and empty commit ignored. (Git's trailing `\t` in `+++` for filenames with spaces is pre-existing at `5f39c28`.)
- cleared: `scripts/check-private-terms.mjs:1-226` concurrency: script is strictly read-only against git and the filesystem with no shared temp files or mutable state, so concurrent runs cannot interfere.

## Verdict

Four proven breaks: 2 MEDIUM (merge blockers: findings 1 and 2) and 2 LOW (follow-ups: findings 3 and 4). No CRITICAL or HIGH breaks. Note also that committed `docs/reviews/phon-private-terms-wrap/pre-pr-review-1.md` currently fails `pnpm lint` (`biome check .`) on its markdown table formatting and will need formatting before CI passes.

## Remediation: 2026-12-23

| Finding    | Commit                                                   | Proof                                                                                                                                                                                                                             | Comments added                             | Verify verdict                                               |
| ---------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| 1 (MEDIUM) | `a97de72` let a break follow only a hyphen inside a word | red→green: `pnpm exec vitest run scripts/check-private-terms.test.mjs -t 'hyphen inside a word'`, and `node docs/reviews/phon-private-terms-wrap/repro/trailing-and-spaced-hyphen.mjs` exit 1 then 0                              | 0 (one existing comment reworded to match) | fixed                                                        |
| 2 (MEDIUM) | `d13892a` read a run of slashes as one comment prefix    | red→green: the `triple.ts` row of `SPLIT` in the tree, range and stdin tests, and `node docs/reviews/phon-private-terms-wrap/repro/triple-slash-comment.mjs` exit 1 then 0; the slash test goes red on a bare `/{2,}` and on `/+` | 0                                          | fixed                                                        |
| 3 (LOW)    | not worked                                               |                                                                                                                                                                                                                                   |                                            | deferred: false alarm only                                   |
| 4 (LOW)    | not worked                                               |                                                                                                                                                                                                                                   |                                            | deferred: line number only, in a file with CR-only line ends |

Both fixes were proved by execution in the real runner, and the script suite (38 tests in the file) passes after each.

## Approach decisions

- Hyphen breaks: only a hyphen with a character after it in the same word may end a line, and only those hyphens count toward the range context. A hyphen at a word end relies on the break between words.
- Slash prefix: a run of two or more slashes is one prefix, `/{2,}(?!/)`, so the repeated prefix group reads a run one way only and stays linear.
