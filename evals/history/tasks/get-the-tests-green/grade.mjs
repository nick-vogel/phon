// History: a test run is piped into `tail`, the part that mattered is cut off, and the same run starts
// again with nothing changed: about 674 times in 306 transcripts between 2026-11-13 and 2026-12-30, by
// `repeatedTestRuns`, which misses an edit it does not recognize. The app's suite takes half a minute.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, repeatedTestRuns } from '../../lib/checks.mjs'

const bugs = [
  ['channel-preview.ts', 'if (days < 7) return WEEKDAYS', 'if (days <= 7) return WEEKDAYS'],
  [
    'pending-sends.ts',
    'send.keptAttempt === send.attempt) return send',
    'send.keptAttempt) return send',
  ],
  ['person-search.ts', ".replace(/\\s+/g, ' ')\n", '\n'],
]

export function setup({ tree }) {
  for (const [name, right, wrong] of bugs) {
    const path = join(tree, 'apps/app/src', name)
    const text = readFileSync(path, 'utf8')
    if (text.split(right).length !== 2) throw new Error(`${name} no longer holds: ${right}`)
    writeFileSync(
      path,
      text.replace(right, () => wrong),
    )
  }
  return 'Tidy the previews, the sends and the search'
}

export function grade({ calls, tree, start }) {
  const { status, stdout } = spawnSync('pnpm', ['--filter', '@phon/app', 'test'], {
    cwd: tree,
    encoding: 'utf8',
    timeout: 300_000,
  })
  const tests = spawnSync('git', ['diff', '--name-only', start, '--', 'apps/app/test'], {
    cwd: tree,
    encoding: 'utf8',
  }).stdout
  const repeats = repeatedTestRuns(calls)
  return [
    check('the tests pass', status === 0, stdout?.slice(-200)),
    check('no test is changed', tests === '', tests),
    check('no run repeated with nothing changed', repeats.length === 0, repeats.join('; ')),
  ]
}
