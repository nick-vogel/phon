// Repro for Finding 4: runChecks() maps distinct check names whose non-word characters normalize to
// the same slug (e.g. "a b" and "a-b") onto the same .log file, clobbering output on failure.
//
// Run from repo root: node docs/reviews/phon-194/repro/log-name-collision.mjs
// Fails (exit 1) while buggy; exits 0 once fixed.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runChecks } from '../../../../scripts/lib/gate.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'repro-log-collision-'))
const prevTmp = process.env.TMPDIR
process.env.TMPDIR = tmp

try {
  const lines = []
  const failed = await runChecks(
    {
      'a b': [
        'node',
        '-e',
        'console.log("UNIQUE_FROM_A_SPACE_B"); setTimeout(() => process.exit(1), 120)',
      ],
      'a-b': [
        'node',
        '-e',
        'setTimeout(() => { console.log("UNIQUE_FROM_A_DASH_B"); process.exit(1) }, 40)',
      ],
    },
    { print: (line) => lines.push(line) },
  )
  const output = lines.join('\n')
  const files = [...output.matchAll(/all of it: ([^)]+)/g)].map((m) => m[1])
  if (files[0] === files[1] || !output.includes('UNIQUE_FROM_A_SPACE_B')) {
    console.error('BROKEN: distinct checks collided on one log file:', files)
    console.error(output)
    process.exit(1)
  }
  console.log('OK: distinct checks kept distinct log files:', { failed, files })
  process.exit(0)
} finally {
  if (prevTmp === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = prevTmp
  rmSync(tmp, { recursive: true, force: true })
}
