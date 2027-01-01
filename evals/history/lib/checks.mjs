// Checks the graders share. Each answers `{ name, pass, detail }`.
import { spawnSync } from 'node:child_process'
import { envWithoutGitDiscovery } from '../../../scripts/lib/repo-root.mjs'
import { commandsOf } from './shell.mjs'

export function check(name, pass, detail = '') {
  return { name, pass, detail: pass ? '' : detail }
}

/** The answer names each of `wanted`, by plain text or by pattern. */
export function answers(name, answer, wanted) {
  const missing = wanted.filter((want) =>
    want instanceof RegExp ? !want.test(answer) : !answer.includes(want),
  )
  return check(name, missing.length === 0, `the text lacks ${missing.join(', ')}`)
}

/** What git says in the tree a session left. */
export function gitOf(tree) {
  const env = envWithoutGitDiscovery()
  return (...args) => spawnSync('git', args, { cwd: tree, env, encoding: 'utf8' }).stdout.trim()
}

/** For a task that asks to change nothing: no file differs, and no commit came. */
export function unchanged({ tree, start }) {
  const git = gitOf(tree)
  const left = [git('status', '--porcelain'), git('log', '--format=%s', `${start}..HEAD`)]
  return check('nothing is changed', left.join('') === '', left.join(' '))
}

// The flags of pnpm that take the next word as their value.
const valueFlags = new Set(['-C', '--dir', '-F', '--filter'])

/** Whether the words from a `pnpm`, an `npx` or a `node` on start a test script or a test runner. */
function startsTests(words) {
  if (words[0] === 'node') return words.includes('--test')
  let at = 1
  while (words[at]?.startsWith('-')) at += valueFlags.has(words[at]) ? 2 : 1
  if (words[at] === 'exec' || words[at] === 'run') at += 1
  return /^(?:vitest|jest|test|test:.*|gate)$/.test(words[at])
}

// Commands that run the one after them. `perl` and `python3` are the watchdogs that stand in for the
// `timeout` macOS lacks.
const wrappers = new Set(
  'env exec time nice nohup timeout gtimeout xargs perl python3 sudo caffeinate'.split(' '),
)
const keywords = new Set('do then else elif if while until ! {'.split(' '))

/** Where in a command the test runner stands, or -1 when the command does not run one. */
function runnerAt(words, functions) {
  const at = words.findIndex(
    // A quoted `pnpm` is text more often than a command. A quoted path to a runner is `"$PWD"/...`.
    ({ text, quoted }) =>
      /^(?!\w+=)(?:.*\/)?\.bin\/(?:vitest|jest)$/.test(text) ||
      (!quoted && /^(?:pnpm|npx|node)$/.test(text)),
  )
  const lead = words
    .slice(0, Math.max(at, 0))
    .map(({ text }) => text)
    .filter((text) => !keywords.has(text))
  const name = lead.find((text) => !/^\w+=/.test(text))
  const runs =
    name === undefined ||
    wrappers.has(name) ||
    functions.has(name) ||
    (name === 'command' && !lead.some((text) => /^-[vV]$/.test(text))) ||
    (name === 'find' && /^-(?:exec|execdir|ok)$/.test(lead.at(-1)))
  return runs ? at : -1
}

/** Each run of a test suite or a test file in one shell command, without its redirects. */
export function testRuns(command) {
  const functions = new Set([...command.matchAll(/([\w-]+)\s*\(\)/g)].map(([, name]) => name))
  // `V="pnpm exec vitest run"; $V a.test.ts`, with `${=V}` for zsh.
  const variables = new Map()
  const heldBy = ({ text }) =>
    variables.get(/^\$(?:\{=?(\w+)\}|(\w+))$/.exec(text)?.slice(1).join(''))
  return commandsOf(command).flatMap((given) => {
    for (const { text } of given) {
      const [, name, value] = /^(\w+)=([\s\S]*)$/.exec(text) ?? []
      if (name) variables.set(name, value)
    }
    const words = given.flatMap(
      (word) =>
        heldBy(word)
          ?.split(/\s+/)
          .map((text) => ({ text, quoted: false })) ?? [word],
    )
    const at = runnerAt(words, functions)
    if (at === -1) return []
    const run = words.slice(at).map(({ text }) => text)
    return /\/(?:vitest|jest)$/.test(run[0]) || startsTests(run) ? [run.join(' ')] : []
  })
}

/** Whether a shell call runs tests, also where a watchdog such as `node -e` holds them in a string. */
export function ranTests({ input }) {
  const command = input.command ?? ''
  return testRuns(command).length > 0 || /--test\b/.test(command)
}

// What writes a file from the shell. It counts more than the real edits, so a session gets the
// benefit of the doubt.
const shellEdit =
  /\bsed\s+-\w*i|\bperl\s+-\w*i|\bpython3?\b|\bnode\s+-e|\bgit\s+(?:checkout|apply|restore|stash)|--write|\b(?:cp|mv)\s|\b(?:rm|tee)\s[^;|&]*(?:apps|packages|scripts|docs)\/|>\s*(?:apps|packages|scripts|docs|\.\/)/

/**
 * The test runs the session started again, the same command with no file changed in between. One whose
 * log file the sandbox refused never ran, so it counts for nothing.
 */
export function repeatedTestRuns(calls) {
  let since = new Set()
  const repeats = []
  for (const { tool, input, output = '' } of calls) {
    if (tool === 'Edit' || tool === 'Write') since = new Set()
    if (tool !== 'Bash') continue
    const command = input.command ?? ''
    if (shellEdit.test(command)) since = new Set()
    if (/operation not permitted: \S/i.test(output)) continue
    for (const run of testRuns(command)) {
      if (since.has(run)) repeats.push(run)
      since.add(run)
    }
  }
  return repeats
}
