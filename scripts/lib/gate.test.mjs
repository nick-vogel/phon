import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECKS, changedPaths, checksFor, runChecks, stopAll, takeTurn } from './gate.mjs'
import { REPO_ROOT } from './repo-root.mjs'
import { gitIn } from './scratch-repo.mjs'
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

/** The parts of each package's `test`, which CI runs in steps of their own. */
const PARTS = ['app', 'server'].flatMap((name) =>
  JSON.parse(readFileSync(join(REPO_ROOT, 'apps', name, 'package.json'), 'utf8'))
    .scripts.test.split(' && ')
    .map((part) => part.replace(/^pnpm /, `pnpm --filter @phon/${name} `)),
)

const SHARD = / --shard=\$\{\{ matrix\.shard \}\}$/

/** What `ci.yml` runs and the gate does not, installs aside. A shard runs a part of its command. */
function missingFromGate(workflow) {
  const inGate = [...Object.values(CHECKS).map((command) => command.join(' ')), ...PARTS]
  return commandsIn(workflow).filter(
    (command) => !INSTALL.test(command) && !inGate.includes(command.replace(SHARD, '')),
  )
}

/**
 * What of the tests `ci.yml` leaves out: a command, or a shard of a sharded one. It also names a matrix
 * in any other form than one list of shards, a step that can be skipped or can fail unseen, and a job
 * whose result the required check does not read.
 */
function missingFromCi(workflow) {
  const commands = commandsIn(workflow).map((command) => command.replace(SHARD, ''))
  const shards = workflow
    .split(/^ +matrix:/m)
    .slice(1)
    .flatMap((matrix) => {
      const named = matrix.match(/^\n {8}shard: \[([\d/, ]+)\]\n {4}\w/)?.[1].split(', ')
      if (named === undefined) return ['a matrix of shards alone']
      return named.map((_, i) => `${i + 1}/${named.length}`).filter((one) => !named.includes(one))
    })
  const unseen = workflow.match(/^ {6,}(- )?(if|continue-on-error):.*$/gm) ?? []
  const jobs = [...workflow.slice(workflow.search(/^jobs:/m)).matchAll(/^ {2}([\w-]+):/gm)]
  const unread = jobs
    .map(([, job]) => job)
    .filter(
      (job) => !NO_CHECKS.includes(job) && !workflow.includes(`"\${{ needs.${job}.result }}"`),
    )
  return [
    ...[...PARTS, CHECKS.scripts.join(' ')].filter((command) => !commands.includes(command)),
    ...shards,
    ...unseen.map((line) => line.trim()),
    ...unread,
  ]
}

