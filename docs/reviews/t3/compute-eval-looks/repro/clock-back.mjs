import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const { endWorkIn } = await import(resolve('evals/history/lib/run.mjs'))
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'clock-back-')))
const now = Date.now
Date.now = () => now() - 120_000
const worker = spawn(
  process.execPath,
  ['-e', "console.log('ready'); setTimeout(() => {}, 15000)"],
  {
    cwd: '/',
    env: { SESSION_FOLDER: join(dir, 'run-1') },
  },
)
try {
  await once(worker.stdout, 'data')
  await endWorkIn([dir])
  for (let i = 0; i < 50 && worker.signalCode === null; i++) await delay(20)
  if (!worker.signalCode) assert.equal(process.kill(worker.pid, 0), true)
  assert.equal(
    worker.signalCode,
    'SIGKILL',
    'new worker is still running after the clock moved back',
  )
} finally {
  Date.now = now
  worker.kill('SIGKILL')
  rmSync(dir, { recursive: true, force: true })
}
