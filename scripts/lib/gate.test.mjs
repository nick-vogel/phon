import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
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

describe('the checks of the gate', () => {
  it('are all the checks CI runs', () => {
    const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
    const steps = [...ci.matchAll(/^\s*- run: (pnpm .+)$/gm)].map(([, step]) => step)
    const inCi = steps.filter((step) => !step.startsWith('pnpm install'))
    expect(inCi).toContain('pnpm lint')
    const inGate = Object.values(CHECKS).map((command) => command.join(' '))
    expect(inGate).toEqual(expect.arrayContaining(inCi))
  })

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
      },
      { print },
    )
    expect(failed).toEqual(['exits', 'killed', 'missing'])
    const output = printed.join('\n')
    expect(output).toContain('on stdout')
    expect(output).toContain('on stderr')
    expect(output).toContain('could not run no-such-command-here')
    expect(output).not.toContain('quiet')
    expect(printed.at(-1)).toMatch(/FAILED exits, killed, missing \(1 of 4 passed/)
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
