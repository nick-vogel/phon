// Repro for Finding 2: scripts/lib/gate.test.mjs's commandsIn()/missingFromGate() silently miss
// new CI checks when a new job after check:/open-pr: carries an inline comment, trailing space, or
// quoted job ID, or when a check is chained onto `pnpm install ... && ...`.
//
// Run from repo root: node docs/reviews/phon-194/repro/ci-drift-bypass.mjs
// Fails (exit 1) while buggy; exits 0 once fixed.
import { readFileSync } from 'node:fs'
import { CHECKS } from '../../../../scripts/lib/gate.mjs'

const testSrc = readFileSync('scripts/lib/gate.test.mjs', 'utf8')
const ci = readFileSync('.github/workflows/ci.yml', 'utf8')

const helperStart = testSrc.indexOf('const NO_CHECKS =')
const helperEnd = testSrc.indexOf("describe('the checks of the gate'")
if (helperStart === -1 || helperEnd === -1) {
  console.error('Could not locate commandsIn/missingFromGate helpers in scripts/lib/gate.test.mjs')
  process.exit(2)
}
const { missingFromGate } = new Function(
  'CHECKS',
  `${testSrc.slice(helperStart, helperEnd)}\nreturn { commandsIn, missingFromGate }`,
)(CHECKS)

const cases = [
  [
    'new job after check: with inline comment',
    `${ci}\n  audit: # security check\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm audit\n`,
  ],
  [
    'new job after check: with trailing space',
    `${ci}\n  audit: \n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm audit\n`,
  ],
  [
    'new job after check: with quoted job ID',
    `${ci}\n  "audit":\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm audit\n`,
  ],
  [
    'new job after open-pr: with inline comment',
    ci.replace(
      '  tooling:\n',
      '  audit: # security check\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm audit\n\n  tooling:\n',
    ),
  ],
  [
    'new check chained onto pnpm install',
    ci.replace(
      '      - run: pnpm install --frozen-lockfile\n',
      '      - run: pnpm install --frozen-lockfile && node new.mjs\n',
    ),
  ],
]

let broken = false
for (const [label, workflow] of cases) {
  const missing = missingFromGate(workflow)
  if (missing.length === 0) {
    broken = true
    console.error(`BROKEN: missed CI check (${label}) -> missingFromGate returned []`)
  } else {
    console.log(`OK: caught (${label}) -> ${JSON.stringify(missing)}`)
  }
}

process.exit(broken ? 1 : 0)
