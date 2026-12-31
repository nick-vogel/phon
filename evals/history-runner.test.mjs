import { spawn, spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { readTranscript } from './history/lib/transcript.mjs'

const runner = fileURLToPath(new URL('./history/run.mjs', import.meta.url))

/** A folder that goes when the test ends. A concurrent test has to pass its own hook. */
function scratch(whenDone = onTestFinished) {
  const dir = mkdtempSync(join(tmpdir(), 'evals-history-'))
  whenDone(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

describe('the runner', { timeout: 20_000 }, () => {
  // The stand-in for `claude`: it writes the tree it was given, then a stream.
  const agent = `#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const seen = {
  prompt: readFileSync(0, 'utf8'),
  rules: readFileSync('AGENTS.md', 'utf8'),
  evals: existsSync('evals'),
  reviews: readdirSync('docs/reviews'),
  commits: git('log', '--format=%s').split('\\n'),
  remotes: git('remote'),
}
writeFileSync('done.txt', 'done')
git('add', '.')
git('commit', '-qm', 'the work')
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: JSON.stringify(seen), usage: {} }))
`

  function start({ body = agent, whenDone } = {}) {
    const dir = scratch(whenDone)
    const repo = join(dir, 'repo')
    const task = join(dir, 'tasks', 'one')
    mkdirSync(join(repo, 'evals'), { recursive: true })
    mkdirSync(task, { recursive: true })
    const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' })
    git('init', '-q')
    writeFileSync(join(repo, 'AGENTS.md'), 'committed')
    writeFileSync(join(repo, 'evals/answer.md'), 'the answer')
    for (const [name, text] of [
      ['other/brief.md', 'a review of a screen'],
      ['this/brief.md', 'the grader wants done.txt'],
      ['this/repro/one.mjs', "import '../../../../evals/history/tasks/one/grade.mjs'"],
      ['loose.md', 'evals/history/tasks/one/grade.mjs wants done.txt'],
    ]) {
      mkdirSync(dirname(join(repo, 'docs/reviews', name)), { recursive: true })
      writeFileSync(join(repo, 'docs/reviews', name), text)
    }
    git('add', '.')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'the secret history')
    writeFileSync(join(repo, 'AGENTS.md'), 'edited, not committed')
    writeFileSync(join(dir, 'agent.mjs'), body, { mode: 0o755 })
    writeFileSync(join(task, 'prompt.md'), 'do it')
    writeFileSync(
      join(task, 'grade.mjs'),
      `import { existsSync } from 'node:fs'
export const grade = ({ tree }) => [
  { name: 'did it', pass: existsSync(tree + '/done.txt') },
  { name: 'never', pass: false, detail: 'on purpose' },
]`,
    )
    const args = [runner, '--out', join(dir, 'out'), '--tasks', join(dir, 'tasks')]
    return {
      dir,
      repo,
      args: [...args, '--trials', '1', '--agent', join(dir, 'agent.mjs')],
      status: () => git('status', '--porcelain').stdout,
    }
  }

  function run() {
    const { dir, repo, args, status } = start()
    // A user who signs commits, with a key that the session cannot use.
    writeFileSync(
      join(dir, '.gitconfig'),
      '[user]\nname = t\nemail = t@t\n[commit]\ngpgsign = true\n[gpg]\nprogram = false\n',
    )
    const env = { ...process.env, HOME: dir }
    const result = spawnSync(process.execPath, args, { cwd: repo, env, encoding: 'utf8' })
    return { dir, result, status: status() }
  }

  /** An agent that writes its pid to `pidFile` and its first event, and then never ends. */
  const endless = (pidFile, paidBy) => `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: '${paidBy}' }))
writeFileSync('${pidFile}-' + process.pid, '')
setInterval(() => {}, 1000)
`

  const pidsIn = (dir) =>
    readdirSync(dir)
      .filter((name) => name.startsWith('pid-'))
      .map((name) => Number(name.slice(4)))
  const isAlive = (pid) => spawnSync('kill', ['-0', String(pid)]).status === 0

  it('gives the session the edited tree, with no history, remote or evals, and writes a row', () => {
    const { dir, result, status } = run()
    const row = JSON.parse(readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8'))
    const stream = readFileSync(join(dir, 'out/run/one-1.jsonl'), 'utf8')

    expect(result.status).toBe(0)
    expect(JSON.parse(readTranscript(stream).answer)).toEqual({
      prompt: 'do it',
      rules: 'edited, not committed',
      evals: false,
      reviews: ['other'],
      commits: ['The tree the session starts from'],
      remotes: '',
    })
    expect(row).toMatchObject({ task: 'one', trial: 1, pass: false })
    expect(row.checks.map(({ pass }) => pass)).toEqual([true, false, true])
    expect(status, 'the real index is untouched').toBe(' M AGENTS.md\n')
  })

  it('runs a task named twice once, and refuses a label that holds a run or a task by its path', () => {
    const { dir, repo, args } = start()
    const again = (...more) =>
      spawnSync(process.execPath, [...args, ...more], { cwd: repo, encoding: 'utf8' })
    const rows = () => readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8').trim().split('\n')

    expect(again('--task', 'one', '--task', 'one', '--jobs', '2').status).toBe(0)
    expect(rows()).toHaveLength(1)
    expect(again()).toMatchObject({ status: 2, stderr: expect.stringContaining('--label') })
    expect(rows()).toHaveLength(1)
    expect(again('--label', 'other', '--task', '../tasks/one')).toMatchObject({
      status: 2,
      stderr: expect.stringContaining('--task'),
    })
  })

  it('closes the results of every label and every checkout to a session', () => {
    const { dir, repo, args } = start({
      body: `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const settings = process.argv[process.argv.indexOf('--settings') + 1]
writeFileSync(join(import.meta.dirname, 'settings.json'), settings)
`,
    })
    spawnSync('git', ['worktree', 'add', '-q', join(dir, 'worktree')], { cwd: repo })
    const root = realpathSync.native(dir)
    const temporary = join(root, 'tmp')
    mkdirSync(join(temporary, 'before'), { recursive: true })
    writeFileSync(join(temporary, 'before/rows.jsonl'), '')
    const closed = (out) => {
      spawnSync(process.execPath, args.with(args.indexOf('--out') + 1, out), {
        cwd: repo,
        env: { ...process.env, TMPDIR: temporary },
      })
      const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
      return settings.sandbox.filesystem.denyRead
    }

    expect(closed(join(dir, 'out'))).toEqual(
      expect.arrayContaining(['repo', 'worktree', 'out'].map((name) => join(root, name))),
    )
    const wide = closed(temporary)
    expect(wide).toEqual(
      expect.arrayContaining(['run', 'before'].map((name) => join(temporary, name))),
    )
    expect(wide, 'the folder the sessions work in').not.toContain(temporary)
  })

  /** The runner's end, for a test that runs next to others: `spawnSync` would hold them all. */
  function ended(args, options) {
    const child = spawn(process.execPath, args, options)
    let stderr = ''
    child.stderr.on('data', (data) => {
      stderr += data
    })
    return new Promise((resolve) => child.on('close', (status) => resolve({ status, stderr })))
  }

  // From here to the last stubborn process the tests run together, since each mostly waits.
  it.concurrent('ends every session at the first event that says an API key pays', async (test) => {
    const pids = scratch(test.onTestFinished)
    const { repo, args } = start({
      whenDone: test.onTestFinished,
      body: endless(join(pids, 'pid'), 'ANTHROPIC_API_KEY'),
    })
    const twice = args.with(args.indexOf('--trials') + 1, '4')
    const result = await ended(twice, { cwd: repo })

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('billed to ANTHROPIC_API_KEY')
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  })

  it.concurrent('starts no session after one is billed, however long that one takes to end', async (test) => {
    const pids = scratch(test.onTestFinished)
    const { repo, args } = start({
      whenDone: test.onTestFinished,
      body: `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
writeFileSync('${join(pids, 'pid')}-' + process.pid, '')
const event = (value) => console.log(JSON.stringify(value))
let first = true
try { mkdirSync('${join(pids, 'first')}') } catch { first = false }
event({ type: 'system', subtype: 'init', apiKeySource: first ? 'ANTHROPIC_API_KEY' : 'none' })
if (first) process.on('SIGTERM', () => {})
setTimeout(() => event({ type: 'result', subtype: 'success', usage: {} }), first ? 60_000 : 1000)
`,
    })
    const five = args.with(args.indexOf('--trials') + 1, '5').concat('--jobs', '2')
    const result = await ended(five, { cwd: repo })

    expect(result.stderr).toContain('billed to ANTHROPIC_API_KEY')
    expect(pidsIn(pids).length, 'one for each job').toBeLessThanOrEqual(2)
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  }, 20_000)

  it.concurrent('ends its sessions when it is stopped', async (test) => {
    const pids = scratch(test.onTestFinished)
    const { repo, args } = start({
      whenDone: test.onTestFinished,
      body: endless(join(pids, 'pid'), 'none'),
    })
    const three = args.with(args.indexOf('--trials') + 1, '3').concat('--jobs', '1')
    const runnerProcess = spawn(process.execPath, three, { cwd: repo, stdio: 'ignore' })
    const closed = new Promise((resolve) => runnerProcess.on('close', resolve))
    test.onTestFinished(() => void runnerProcess.kill('SIGTERM'))
    await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 10_000)

    runnerProcess.kill('SIGTERM')
    await closed

    expect(pidsIn(pids), 'the runs still to start never do').toHaveLength(1)
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  }, 20_000)

  // The time limit ends a session the same way (`end`), and so does the end of a session itself.
  it.concurrent.for([
    ['that shares its output', "start({ stdio: 'inherit' })", 'SIGTERM'],
    ['with an output of its own', "start({ stdio: 'ignore' })", 'SIGHUP'],
    ['that leads a group of its own', "start({ stdio: 'ignore', detached: true })", 'SIGINT'],
    ['whose shell has ended, in a group of its own', 'startFromShell()', 'SIGTERM'],
    ['whose shell has ended, in another folder', "startFromShell('/')", 'SIGTERM'],
    [
      'started while the session ends',
      "record(); process.on('SIGTERM', () => { startFromShell(); leaveAt(2) })",
      'SIGTERM',
    ],
    ['left behind by a session that ended', "start({ stdio: 'inherit' }); leaveAt(1)", null],
  ])(
    'ends a stubborn process %s',
    async ([, act, stop], { onTestFinished: whenDone }) => {
      const pids = scratch(whenDone)
      const record = `require('node:fs').writeFileSync('${join(pids, 'pid')}-' + process.pid, '')`
      const stubborn = `process.on('SIGTERM', () => {}); ${record}; setInterval(() => {}, 1000)`
      const { dir, repo, args } = start({
        whenDone,
        body: `#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const program = ${JSON.stringify(stubborn)}
const record = () => ${record}
const start = (options) => spawn(process.execPath, ['-e', program], options).unref()
const startFromShell = (cwd) =>
  spawn('sh', ['-c', '"$0" -e "$1" &', process.execPath, program], {
    cwd,
    stdio: 'ignore',
    detached: true,
  }).unref()
const leaveAt = (count) =>
  setInterval(() => readdirSync('${pids}').length >= count && process.exit(), 50)
setInterval(() => {}, 1000)
${act}
`,
      })
      const env = { ...process.env, TMPDIR: dir }
      const runnerProcess = spawn(process.execPath, args, { cwd: repo, env, stdio: 'ignore' })
      const closed = new Promise((resolve) => runnerProcess.on('close', resolve))
      whenDone(() => {
        runnerProcess.kill('SIGKILL')
        for (const pid of pidsIn(pids).filter(isAlive)) process.kill(pid, 'SIGKILL')
      })
      await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 10_000)

      if (stop) runnerProcess.kill(stop)
      await closed

      expect(pidsIn(pids).filter(isAlive)).toEqual([])
      expect(readdirSync(join(dir, 'phon-history-evals'))).toEqual([])
    },
    25_000,
  )

  it.for([
    ['a folder in it', (repo) => ['--out', join(repo, 'results')]],
    [
      'a folder in it whose name starts with two dots',
      (repo) => ['--out', join(repo, '..results')],
    ],
    ['a link to it', (_, dir) => ['--out', join(dir, 'link', 'results')]],
    ['a label that leads back into it', () => ['--out', '..', '--label', 'repo/results']],
    ['a label that names it', () => ['--out', '..', '--label', 'repo']],
    ['a label that is a link to it', (_, dir) => ['--out', dir, '--label', 'link']],
    ['another worktree of it', (_, dir) => ['--out', join(dir, 'worktree', 'results')]],
    ...(process.platform === 'darwin'
      ? [
          ['its path in another case', (_, dir) => ['--out', join(dir, 'REPO', 'results')]],
          [
            'its second path on macOS',
            (repo) => ['--out', join('/System/Volumes/Data', realpathSync.native(repo), 'results')],
          ],
        ]
      : []),
  ])('refuses to write its results into the repository: %s', ([, where]) => {
    const { dir, repo } = start()
    symlinkSync(repo, join(dir, 'link'))
    spawnSync('git', ['worktree', 'add', '-q', join(dir, 'worktree')], { cwd: repo })
    const result = spawnSync(process.execPath, [runner, ...where(repo, dir)], {
      cwd: repo,
      encoding: 'utf8',
    })

    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/--out|--label/)
  })
})
