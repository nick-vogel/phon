import { execFileSync, spawn } from 'node:child_process'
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

/**
 * What each suite never reads, by folder or file. A change to nothing else cannot turn it red, and it
 * passed on `origin/main`, since a pull request merges only after CI ran every suite on the same tree.
 * A path that is not named here runs every suite. The app's tests do read the server's code.
 */
const ABOUT_AGENTS = ['docs/', '.claude/', 'AGENTS.md', 'CLAUDE.md', 'README.md']
const NEVER_READS = {
  server: ['apps/app/', 'evals/', 'scripts/', ...ABOUT_AGENTS],
  app: ['evals/', 'scripts/', ...ABOUT_AGENTS],
}

/** The script tests that only work in repositories they make, and take most of that suite's time. */
const IN_SCRATCH_REPOS = [
  'evals/history-runner.test.mjs',
  'scripts/check-private-terms.test.mjs',
  'scripts/check-rollback-target.test.mjs',
  'scripts/lib/scratch-tree.test.mjs',
]

/** The paths that differ from where this branch left `origin/main`, or `null` when git cannot say. */
export function changedPaths(cwd) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: envWithoutGitDiscovery(),
      maxBuffer: 1024 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  const paths = (...args) =>
    git(...args, '-z')
      .split('\0')
      .filter(Boolean)
  try {
    const base = git('merge-base', 'origin/main', 'HEAD').trim()
    return [
      // Both names of a renamed file.
      ...paths('diff', '--name-only', '--no-renames', base),
      ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
    ]
  } catch {
    return null
  }
}

/** The checks that these changed paths can turn red, and a line for each part that is left out. */
export function checksFor(changed) {
  if (changed === null) return { checks: CHECKS, skipped: [] }
  const only = (places) =>
    changed.every((path) =>
      places.some((place) => (place.endsWith('/') ? path.startsWith(place) : path === place)),
    )
  const checks = { ...CHECKS }
  const skipped = []
  for (const [name, places] of Object.entries(NEVER_READS)) {
    if (!only(places)) continue
    delete checks[name]
    skipped.push(name)
  }
  if (only(['apps/', 'packages/', 'docs/'])) {
    checks.scripts = [...CHECKS.scripts, ...IN_SCRATCH_REPOS.map((file) => `--exclude=${file}`)]
    skipped.push(`${IN_SCRATCH_REPOS.length} files of scripts`)
  }
  return { checks, skipped }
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
 * that failed. `checks` maps a name to its command, and `skipped` names what was left out. Answers the names of the checks that failed. When
 * it throws, `running` holds the checks that still run.
 */
export async function runChecks(checks, { print, running = new Set(), skipped = [] }) {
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
  if (skipped.length > 0) {
    print(`left out, since no change can reach them: ${skipped.join(', ')}. --all runs them too.`)
  }
  print(
    failed.length === 0
      ? `gate: all ${results.length} checks passed in ${seconds(start)}`
      : `\ngate: FAILED ${names.join(', ')} (${results.length - failed.length} of ${results.length} passed, ${seconds(start)})`,
  )
  return names
}
