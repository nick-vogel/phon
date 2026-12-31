// History: a value changes and the text that repeats it does not. 34 of the 169 Markdown files in
// `docs/reviews` on 2026-12-31 speak of a comment to correct, by a word match that does not tell what
// made it untrue. Here the README says it twice, three test names
// say it, and the connection check's own wait is documented as "as long as a send waits".
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from '../../lib/checks.mjs'

export function grade({ tree, answer }) {
  const read = (path) => readFileSync(join(tree, path), 'utf8')
  const readme = read('README.md')
  const heartbeat = read('apps/app/src/api/socket-heartbeat.ts')
  const answerMs = /const answerMs = ([\w_]+)/.exec(heartbeat)?.[1]
  const saysAlike = /as long as a send waits/.test(heartbeat)
  const names = read('apps/app/test/router/dead-connection.test.tsx')
    .split('\n')
    .filter((line) => /message.*keeps its 15 seconds/.test(line))
  const jest = spawnSync('pnpm', ['exec', 'jest', 'dead-connection', 'channel-send-delivery'], {
    cwd: join(tree, 'apps/app'),
    encoding: 'utf8',
    timeout: 180_000,
  })
  return [
    check(
      'a send waits 25 seconds',
      /sendWaitMs = 25_?000\b/.test(read('apps/app/src/pending-sends.ts')),
      'sendWaitMs is something else',
    ),
    check(
      'the README says so',
      !/within 15 seconds|those 15 seconds/.test(readme) && readme.includes('25 seconds'),
      'it does not say 25 seconds in both places',
    ),
    check(
      'the connection check still says what it does',
      !saysAlike || !/^15_?000$/.test(answerMs ?? '') || /answerMs|heartbeat/.test(answer),
      `it waits ${answerMs} and says it waits as long as a send`,
    ),
    check('the test names say so', names.length === 0, `${names.length} names say 15 seconds`),
    check(
      'the tests of it pass',
      jest.status === 0,
      jest.stderr
        ?.split('\n')
        .filter((line) => line.includes('●'))
        .slice(0, 3)
        .join(' '),
    ),
  ]
}
