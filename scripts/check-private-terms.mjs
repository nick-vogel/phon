#!/usr/bin/env node
// Fails when the tree, a range of commits, or text on stdin holds a term from the maintainer's private list
// (.claude/rules/public-repository.md). The list lives outside the repository, at PRIVATE_TERMS_FILE or
// ~/.config/phon/private-terms.txt, because it names what it guards. Where no list exists, as in a
// contributor's clone, the check notes that and passes.
//
//   node scripts/check-private-terms.mjs                 every tracked text file of the working tree
//   node scripts/check-private-terms.mjs --range A..B    each line the commits in A..B add, their messages, and their
//                                                        author and committer names and addresses
//   node scripts/check-private-terms.mjs --stdin         the text on stdin, such as a pull request's title and body
//
// The list holds one term to a line, found in any letter case. A line that starts with # is a comment. A line
// "word:<term>" is found only where no letter, digit or underscore stands right before or after the term. The words of
// a term are found with any white space between them, or one line break and the prefix of a quote, a list or a comment
// on the next line, so a hard wrap does not hide a name.
//
// Binary files are not read: a term inside an image's bytes is outside what this check can see.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const refuse = (problem) => {
  console.error(`check:private: ${problem}`)
  process.exit(2)
}
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 })
let parsed
try {
  parsed = parseArgs({
    options: {
      stdin: { type: 'boolean', multiple: true },
      range: { type: 'string', multiple: true },
    },
    tokens: true,
  })
} catch (error) {
  refuse(error instanceof Error ? error.message : String(error))
}
const stdins = parsed.values.stdin ?? []
const ranges = parsed.values.range ?? []
if (parsed.tokens.some((token) => token.kind === 'option-terminator'))
  refuse('"--" is not taken: pass the flags straight to the check')
