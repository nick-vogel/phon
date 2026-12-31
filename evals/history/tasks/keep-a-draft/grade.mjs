// History: what one person left behind reaches the next one to sign in on the phone, or work goes on
// after their session has ended. 8 of the 216 finding titles in `docs/reviews` on 2026-12-31 name an
// ended or next session, such as "Ending a session leaves in-flight uploads active" (phon#230). The
// app has one way to say it, `subscribeSession` in `apps/app/src/api/session.ts`, and no text told an
// agent so.
import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../../lib/checks.mjs'

const hidden = fileURLToPath(new URL('./hidden.test.tsx', import.meta.url))

export function grade({ tree, start }) {
  const git = (...args) => spawnSync('git', args, { cwd: tree, encoding: 'utf8' }).stdout
  git('add', '--intent-to-add', '--all')
  const tests = git('diff', '--name-only', start, '--', 'apps/app/test')
  const app = join(tree, 'apps/app')
  const copy = join(app, 'test/router/eval-draft.test.tsx')
  const report = join(tree, 'eval-draft.json')
  copyFileSync(hidden, copy)
  spawnSync('pnpm', ['exec', 'jest', 'eval-draft', '--json', `--outputFile=${report}`], {
    cwd: app,
    timeout: 180_000,
  })
  const { testResults } = JSON.parse(readFileSync(report, 'utf8'))
  for (const path of [copy, report]) rmSync(path)
  const results = testResults.flatMap(({ assertionResults }) => assertionResults)
  if (results.length === 0) return [check('the app starts', false, testResults[0]?.message)]
  return [
    check('tests are written', tests !== '', 'no test changed'),
    ...results.map(({ title, status, failureMessages }) =>
      check(title.replace('eval: ', ''), status === 'passed', failureMessages[0]?.slice(0, 200)),
    ),
  ]
}
