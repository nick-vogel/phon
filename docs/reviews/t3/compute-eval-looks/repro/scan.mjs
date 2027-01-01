import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const { endWorkIn } = await import(resolve('evals/history/lib/run.mjs'))
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'delayed-scan-')))
const originalPath = process.env.PATH
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
  cwd: '/',
  env: { ...process.env, SESSION_FOLDER: root },
  stdio: 'ignore',
})
try {
  await once(child, 'spawn')
  writeFileSync(
    join(root, 'ps'),
    `#!/bin/sh
if [ "$1" = -axo ] && mkdir "$0.once" 2>/dev/null; then
  ${process.argv.includes('--empty') ? 'exit 1' : 'sleep 65'}
fi
exec /bin/ps "$@"
`,
    { mode: 0o755 },
  )
  process.env.PATH = `${root}:${originalPath}`
  await endWorkIn([root])
  for (let n = 0; n < 50 && child.signalCode === null; n++) await delay(20)
  assert.equal(
    child.signalCode,
    'SIGKILL',
    'cleanup returned with the marked process still running',
  )
} finally {
  process.env.PATH = originalPath
  if (child.signalCode === null) child.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
}