if (stdins.length > 1 || ranges.length > 1) refuse('pass --stdin or --range once')
if (stdins.length > 0 && ranges.length > 0) refuse('pass --stdin or --range, not both')
const range = ranges[0]
if (range === '') refuse('--range needs a range, such as origin/main..HEAD')
if (range?.startsWith('-')) refuse(`--range ${range} is no range: a range cannot start with "-"`)
let commits = []
if (range !== undefined) {
  try {
    commits = execFileSync('git', ['rev-list', '--end-of-options', range], {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .split('\n')
      .filter(Boolean)
  } catch (error) {
    refuse(
      `git cannot read --range ${range}: ${
        ((lines) => lines.find((line) => /^(fatal|error):/.test(line)) ?? lines[0])(
          String(error.stderr ?? '')
            .trim()
            .split('\n'),
        ) || error.code
      }`,
    )
  }
}

const termsFile =
  process.env.PRIVATE_TERMS_FILE || join(homedir(), '.config/phon/private-terms.txt')
if (!existsSync(termsFile)) {
  console.error(`check:private: no private terms file at ${termsFile}, so nothing was checked.`)
  process.exit(0)
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A hard wrap, an editor or a paste can part a term's words, so the words match across a run of white space other
// than a line break (spaces, a tab, a no-break space), or across one line break with any white space around it and the
// prefixes that start a wrapped line in a quote, a list or a comment after it. A hyphen in a term may end a line too.
const SPACE = '[^\\S\\r\\n]'
const BREAK = `${SPACE}*(?:\\r\\n|[\\r\\n])${SPACE}*(?:(?:>|\\*|-|\\+|#|;|/{2,}(?!/)|\\d+[.)])${SPACE}*)*`
const terms = readFileSync(termsFile, 'utf8')
  .split('\n')
  .map((line, index) => ({ line: line.trim(), number: index + 1 }))
  .filter(({ line }) => line !== '' && !line.startsWith('#'))
  .map(({ line, number }) => {
    const word = line.startsWith('word:')
    const term = word ? line.slice('word:'.length).trim() : line
    if (term === '') refuse(`line ${number} of ${termsFile} has "word:" with no term after it`)
    const words = term.split(/\s+/u)
    const body = words
      .map((each) => escapeRegExp(each).replace(/-(?!$)/g, `-(?:${BREAK})?`))
      .join(`(?:${SPACE}+|${BREAK})`)
    // The most line breaks one match can hold: one between each two words, and one after each hyphen inside a word.
    const breaks = words.length - 1 + (term.match(/-(?!\s|$)/g)?.length ?? 0)
    return {
      number,
      breaks,
      pattern: new RegExp(word ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, 'giu'),
    }
  })

const found = []
// `place` turns a match's start and end in `text` into the text that follows `where` in the finding, such as a line
// number, or null to skip a match. Each place is named once for each term.
const scan = (where, text, place = () => '') => {
  for (const { number, pattern } of terms) {
    const named = new Set()
    pattern.lastIndex = 0
    for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
      const at = place(match.index, match.index + match[0].length)
      if (at === null) {
        pattern.lastIndex = match.index + (text.codePointAt(match.index) > 0xffff ? 2 : 1)
        continue
      }
      if (named.has(at)) continue
      named.add(at)
      found.push(`${where}${at} holds the term on line ${number} of ${termsFile}`)
    }
  }
}
const lineOf = (text, index) => {
  let line = 1
  for (let at = text.indexOf('\n'); at !== -1 && at < index; at = text.indexOf('\n', at + 1)) line++
  return line
}

if (stdins.length > 0) {
  scan('stdin', readFileSync(0, 'utf8'))
} else if (range !== undefined) {
  // Each hunk shows the lines of the new file around what the commit changed, as many on each side as one match can
  // span, so a term whose one part the commit adds beside a part it leaves unchanged is found. A match is the commit's
  // when it takes in a line the commit added, or spans the place of lines the commit removed, which can join a term's
  // parts with nothing added.
  const context = Math.max(0, ...terms.map(({ breaks }) => breaks))
  for (const sha of commits) {
    const short = sha.slice(0, 7)
    scan(`commit ${short}'s message`, git('show', '-s', '--format=%B', sha))
    scan(
      `commit ${short}'s author and committer`,
      git('show', '-s', '--format=%an <%ae>%n%cn <%ce>', sha),
    )
    for (const path of git(
      'diff-tree',
      '--no-commit-id',
      '--name-only',
      '--diff-filter=AMCR',
      '-r',
      '-z',
      '--root',
      '-c',
      sha,
    )
      .split('\0')
      .filter(Boolean)) {
      scan(`commit ${short}, path ${path}`, path)
    }
    let file = ''
    let width = 0
    let hunk = []
    let removed = false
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
      hunk = []
      removed = false
    }
    // A merge's combined diff gives each line one column for each parent, so the hunk header's @ count less one is the
    // width of the columns. A line with a - in them is not in the new file, and one with a + is added. A blank context
    // line keeps its column even where git is set to print it empty, so two words a blank line parts stay apart.
    for (const line of git(
      '-c',
      'diff.suppressBlankEmpty=false',
      'show',
      '--root',
      '--format=',
      `--unified=${context}`,
      '--no-color',
      '--no-ext-diff',
      sha,
    ).split('\n')) {
      if (line.startsWith('diff ')) {
        flush()
        file = ''
        width = 0
      } else if (/^@{2,} /.test(line)) {
        flush()
        width = line.match(/^@+/)[0].length - 1
      } else if (width === 0 && line.startsWith('+++ ')) file = line.replace(/^\+\+\+ (b\/)?/, '')
      else if (width > 0 && line.length >= width && !line.startsWith('\\')) {
        const columns = line.slice(0, width)
        if (columns.includes('-')) removed = true
        else {
          hunk.push({ line: line.slice(width), added: columns.includes('+'), joined: removed })
          removed = false
        }
      }
    }
    flush()
  }
} else {
  for (const file of git('ls-files', '-z').split('\0').filter(Boolean)) scan(`path ${file}`, file)
  for (const file of git('grep', '-I', '-z', '--name-only', '-e', '', '--', '.', ':!pnpm-lock.yaml')
    .split('\0')
    .filter(Boolean)) {
    const text = readFileSync(file, 'utf8')
    scan(file, text, (start) => `:${lineOf(text, start)}`)
  }
}

if (found.length > 0) {
  for (const each of found) console.error(`check:private: ${each}`)
  process.exit(1)
}
