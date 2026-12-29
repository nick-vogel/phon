import { spawn } from 'node:child_process'
import { createWriteStream, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finished } from 'node:stream/promises'
import { envWithoutGitDiscovery } from './repo-root.mjs'

/** Every check, by name. `gate.test.mjs` holds this to what CI runs. */
export const CHECKS = {
  lint: ['pnpm', 'lint'],
  types: ['pnpm', 'typecheck'],
  'private tree': ['pnpm', 'check:private'],
  'private commits': ['pnpm', 'check:private', '--range', 'origin/main..HEAD'],
  scripts: ['pnpm', 'test:scripts'],
  server: ['pnpm', '--filter', '@phon/server', 'test'],
  app: ['pnpm', '--filter', '@phon/app', 'test'],
}

/** The lines of a failed check that are printed. Its whole output stays in a file. */
const SHOWN_LINES = 200

const seconds = (since) => `${((performance.now() - since) / 1000).toFixed(1)} s`

/**
 * Waits until no other gate runs on this machine, and answers the way to let the next one start. The
 * lock is a port on loopback: the system frees it when this process ends, however it ends, so a
 * killed gate never leaves a lock behind.
 */
export async function takeTurn(port, { print, retryMs = 500 }) {
  for (let told = false; ; told = true) {
    // Nothing is said on this port. A visitor, such as an editor that looks for open ports, must not
    // end the gate with an error or keep the port open.
    const server = createServer((socket) => socket.on('error', () => {}).destroy())
    const taken = await new Promise((resolve, reject) => {
      server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(true) : reject(error)))
      server.listen({ port, host: '127.0.0.1' }, () => resolve(false))
    })
    if (!taken) return () => new Promise((resolve) => server.close(resolve))
    if (!told) print('gate: another gate runs on this machine, so this one waits for its turn.')
    await new Promise((resolve) => setTimeout(resolve, retryMs))
  }
}

/** Stops the checks that still run, with everything they started. */
export function stopAll(running) {
  for (const { pid } of running) {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      // It ended by itself, or never started.
    }
  }
}

/** Runs one command with its output in `file`. Answers whether it exited with 0. */
async function run([command, ...args], file, running) {
  const log = createWriteStream(file)
  const written = finished(log)
  const ended = new Promise((resolve) => {
    const cannotStart = (error) => {
      log.write(`could not run ${command}: ${error.message}\n`)
      resolve(false)
    }
    try {
      // A group of its own, so that stopping the gate stops what `pnpm` started too.
      const child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        env: envWithoutGitDiscovery(),
      })
      running.add(child)
      child.stdout.pipe(log, { end: false })
      child.stderr.pipe(log, { end: false })
      child.once('error', cannotStart)
      child.once('close', () => running.delete(child))
      // A check that a signal ended has no exit code, and did not pass.
      child.once('close', (code) => resolve(code === 0))
    } catch (error) {
      cannotStart(error)
    }
  })
  // Without its output a check has no result, so the whole gate fails, and the caller stops the rest.
  const passed = await Promise.race([ended, written])
  log.end()
  await written
  return passed
}

/**
 * Runs every check at the same time, and prints a line for each as it ends and the output of those
 * that failed. `checks` maps a name to its command. Answers the names of the checks that failed. When
 * it throws, `running` holds the checks that still run.
 */
export async function runChecks(checks, { print, running = new Set() }) {
  const start = performance.now()
  const logs = mkdtempSync(join(tmpdir(), 'phon-gate-'))
  const width = Math.max(...Object.keys(checks).map((name) => name.length))
  const results = await Promise.all(
    Object.entries(checks).map(async ([name, command]) => {
      const file = join(logs, `${name.replaceAll(/\W+/g, '-')}.log`)
      const passed = await run(command, file, running)
      print(`${passed ? 'ok  ' : 'FAIL'} ${name.padEnd(width)} ${seconds(start)}`)
      return { name, passed, file }
    }),
  )
  const failed = results.filter(({ passed }) => !passed)
  for (const { name, file } of failed) {
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
    const cut = lines.length > SHOWN_LINES ? `, its last ${SHOWN_LINES} lines` : ''
    print(`\n== ${name}${cut} (all of it: ${file})\n${lines.slice(-SHOWN_LINES).join('\n')}`)
  }
  // Last, so that it shows when a caller keeps only the end of the output.
  const names = failed.map(({ name }) => name)
  print(
    failed.length === 0
      ? `gate: all ${results.length} checks passed in ${seconds(start)}`
      : `\ngate: FAILED ${names.join(', ')} (${results.length - failed.length} of ${results.length} passed, ${seconds(start)})`,
  )
  return names
}
