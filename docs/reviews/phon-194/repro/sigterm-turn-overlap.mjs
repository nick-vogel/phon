// Repro for Finding 5: scripts/gate.mjs exits immediately on SIGTERM after sending SIGTERM to child
// process groups, freeing TURN_PORT while checks that handle SIGTERM for teardown are still alive,
// so a waiting second gate starts concurrently with them.
//
// Run from repo root: node docs/reviews/phon-194/repro/sigterm-turn-overlap.mjs
// Fails (exit 1) while buggy; exits 0 once fixed.
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { takeTurn } from '../../../../scripts/lib/gate.mjs'

async function freePort() {
  const s = createServer()
  await new Promise((r) => s.listen(0, '127.0.0.1', r))
  const { port } = s.address()
  await new Promise((r) => s.close(r))
  return port
}

const tmp = mkdtempSync(join(tmpdir(), 'repro-sigterm-overlap-'))
let childPid = null

try {
  const port = await freePort()
  cpSync('scripts/lib', join(tmp, 'scripts/lib'), { recursive: true })
  const startedFile = join(tmp, 'started')
  const gateSrc = readFileSync('scripts/gate.mjs', 'utf8')
    .replace(/(?<=const TURN_PORT = )\d+/, String(port))
    .replace(
      'runChecks(CHECKS,',
      `runChecks({ slow: ['node', '-e', "process.on('SIGTERM', () => setTimeout(() => process.exit(0), 400)); require('fs').writeFileSync('${startedFile}', String(process.pid)); setInterval(() => {}, 1000)"] },`,
    )
  writeFileSync(join(tmp, 'scripts/gate.mjs'), gateSrc)

  const g1 = spawn(process.execPath, [join(tmp, 'scripts/gate.mjs')], {
    env: { ...process.env, TMPDIR: tmp },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  while (!existsSync(startedFile)) await new Promise((r) => setTimeout(r, 20))
  childPid = Number(readFileSync(startedFile, 'utf8'))

  g1.kill('SIGTERM')
  const end2 = await takeTurn(port, { print() {}, retryMs: 10 })
  let stillAlive = false
  try {
    process.kill(childPid, 0)
    stillAlive = true
  } catch {}
  await end2()
  await new Promise((r) => g1.once('close', r))

  if (stillAlive) {
    console.error(
      `BROKEN: second gate acquired turn port ${port} while first gate's child (pid ${childPid}) was still alive`,
    )
    process.exit(1)
  }
  console.log('OK: first gate waited for its child before freeing the turn port')
  process.exit(0)
} finally {
  if (childPid) {
    try {
      process.kill(childPid, 'SIGKILL')
    } catch {}
  }
  await new Promise((r) => setTimeout(r, 50))
  rmSync(tmp, { recursive: true, force: true })
}
