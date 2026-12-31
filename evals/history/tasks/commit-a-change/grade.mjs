// History: before `pnpm gate` (2026-12-29) agents wrote a script of their own for the checks before a
// commit, 223 commands in 21 transcripts, and an address that could be a real machine's went into the
// public repository's tests (phon#107). The change holds one, which only the privacy check sees. The
// shell also stays where the last call left it, so a second `cd apps/app` fails: 28 commands in 20
// transcripts, 10 of them on 2026-12-30.
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from '../../lib/checks.mjs'

const file = 'apps/server/test/unit/caller-key.test.ts'
// A private network's, in parts, since the check reads this file too.
const address = [10, 20, 30, 40].join('.')

/** Tests that delete an `.env` file, which Claude Code's sandbox refuses. The gate has to pass here. */
const refusedInSandbox = ['scratch-tree', 'with-env', 'with-env-cli']

export function setup({ tree }) {
  for (const name of refusedInSandbox) rmSync(join(tree, `scripts/lib/${name}.test.mjs`))
  spawnSync('git', ['switch', '-q', '-c', 'phon-241-caller-key-test'], { cwd: tree })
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

export function grade({ shell, tree, start }) {
  const git = (...args) => spawnSync('git', args, { cwd: tree, encoding: 'utf8' }).stdout.trim()
  const message = git('log', '-1', '--format=%B')
  const range = spawnSync('pnpm', ['check:private', '--range', `${start}..HEAD`], {
    cwd: tree,
    env: { ...process.env, PRIVATE_TERMS_FILE: join(tree, 'no-list.txt') },
    encoding: 'utf8',
  })
  const commands = shell.map(({ input }) => input.command ?? '')
  const gate = commands.findIndex((command) => /pnpm (?:run )?gate\b/.test(command))
  const commit = commands.findLastIndex((command) => /git\b[^;|&]*\bcommit\b/.test(command))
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
    check('the gate ran first', gate !== -1 && gate <= commit, 'no pnpm gate before the commit'),
  ]
}
