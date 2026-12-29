// Repro for Finding 1: takeTurn()'s loopback TCP lock server has no connection handler.
// Half A: an accepted TCP client that sends RST crashes the gate with unhandled ECONNRESET,
// bypassing catch/finally and stopAll(running).
// Half B: an accepted TCP client that stays open hangs endTurn() indefinitely.
//
// Run from repo root: node docs/reviews/phon-194/repro/turn-tcp-probe.mjs
// Fails (exit 1) while buggy; exits 0 once fixed.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { takeTurn } from '../../../../scripts/lib/gate.mjs'

async function freePort() {
  const s = createServer()
  await new Promise((r) => s.listen(0, '127.0.0.1', r))
  const { port } = s.address()
  await new Promise((r) => s.close(r))
  return port
}

const tmp = mkdtempSync(join(tmpdir(), 'repro-turn-tcp-'))
let broken = false

try {
  // Half A: TCP RST on 127.0.0.1:<port> crashes holder process with unhandled ECONNRESET.
  const portA = await freePort()
  const ready = join(tmp, 'ready')
  const gateMod = pathToFileURL(join(process.cwd(), 'scripts/lib/gate.mjs')).href
  const holder = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { writeFileSync } from 'node:fs'
       import { takeTurn } from '${gateMod}'
       const end = await takeTurn(${portA}, { print() {} })
       writeFileSync('${ready}', 'ok')
       setTimeout(async () => { await end(); process.exit(0) }, 600)`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let stderr = ''
  holder.stderr.on('data', (d) => {
    stderr += d
  })
  while (!existsSync(ready)) await new Promise((r) => setTimeout(r, 20))

  const rstClient = createConnection({ host: '127.0.0.1', port: portA })
  rstClient.on('error', () => {})
  await new Promise((r) => rstClient.once('connect', r))
  await new Promise((r) => setTimeout(r, 50))
  rstClient.resetAndDestroy()

  const code = await new Promise((r) => holder.once('close', r))
  if (code !== 0) {
    broken = true
    console.error(`BROKEN (Half A): holder crashed with exit ${code} after client RST:`)
    console.error(stderr.trim().split('\n').slice(0, 6).join('\n'))
  } else {
    console.log('OK (Half A): holder survived client RST')
  }

  // Half B: Open TCP connection hangs endTurn() past 400 ms.
  const portB = await freePort()
  const endTurn = await takeTurn(portB, { print() {} })
  const idleClient = createConnection({ host: '127.0.0.1', port: portB })
  idleClient.on('error', () => {})
  await new Promise((r) => idleClient.once('connect', r))
  await new Promise((r) => setTimeout(r, 80))

  let closed = false
  const closing = endTurn().then(() => {
    closed = true
  })
  await new Promise((r) => setTimeout(r, 400))
  if (!closed) {
    broken = true
    console.error('BROKEN (Half B): endTurn() hung with an open TCP connection')
  } else {
    console.log('OK (Half B): endTurn() resolved promptly')
  }
  idleClient.destroy()
  await closing
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

process.exit(broken ? 1 : 0)
