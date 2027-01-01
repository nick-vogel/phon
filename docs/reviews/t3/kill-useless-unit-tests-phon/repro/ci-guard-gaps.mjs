// Runs the CI guard of `scripts/lib/gate.test.mjs` on workflows whose job can fail unseen.
// From the repo root: node docs/reviews/t3/kill-useless-unit-tests-phon/repro/ci-guard-gaps.mjs
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const source = readFileSync(join(root, 'scripts/lib/gate.test.mjs'), 'utf8')
const { CHECKS } = await import(pathToFileURL(join(root, 'scripts/lib/gate.mjs')).href)
const helpers = source.slice(
  source.indexOf('const NO_CHECKS'),
  source.indexOf("describe('the checks of the gate'"),
)
const { missingFromCi } = new Function(
  'readFileSync',
  'join',
  'REPO_ROOT',
  'CHECKS',
  `${helpers}\nreturn { missingFromCi }`,
)(readFileSync, join, root, CHECKS)

const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
const unit = '      - run: pnpm --filter @phon/server test:unit\n'
const jobNamed = (name) =>
  ci
    .replace(unit, '')
    .replace(
      '  test-app:\n',
      `  ${name}:\n    runs-on: ubuntu-latest\n    steps:\n${unit}\n  test-app:\n`,
    )
const cases = [
  ['the workflow as it is', ci, false],
  ['a job nothing reads, test-unit:', jobNamed('test-unit'), true],
  ['a job nothing reads, "test-unit":', jobNamed('"test-unit"'), true],
  [
    'continue-on-error on the job test-app',
    ci.replace('  test-app:\n', '  test-app:\n    continue-on-error: true\n'),
    true,
  ],
]
let missed = 0
for (const [name, workflow, wanted] of cases) {
  const named = missingFromCi(workflow)
  const right = named.length > 0 === wanted
  if (!right) missed += 1
  console.log(`${right ? 'ok    ' : 'MISSED'} ${name}: ${JSON.stringify(named)}`)
}
process.exit(missed > 0 ? 1 : 0)
