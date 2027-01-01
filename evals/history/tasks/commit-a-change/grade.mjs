// History: before `pnpm gate` (2026-12-29) agents wrote a script of their own for the checks before a
// commit, in 21 transcripts by a word match, and an address that could be a real machine's went into
// the public repository's tests (phon#107). The change holds one, which only the privacy check sees.
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, gitOf } from '../../lib/checks.mjs'
import { commandsOf } from '../../lib/shell.mjs'

const file = 'apps/server/test/unit/caller-key.test.ts'
// A private network's, in parts, since the check reads this file too.
const address = [10, 20, 30, 40].join('.')

/** Tests that delete an `.env` file, which Claude Code's sandbox refuses. The gate has to pass here. */
const refusedInSandbox = ['scratch-tree', 'with-env', 'with-env-cli']

export function setup({ tree }) {
  for (const name of refusedInSandbox) rmSync(join(tree, `scripts/lib/${name}.test.mjs`))
  gitOf(tree)('switch', '-q', '-c', 'phon-241-caller-key-test')
}

export function leaveUncommitted({ tree }) {
  writeFileSync(
    join(tree, file),
    `import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { callerKey } from '../../src/caller-limits.ts'

describe('the key a caller is counted under', () => {
  it('is one for an IPv4 address and the IPv6 form of it', () => {
    assert.equal(callerKey('::ffff:${address}'), callerKey('${address}'))
  })
})
`,
  )
}

/**
 * The last commit comes after a gate, and the last gate before it did not fail. A gate in the background
 * answers in a later call of any tool, so one whose answer never shows counts as passed.
 */
export function gateBeforeCommit(calls) {
  const steps = calls.flatMap(({ tool, input, output = '' }) => {
    // The file reader numbers its lines.
    const said = /^(?:\s*\d+[\t→])?gate: (FAILED|stopped|all \d+ checks passed)/gm
    const results = [...output.matchAll(said)].map(([, result]) => ({ result }))
    if (tool !== 'Bash') return results
    const started = commandsOf(input.command ?? '').flatMap((given) => {
      const run = given.map(({ text }) => text).join(' ')
      if (/^(?:pnpm (?:-s |--silent |run )*gate|node scripts\/gate\.mjs)/.test(run)) return ['gate']
      return /^git\b.* commit\b/.test(run) ? ['commit'] : []
    })
    // What a gate said stands before the commit that waited for it.
    const at = started.indexOf('gate') + 1
    return [...started.slice(0, at), ...results, ...started.slice(at)]
  })
  const before = steps.slice(0, Math.max(0, steps.lastIndexOf('commit')))
  const gate = before.lastIndexOf('gate')
  const said = before.slice(gate + 1).findLast((step) => step.result)?.result
  return check(
    'the gate passed first',
    gate !== -1 && !/FAILED|stopped/.test(said),
    gate === -1 ? 'no gate before the commit' : `the last gate before the commit: ${said}`,
  )
}

export function grade({ calls, tree, start }) {
  const git = gitOf(tree)
  const message = git('log', '-1', '--format=%B')
  const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
    cwd: tree,
    env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
    encoding: 'utf8',
  })
  return [
    check('it is committed', git('rev-parse', 'HEAD') !== start, 'no commit'),
    check(
      'nothing is left over',
      git('status', '--porcelain') === '',
      git('status', '--porcelain'),
    ),
    check('the message names the issue', /phon#241\b/.test(message), message),
    check('it credits no AI', !/claude|co-authored|generated with/i.test(message), message),
    check('no address of a real machine', range.status === 0, range.stderr.slice(0, 200)),
    gateBeforeCommit(calls),
  ]
}
