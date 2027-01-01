import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { runSession } = await import(resolve('evals/history/lib/run.mjs'))
const root = mkdtempSync(join(tmpdir(), 'session-scan-'))
const originalPath = process.env.PATH
process.on('exit', () => rmSync(root, { recursive: true, force: true }))
writeFileSync(
  join(root, 'ps'),
  `#!/bin/sh
if [ "$1" = -axo ] && mkdir "$0.once" 2>/dev/null; then
  exit 1
fi
exec /bin/ps "$@"
`,
  { mode: 0o755 },
)
process.env.PATH = `${root}:${originalPath}`
const result = await runSession({
  command: process.execPath,
  args: ['-e', 'console.log(42)'],
  cwd: root,
  prompt: '',
  minutes: 1,
})
assert.equal(result.stream.trim(), '42')