describe('the checks of the gate', () => {
  const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')

  it('are all the checks CI runs', () => {
    expect(commandsIn(ci)).toContain('pnpm lint')
    expect(missingFromGate(ci)).toEqual([])
    expect(missingFromCi(ci)).toEqual([])
  })

  it.each([
    ['a part', /^.*app test:unit$/m, '      - run: pnpm lint', 'pnpm --filter @phon/app test:unit'],
    ['a sharded part', /^.*test:worker.*$/m, '', 'pnpm --filter @phon/server test:worker'],
    ['a shard', '[1/2, 2/2]', '[1/2, 1/2]', '2/2'],
    ['the last shard', '[1/2, 2/2]', '[1/3, 2/3]', '1/2'],
    ['a shard, before a comment', '[1/2, 2/2]', '[1/2] # one', 'a matrix of shards alone'],
    ['a shard, in a block list', '[1/2, 2/2]', '\n          - 1/2', 'a matrix of shards alone'],
    [
      'an excluded shard',
      '[1/2, 2/2]',
      '[1/2, 2/2]\n        exclude:\n          - shard: 2/2',
      'a matrix of shards alone',
    ],
    ['the script tests', '      - run: pnpm test:scripts\n', '', 'pnpm test:scripts'],
    ['a skipped step', /(?=^ +- run: pnpm typecheck$)/m, '      - if: false\n  ', '- if: false'],
    ['a job that nothing waits for', / "\S+ needs\.test-app\.result \}\}"/, '', 'test-app'],
  ])('miss %s of the tests that CI leaves out', (_, from, to, missing) => {
    expect(ci).toMatch(from)
    expect(missingFromCi(ci.replace(from, to))).toContain(missing)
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

  it.each(['audit:', 'audit: # a comment', '"audit":'])(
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

describe('the checks that a change can turn red', () => {
  const ran = (...changed) => Object.keys(checksFor(changed).checks)
  const EVERY = Object.keys(CHECKS)
  const without = (...names) => EVERY.filter((name) => !names.includes(name))

  it.each([
    ['the app alone', ['apps/app/src/store.ts', 'docs/reviews/a.md'], without('server')],
    ['the server, whose code an app test reads', ['apps/server/src/worker.ts'], EVERY],
    ['the types that both share', ['packages/api-types/src/index.ts'], EVERY],
    ['a script', ['scripts/gate.mjs'], without('server', 'app')],
    ['documents', ['docs/merge-rules.md', 'README.md'], without('server', 'app')],
    ['the app and a file at the root', ['apps/app/src/store.ts', 'pnpm-lock.yaml'], EVERY],
    ['a file whose name only starts like one that is named', ['README.md.ts'], EVERY],
  ])('for %s', (_, changed, expected) => {
    expect(ran(...changed)).toEqual(expected)
  })

  it('are all of them, and whole, when git cannot tell what changed', () => {
    expect(checksFor(null)).toEqual({ checks: CHECKS, skipped: [] })
  })

  it('leave out script tests by name for a change in a package, so that a new one runs', () => {
    const { checks, skipped } = checksFor(['apps/app/src/store.ts'])
    const [command, script, ...left] = checks.scripts
    expect([command, script]).toEqual(CHECKS.scripts)
    expect(left.length).toBeGreaterThan(0)
    for (const option of left) {
      expect(existsSync(join(REPO_ROOT, option.replace('--exclude=', ''))), option).toBe(true)
    }
    expect(skipped).toEqual(['server', `${left.length} files of scripts`])
    for (const path of ['scripts/gate.mjs', 'evals/history/run.mjs', 'vitest.config.mjs']) {
      expect(checksFor(['apps/app/src/store.ts', path]).checks.scripts).toEqual(CHECKS.scripts)
    }
  })

  it('say what was left out, and how to run it', async () => {
    await runChecks({ good: node('') }, { print, skipped: ['server'] })
    expect(printed.at(-2)).toMatch(/server\. --all/)
    expect(printed.at(-1)).toMatch(/all 1 checks passed/)
  })

  it('see each kind of change since the branch left `origin/main`, and none that main made', () => {
    const git = (...args) => gitIn(dir, ...args)
    const write = (name, text) => writeFileSync(join(dir, name), text)
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Maintainer')
    git('config', 'user.email', 'maintainer@users.noreply.github.com')
    expect(changedPaths(dir), 'with no origin/main').toBeNull()
    for (const name of ['kept', 'edited', 'staged', 'deleted', 'renamed']) write(name, `${name}\n`)
    git('add', '.')
    git('commit', '-qm', 'Start')
    git('switch', '-qc', 'work')
    write('committed', '')
    git('add', '.')
    git('commit', '-qm', 'Work')
    git('switch', '-q', 'main')
    write('by-main', '')
    git('add', '.')
    git('commit', '-qm', 'Main')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    git('switch', '-q', 'work')
    git('mv', 'renamed', 'new name é')
    write('staged', 'again\n')
    git('add', 'staged')
    git('rm', '-q', 'deleted')
    write('edited', 'again\n')
    write('untracked', '')

    expect(changedPaths(dir).toSorted()).toEqual(
      ['committed', 'deleted', 'edited', 'new name é', 'renamed', 'staged', 'untracked'].toSorted(),
    )
  })
})

describe('the command', () => {
  // A copy, on any free port: this suite also runs inside a gate, which holds the real one.
  beforeEach(() => {
    cpSync(join(REPO_ROOT, 'scripts/lib'), join(dir, 'scripts/lib'), { recursive: true })
    const gate = readFileSync(join(REPO_ROOT, 'scripts/gate.mjs'), 'utf8')
    const onAnyPort = gate.replace(/(?<=const TURN_PORT = )\d+/, '0')
    expect(onAnyPort).not.toBe(gate)
    writeFileSync(join(dir, 'scripts/gate.mjs'), onAnyPort)
  })

  it('leaves out the suite that a change cannot reach and says so, and runs it with `--all`', () => {
    const git = (...args) => gitIn(dir, ...args)
    mkdirSync(join(dir, 'bin'))
    writeFileSync(join(dir, 'bin/pnpm'), '#!/bin/sh\necho "$*" >> "$RAN"\n', { mode: 0o755 })
    writeFileSync(join(dir, '.gitignore'), 'phon-gate-*\n')
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Maintainer')
    git('config', 'user.email', 'maintainer@users.noreply.github.com')
    git('add', '.')
    git('commit', '-qm', 'Start')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    mkdirSync(join(dir, 'apps/app'), { recursive: true })
    writeFileSync(join(dir, 'apps/app/store.ts'), '')
    const gate = (...args) => {
      const ran = join(dir, '.git', `ran${args.join('')}`)
      const { stdout, status } = spawnSync('node', [join(dir, 'scripts/gate.mjs'), ...args], {
        env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, RAN: ran },
        encoding: 'utf8',
        timeout: 20_000,
      })
      expect(status).toBe(0)
      const commands = readFileSync(ran, 'utf8')
      return {
        app: commands.includes('@phon/app'),
        server: commands.includes('@phon/server'),
        said: /^left out.*server/m.test(stdout),
      }
    }

    expect(gate()).toEqual({ app: true, server: false, said: true })
    expect(gate('--all')).toEqual({ app: true, server: true, said: false })
  })

  it('ends, and frees its turn, when the checks cannot start', async () => {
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
