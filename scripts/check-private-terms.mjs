#!/usr/bin/env node
// Fails when the tree, a range of commits, or text on stdin holds what the public repository rule
// (.claude/rules/public-repository.md) keeps out:
//
// - a term from the maintainer's private list. The list lives outside the repository, at PRIVATE_TERMS_FILE or
//   ~/.config/phon/private-terms.txt, because it names what it guards. Where no list exists, as in a contributor's
//   clone, the check notes that and skips the terms.
// - an IP address that could be a real machine's, with or without a list: an IPv4 address outside the RFC 5737
//   documentation ranges and loopback, or an IPv6 address outside 2001:db8::/32 (RFC 3849) and loopback.
//
// A finding names where it is, never the term or the address.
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
import { isIPv6 } from 'node:net'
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
const listExists = existsSync(termsFile)
if (!listExists) {
  console.error(
    `check:private: no private terms file at ${termsFile}, so its terms were not checked.`,
  )
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A hard wrap, an editor or a paste can part a term's words, so the words match across a run of white space other
// than a line break (spaces, a tab, a no-break space), or across one line break with any white space around it and the
// prefixes that start a wrapped line in a quote, a list or a comment after it. A hyphen in a term may end a line too.
const SPACE = '[^\\S\\r\\n]'
const BREAK = `${SPACE}*(?:\\r\\n|[\\r\\n])${SPACE}*(?:(?:>|\\*|-|\\+|#|;|/{2,}(?!/)|\\d+[.)])${SPACE}*)*`
const terms = (listExists ? readFileSync(termsFile, 'utf8') : '')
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

// A string escape, such as a written \n, or a colour code after a written escape character, whose letters are no part
// of the text after it.
const stringEscape =
  /\\(?:(?:x1[bB]|u001[bB]|033|e)\[[0-9;]*m|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|[abefnrtv0])/g
// What the IPv4 check reads in place of an escape, so it knows that a number there may still be part of a name.
const escaped = '\0'
const withoutEscapes = (text) => text.replace(stringEscape, escaped)
// The text with its percent-encoded ASCII characters read, as a URL inside another URL's query holds them
// (`http%3A%2F%2F<ip>%3A8081`), and those of a URL encoded twice.
const percentDecoded = (text) => {
  let decoded = text
  for (let pass = 0; pass < 3; pass++)
    decoded = decoded.replace(/%([0-7][0-9A-Fa-f])/g, (_, code) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    )
  return decoded
}

const isQuad = (labels) =>
  labels.length === 4 && labels.every((label) => label.length <= 3 && Number(label) <= 255)

// A dotted quad is exactly four numbers in a row within a run of dotted labels, or five where the last can be a port,
// as macOS prints an address in `netstat` and `tcpdump` (`192.0.2.1.443`). A longer row is no address, and a label
// holding a letter is a name beside it, as in `node1.<ip>.nip.io`. A number at the end of a row that `-`, `_` or a
// letter joins to a name may be part of that name instead (`worker-2.<ip>`, `<ip>.1-a.nip.io`), so the row is read both
// with and without it. Five numbers after a name are the name's number and an address where the last four can be one,
// not an address and its port (`web-1.<ip>`, `web.1.<ip>`). A run's first label `v1` is a version mark whose
// number counts as one of the row's (`v1.10.0.0.1`), unless something that joins a host name or a path comes before it.
// One straight after a browser's product token in a user agent, such as `Chrome/`, is a version, and one after
// `section-`, `section ` or a standard's name is a section of it.
const dottedRun = /[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*/g
const versionMark = /^[vV]\d+$/
const joinsName = /[-_\p{L}\p{N}]/u
const joinsHost = /[-_/@\\\p{L}\p{N}]/u
const numbersNoHost =
  /\b(?:(?:Chrome|Chromium|CriOS|Edg|HeadlessChrome|OPR)\/|[Ss]ection[- ]|OpenID Connect Core )$/
// Two made-up versions that a commit on `main` holds without a "v". They pass as they stand, so that a branch that takes
// `main` in passes too. Write a new one with a "v" instead of adding it here.
const versionsOnMain = new Set(['1.2.3.4.5', '10.0.0.1.2'])
const dottedQuads = function* (text) {
  for (const { 0: run, index } of text.matchAll(dottedRun)) {
    const labels = run.split('.')
    const before = text[index - 1] ?? ''
    const marked = versionMark.test(labels[0]) && !joinsHost.test(before)
    let from = -1
    for (let at = 0; at <= labels.length; at++) {
      if (at < labels.length && (/^\d+$/.test(labels[at]) || (at === 0 && marked))) {
        if (from < 0) from = at
        continue
      }
      if (from < 0) continue
      const joined = from === 0 && (joinsName.test(before) || before === escaped)
      const named = joined || (from > 0 && at - from === 5)
      const heads = named ? [from, from + 1] : [from]
      const tails =
        at === labels.length && joinsName.test(text[index + run.length] ?? '') ? [at, at - 1] : [at]
      for (const head of heads) {
        for (const tail of tails) {
          const quad = labels.slice(head, Math.min(tail, head + 4))
          if (!isQuad(quad) || tail - head > 5 || (head === 0 && marked)) continue
          if (tail - head === 5) {
            if (Number(labels[tail - 1]) > 65535) continue
            if (versionsOnMain.has(labels.slice(head, tail).join('.'))) continue
            if (named && head === from && isQuad(labels.slice(head + 1, tail))) continue
          }
          if (head === 0 && numbersNoHost.test(text.slice(Math.max(0, index - 30), index))) continue
          yield quad.map(Number)
        }
      }
      from = -1
    }
  }
}
// RFC 5737's three documentation ranges, loopback, 0.0.0.0, and 240.0.0.0/4, which is reserved and no machine has.
const allowedIPv4 = ([a, b, c, d]) =>
  (a === 192 && b === 0 && c === 2) ||
  (a === 198 && b === 51 && c === 100) ||
  (a === 203 && b === 0 && c === 113) ||
  a === 127 ||
  a >= 240 ||
  (a === 0 && b === 0 && c === 0 && d === 0)
const holdsIPv4 = (text) => {
  // Read as it is too, since a backslash can part a Windows path, as in `\\v2.<ip>\share`.
  for (const each of new Set([text, withoutEscapes(text), withoutEscapes(percentDecoded(text))]))
    for (const quad of dottedQuads(each)) if (!allowedIPv4(quad)) return true
  return false
}

// A run of hex digits and colons, with the dotted quad that may end an IPv6 address, as in `::ffff:127.0.0.1`. After
// `::ffff:` a port may follow the quad after a dot.
const colonRun =
  /[0-9A-Fa-f:]{2,}(?:(?:\.\d{1,3}){3}(?![\p{L}\p{N}]|\.\d)|(?<=::[Ff]{4}:\d{1,3})(?:\.\d{1,3}){3}(?=\.\d{1,5}(?![\p{L}\p{N}]|\.\d)))?/gu
const joinsWord = /[\p{L}\p{N}]/u
// A run without its last part, or its first: a port, a key (`ip6:<address>`), or the start of a word.
const withoutTail = (run) => run.slice(0, run.lastIndexOf(':') + 1).replace(/(?<!:):$/, '')
const withoutHead = (run) => run.replace(/^[^:]*/, '').replace(/^:(?!:)/, '')
// A run before its last `::`, or after its first, where that `::` may end a word or a workflow command.
const beforeScope = (run) => run.slice(0, Math.max(0, run.lastIndexOf('::')))
const afterScope = (run) => run.slice(run.indexOf('::') + 2)
// The IPv6 addresses a run can be read as. A run that stands alone and is an address is only that. Any other is read
// with and without what each end may hold: a port, a key, a word, or the `::` of `::add-mask::<address>`. Such a
// reading that joins a word, or that a cut leaves with `::` at an end, is an address only with a single colon in it, so
// a scope, a CSS pseudo-element or a workflow command (`std::fs`, `a::before`, `::error line=1::`) is none.
const ipv6Readings = (run, before, after) => {
  if (!run.includes('::') && run.split(':').length < 8) return []
  const joinedHead = joinsWord.test(before)
  const joinedTail =
    joinsWord.test(after[0] ?? '') ||
    (run.startsWith('::') && /^-\p{L}/u.test(after)) ||
    (before === '=' && /^\d+::$/.test(run))
  if (!joinedHead && !joinedTail && isIPv6(run)) return [run]
  const readings = []
  for (const head of [run, withoutHead(run), afterScope(run)])
    for (const reading of [head, withoutTail(head), beforeScope(head)]) {
      const partOfWord =
        (joinedHead && head === run) || (joinedTail && reading === head) || /^::|::$/.test(reading)
      if (isIPv6(reading) && (!partOfWord || /[^:]:[^:]/.test(reading))) readings.push(reading)
    }
  return readings
}
// Whether an address, in the form a URL gives it, names no machine: the unspecified address, loopback, the bare start
// of a mapped IPv4 address or one that maps an allowed IPv4 address, and `fe80::1`, which every Mac gives its loopback.
const namesNoMachine = (address) => {
  if (['::', '::1', '::ffff', 'fe80::1'].includes(address)) return true
  const mapped = address.match(/^::ffff:([0-9a-f]+):([0-9a-f]+)$/)
  if (mapped === null) return false
  const [high, low] = mapped.slice(1).map((group) => Number.parseInt(group, 16))
  return allowedIPv4([high >> 8, high & 255, low >> 8, low & 255])
}
const holdsIPv6 = (text) => {
  const plain = withoutEscapes(percentDecoded(text))
  if (!/::|(?::[0-9A-Fa-f]+){7}/.test(plain)) return false
  for (const { 0: run, index } of plain.matchAll(colonRun)) {
    const end = index + run.length
    const addresses = ipv6Readings(run, plain[index - 1] ?? '', plain.slice(end, end + 2)).map(
      (reading) => new URL(`http://[${reading}]`).hostname.slice(1, -1),
    )
    if (addresses.some((each) => each.startsWith('2001:db8:'))) continue
    if (!addresses.every(namesNoMachine)) return true
  }
  return false
}

const found = []
const scanAddresses = (where, text) => {
  if (holdsIPv4(text)) found.push(`${where} holds an IP address outside the documentation ranges`)
  if (holdsIPv6(text)) found.push(`${where} holds an IPv6 address outside 2001:db8::/32`)
}
// A path as a finding shows it. One that holds an address or a term is not shown, since the output of a check can be
// public.
const shown = (path) => {
  if (holdsIPv4(path) || holdsIPv6(path)) return '(a name that holds an address)'
  return terms.some(({ pattern }) => path.search(pattern) >= 0)
    ? '(a name that holds a term)'
    : path
}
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
  const text = readFileSync(0, 'utf8')
  scan('stdin', text)
  scanAddresses('stdin', text)
} else if (range !== undefined) {
  // Each hunk shows the lines of the new file around what the commit changed, as many on each side as one match can
  // span, so a term whose one part the commit adds beside a part it leaves unchanged is found. A match is the commit's
  // when it takes in a line the commit added, or spans the place of lines the commit removed, which can join a term's
  // parts with nothing added.
  const context = Math.max(0, ...terms.map(({ breaks }) => breaks))
  for (const sha of commits) {
    const short = sha.slice(0, 7)
    for (const [where, format] of [
      [`commit ${short}'s message`, '%B'],
      [`commit ${short}'s author and committer`, '%an <%ae>%n%cn <%ce>'],
    ]) {
      const text = git('show', '-s', `--format=${format}`, sha)
      scan(where, text)
      scanAddresses(where, text)
    }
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
      scan(`commit ${short}, path ${shown(path)}`, path)
      scanAddresses(`commit ${short}, path ${shown(path)}`, path)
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
        // An address stands on one line. In a merge, a line only one parent lacks comes from the other, so it is read
        // in its own commit, or is already in the history the range starts from.
        const own = hunk.filter(({ own }) => own).map(({ line }) => line)
        scanAddresses(`commit ${short}, ${file}`, own.join('\n'))
      }
      hunk = []
      removed = false
    }
    // A merge's combined diff gives each line one column for each parent, so the hunk header's @ count less one is the
    // width of the columns. A line with a - in them is not in the new file, and one with a + is added. A blank context
    // line keeps its column even where git is set to print it empty, so two words a blank line parts stay apart.
    // A path keeps its letters, where git would print one outside ASCII as a code, so a term in it is seen.
    for (const line of git(
      '-c',
      'diff.suppressBlankEmpty=false',
      '-c',
      'core.quotePath=false',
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
      } else if (width === 0 && line.startsWith('+++ '))
        file = shown(line.replace(/^\+\+\+ (b\/)?/, ''))
      else if (width > 0 && line.length >= width && !line.startsWith('\\')) {
        const columns = line.slice(0, width)
        if (columns.includes('-')) removed = true
        else {
          hunk.push({
            line: line.slice(width),
            added: columns.includes('+'),
            own: /^\++$/.test(columns),
            joined: removed,
          })
          removed = false
        }
      }
    }
    flush()
  }
} else {
  for (const file of git('ls-files', '-z').split('\0').filter(Boolean)) {
    scan(`path ${shown(file)}`, file)
    scanAddresses(`path ${shown(file)}`, file)
  }
  for (const file of git('grep', '-I', '-z', '--name-only', '-e', '', '--', '.', ':!pnpm-lock.yaml')
    .split('\0')
    .filter(Boolean)) {
    const text = readFileSync(file, 'utf8')
    scan(shown(file), text, (start) => `:${lineOf(text, start)}`)
    for (const [index, line] of text.split('\n').entries())
      scanAddresses(`${shown(file)}:${index + 1}`, line)
  }
}

if (found.length > 0) {
  for (const each of new Set(found)) console.error(`check:private: ${each}`)
  process.exit(1)
}
