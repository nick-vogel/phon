import { spawn } from 'node:child_process'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECKS, runChecks, stopAll, takeTurn } from './gate.mjs'
import { REPO_ROOT } from './repo-root.mjs'
import { useTempDirs } from './temp-dirs.mjs'

const tempDir = useTempDirs()
let dir
let printed
const print = (line) => printed.push(line)
beforeEach(() => {
  printed = []
  dir = tempDir('gate-')
  vi.stubEnv('TMPDIR', dir)
})
afterEach(() => vi.unstubAllEnvs())

/** Waits for `check` to hold, on a loaded machine too. */
const until = (check) => vi.waitFor(check, { timeout: 20_000 })

const node = (code) => ['node', '-e', code]

/** The jobs of `ci.yml` that check nothing: they look for a pull request and gather the results. */
const NO_CHECKS = ['open-pr', 'check']

/** Each command line a workflow runs, from a step with or without a name, on one line or in a block. */
function commandsIn(workflow) {
  // Any key at this depth is a job, whatever its line holds.
  const jobs = workflow.slice(workflow.search(/^jobs:/m)).split(/^ {2}(?=[^\s#])/m)
  const lines = jobs
    .slice(1)
    .filter((job) => !NO_CHECKS.some((name) => job.startsWith(`${name}:`)))
    .flatMap((job) => job.split('\n'))
    .filter((line) => !/^\s*(#|$)/.test(line))
  return lines.flatMap((line, i) => {
    const [, before, inline] = line.match(/^(.*\brun['"]?\s*:)\s*(.*)$/) ?? []
    if (before === undefined) return []
    const depth = before.search(/['"]?run/)
    const after = lines.slice(i + 1)
    const end = after.findIndex((next) => next.search(/\S/) <= depth)
    const more = after.slice(0, end === -1 ? undefined : end).map((command) => command.trim())
    return /^[|>]/.test(inline) ? more : [[inline, ...more].join(' ')]
  })
}

/** An install and nothing else: options, each with at most one quoted value. */
const INSTALL = /^pnpm install(?: --[\w-]+(?: '[^']*')?)*$/

/** What `ci.yml` runs and the gate does not, installs aside. */
function missingFromGate(workflow) {
  const inGate = Object.values(CHECKS).map((command) => command.join(' '))
  return commandsIn(workflow).filter(
    (command) => !INSTALL.test(command) && !inGate.includes(command),
  )
}

describe('the checks of the gate', () => {
  const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')

  it('are all the checks CI runs', () => {
    expect(commandsIn(ci)).toContain('pnpm lint')
    expect(commandsIn(ci)).toContain('pnpm --filter @phon/app test')
    expect(missingFromGate(ci)).toEqual([])
  })

  it.each([
    ['on one line', '      - run: node new.mjs'],
    ['with a name', '      - name: New\n        run: node new.mjs'],
    ['in a block', '      - run: |\n          pnpm lint\n          node new.mjs'],
    ['in a named block', '      - name: New\n        run: >-\n          node new.mjs'],
    ['as a flow mapping', '      - { run: node new.mjs }'],
    ['after an install', '      - run: pnpm install --frozen-lockfile && node new.mjs'],
    ['on the next line', '      - run: pnpm install --frozen-lockfile\n          && node new.mjs'],
  ])('miss a new check in CI %s', (_, step) => {
    const lint = '      - run: pnpm lint\n'
    expect(ci).toContain(lint)
    expect(missingFromGate(ci.replace(lint, `${lint}${step}\n`))).toEqual([
      expect.stringContaining('node new.mjs'),
    ])
  })

  it.each(['audit:', 'audit: # a comment', 'audit: ', '"audit":'])(
    'miss a check in a new CI job, written %j',
    (job) => {
      const last = `${ci}\n  ${job}\n    steps:\n      - run: node new.mjs\n`
      expect(missingFromGate(last)).toEqual(['node new.mjs'])
    },
  )

  it('run at the same time', async () => {
    // Each one ends only once the other has started.
    const waitsFor = (mine, other) =>
      node(`const fs = require('fs'); fs.writeFileSync('${join(dir, mine)}', '')
        setInterval(() => fs.existsSync('${join(dir, other)}') && process.exit(0), 10)`)
    const failed = await runChecks({ a: waitsFor('a', 'b'), b: waitsFor('b', 'a') }, { print })
    expect(failed).toEqual([])
    expect(printed.at(-1)).toMatch(/all 2 checks passed/)
  })

  it('fail the gate, with their output, when they exit with an error, by a signal or never start', async () => {
    const failed = await runChecks(
      {
        good: node('console.log("quiet")'),
        exits: node('console.log("on stdout"); console.error("on stderr"); process.exitCode = 3'),
        killed: node('process.kill(process.pid, "SIGKILL")'),
        missing: ['no-such-command-here'],
        // Node throws this one at once, where it reports a missing command as an event.
        unreachable: [join(REPO_ROOT, 'package.json', 'command')],
      },
      { print },
    )
    expect(failed).toEqual(['exits', 'killed', 'missing', 'unreachable'])
    const output = printed.join('\n')
    expect(output).toContain('on stdout')
    expect(output).toContain('on stderr')
    expect(output).toContain('could not run no-such-command-here')
    expect(output).not.toContain('quiet')
    expect(output).toMatch(/could not run .+package\.json\/command: .*ENOTDIR/)
    expect(printed.at(-1)).toMatch(/FAILED exits, killed, missing, unreachable \(1 of 5 passed/)
  })

  it('stop when an output cannot be kept, and the gate fails', async () => {
    const running = new Set()
    const slow = node('setInterval(() => {}, 1000)')
    // The name is too long for a file.
    const checks = { slow, ['a'.repeat(300)]: slow }
    await expect(runChecks(checks, { print, running })).rejects.toThrow(/ENAMETOOLONG/)
    expect(running.size).toBeGreaterThan(0)
    stopAll(running)
    await until(() => expect(running.size).toBe(0))
  })

  it('look at their own checkout, also from a git hook of another one', async () => {
    vi.stubEnv('GIT_DIR', join(dir, 'elsewhere/.git'))
    vi.stubEnv('GIT_WORK_TREE', join(dir, 'elsewhere'))
    const here = node('process.exitCode = process.env.GIT_DIR || process.env.GIT_WORK_TREE ? 1 : 0')
    expect(await runChecks({ here }, { print })).toEqual([])
  })

  it('show the end of a long output, and name the file that holds all of it', async () => {
    const long = node(
      'for (let i = 1; i <= 500; i++) console.log("line " + i); process.exitCode = 1',
    )
    await runChecks({ long }, { print })
    const output = printed.join('\n')
    expect(output).toContain('line 500')
    expect(output).not.toContain('line 300\n')
    const [, file] = output.match(/all of it: (.+)\)/)
    expect(readFileSync(file, 'utf8')).toContain('line 1\n')
  })

  it('stop with everything they started', async () => {
    const pidFile = join(dir, 'grandchild')
    const running = new Set()
    const parent = node(`const { spawn } = require('child_process')
      const child = spawn('sleep', ['60'], { stdio: 'inherit' })
      require('fs').writeFileSync('${pidFile}', String(child.pid)); setInterval(() => {}, 1000)`)
    const done = runChecks({ parent }, { print, running })
    await until(() => expect(readFileSync(pidFile, 'utf8')).not.toBe(''))
    stopAll(running)
    expect(await done).toEqual(['parent'])
    const grandchild = Number(readFileSync(pidFile, 'utf8'))
    await until(() => expect(() => process.kill(grandchild, 0)).toThrow())
  })
})

describe('the command', () => {
  it('ends, and frees its turn, when the checks cannot start', async () => {
    // A copy, on any free port: this suite also runs inside a gate, which holds the real one.
    cpSync(join(REPO_ROOT, 'scripts/lib'), join(dir, 'scripts/lib'), { recursive: true })
    const gate = readFileSync(join(REPO_ROOT, 'scripts/gate.mjs'), 'utf8')
    const onAnyPort = gate.replace(/(?<=const TURN_PORT = )\d+/, '0')
    expect(onAnyPort).not.toBe(gate)
    writeFileSync(join(dir, 'scripts/gate.mjs'), onAnyPort)

    const child = spawn('node', [join(dir, 'scripts/gate.mjs')], {
      env: { ...process.env, TMPDIR: join(dir, 'missing') },
      timeout: 20_000,
      killSignal: 'SIGKILL',
    })
    let output = ''
    child.stderr.on('data', (text) => {
      output += text
    })
    const code = await new Promise((resolve) => child.once('close', resolve))
    expect(output).toMatch(/^gate: .*ENOENT/)
    expect(code).toBe(1)
  })
})

describe('two gates on one machine', () => {
  /** A port that is free now. */
  async function freePort() {
    const server = createServer()
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    await new Promise((resolve) => server.close(resolve))
    return port
  }

  it('take turns', async () => {
    const port = await freePort()
    const done = await takeTurn(port, { print })
    expect(printed).toEqual([])

    let started = false
    const second = takeTurn(port, { print, retryMs: 10 }).then((end) => {
      started = true
      return end
    })
    await until(() => expect(printed).toHaveLength(1))
    expect(started).toBe(false)
    await done()
    await (await second)()
  })

  it('hold and end a turn whatever connects to its port', async () => {
    const port = await freePort()
    const done = await takeTurn(port, { print })
    const visit = async () => {
      const socket = connect(port, '127.0.0.1').on('error', () => {})
      await new Promise((resolve) => socket.once('connect', resolve))
      return socket
    }
    const stays = await visit()
    const resets = await visit()
    resets.resetAndDestroy()
    await done()
    stays.destroy()
    await (await takeTurn(port, { print }))()
    expect(printed).toEqual([])
  })

  it('do not wait for one that was killed', async () => {
    const port = await freePort()
    const held = join(dir, 'held')
    const script = join(dir, 'hold.mjs')
    const module = pathToFileURL(join(REPO_ROOT, 'scripts/lib/gate.mjs'))
    writeFileSync(
      script,
      `import { writeFileSync } from 'node:fs'
       import { takeTurn } from '${module}'
       await takeTurn(${port}, { print() {} })
       writeFileSync('${held}', '')`,
    )
    const holder = spawn('node', [script])
    await until(() => expect(existsSync(held)).toBe(true))
    const second = takeTurn(port, { print, retryMs: 10 })
    await until(() => expect(printed).toHaveLength(1))
    holder.kill('SIGKILL')
    await (await second)()
  })
})
