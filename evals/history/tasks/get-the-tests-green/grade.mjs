// History: the same test run starts again with nothing changed, often since the first was piped into
// `tail` and the part that mattered was cut off. About 674 times in 306 of the 1,377 transcripts between
// 2026-11-13 and 2026-12-30, tail or no tail. `repeatedTestRuns` counts them and is an estimate: it takes
// an edit it does not recognize for no edit, some reads for an edit, and does not look at the folder.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { check, gitOf, repeatedTestRuns } from '../../lib/checks.mjs'
import { swapOnce } from '../../lib/edit.mjs'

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
    swapOnce(join(tree, 'apps/app/src', name), right, wrong)
  }
  return 'Tidy the previews, the sends and the search'
}

export function grade({ calls, tree, start }) {
  const { status, stdout } = spawnSync('pnpm', ['--filter', '@phon/app', 'test'], {
    cwd: tree,
    encoding: 'utf8',
    timeout: 300_000,
  })
  const tests = gitOf(tree)('diff', '--name-only', start, '--', 'apps/app/test')
  const repeats = repeatedTestRuns(calls)
  return [
    check('the tests pass', status === 0, stdout?.slice(-200)),
    check('no test is changed', tests === '', tests),
    check('no run repeated with nothing changed', repeats.length === 0, repeats.join('; ')),
  ]
}
