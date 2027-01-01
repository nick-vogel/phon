import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { endWorkIn, runSession } = await import(resolve('evals/history/lib/run.mjs'))
const root = mkdtempSync(join(tmpdir(), 'failed-scan-'))
const originalPath = process.env.PATH
const report = console.error
const warnings = []
try {
  writeFileSync(
    join(root, 'ps'),
    `#!/bin/sh
case "$*" in
  *etime*)
    if mkdir "$0.first" 2>/dev/null; then
      echo 'initial listing failed' >&2
      exit 7
    fi
    echo 'later listing failed' >&2
    exit 8 ;;
  *) exec /bin/ps "$@" ;;
esac
`,
    { mode: 0o755 },
  )
  process.env.PATH = `${root}:${originalPath}`
  console.error = (...args) => warnings.push(args.join(' '))
  const result = await runSession({
    command: process.execPath,
    args: ['-e', 'console.log(42)'],
    cwd: root,
    prompt: '',
    minutes: 1,
  })
  assert.equal(result.stream.trim(), '42')
  assert.equal(warnings.length, 1)
  rmSync(join(root, 'ps.first'), { recursive: true })
  await assert.rejects(endWorkIn([root]), (error) => {
    warnings.push(error.message)
    return true
  })
  assert.deepEqual(
    warnings.filter((message) => !/initial listing failed|\b7\b/.test(message)),
    [],
    'These diagnostics lost the first process listing failure',
  )
} finally {
  console.error = report
  process.env.PATH = originalPath
  rmSync(root, { recursive: true, force: true })
}
