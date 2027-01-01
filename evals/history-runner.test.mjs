import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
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
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { envWithoutGitDiscovery } from '../scripts/lib/repo-root.mjs'
import { endWorkIn, runSession } from './history/lib/run.mjs'
import { readTranscript } from './history/lib/transcript.mjs'

/** Runs git in that folder, also where a git hook started the test. */
const git = (cwd, ...args) =>
  spawnSync('git', args, { cwd, env: envWithoutGitDiscovery(), encoding: 'utf8' })

const runner = fileURLToPath(new URL('./history/run.mjs', import.meta.url))

/** A folder that goes when the test ends. A concurrent test has to pass its own hook. */
function scratch(whenDone = onTestFinished) {
  const dir = mkdtempSync(join(tmpdir(), 'evals-history-'))
  whenDone(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const pidsIn = (dir) =>
  readdirSync(dir)
    .filter((name) => name.startsWith('pid-'))
    .map((name) => Number(name.slice(4)))
const isAlive = (pid) => spawnSync('kill', ['-0', String(pid)]).status === 0

describe('the look for what a session left', () => {
  /** A process of a session of `root` that works elsewhere, which only its environment gives away. */
  async function leftBy(root) {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      cwd: '/',
      env: { ...process.env, SESSION_FOLDER: join(root, 'run-1') },
      stdio: 'ignore',
    })
    onTestFinished(() => void child.kill('SIGKILL'))
    await new Promise((resolve) => child.on('spawn', resolve))
    return new Promise((resolve) => child.on('exit', (_, signal) => resolve(signal)))
  }

  /** Puts a program first on the `PATH` that runs `script` in its place. */
  function putInPlaceOf(name, root, script) {
    const folder = join(root, 'bin')
    mkdirSync(folder)
    writeFileSync(join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
    vi.stubEnv('PATH', `${folder}:${process.env.PATH}`)
    onTestFinished(() => {
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
    })
  }

  /** Runs `script` in place of the `ps` that lists ages. */
  const listAgesWith = (root, script) =>
    putInPlaceOf('ps', root, `case "$*" in *etime*) ;; *) exec /bin/ps "$@" ;; esac\n${script}`)

  it('finds it also when the Mac sleeps for a day while it lists the processes', async () => {
    const root = realpathSync.native(scratch())
    const slept = join(root, 'slept')
    listAgesWith(
      root,
      `touch '${slept}'; /bin/ps "$@" | sed -E 's/ ([0-9]+:[0-9]+)$/ 01-00:\\1/; s/ ([0-9]+:[0-9]+:[0-9]+)$/ 01-\\1/'`,
    )
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + (existsSync(slept) ? 86_400_000 : 0))
    const ended = leftBy(root)
    await new Promise((resolve) => setTimeout(resolve, 200))
    await endWorkIn([root])

    expect(await Promise.race([ended, 'still runs'])).toBe('SIGKILL')
  })

  it('looks again when the processes could not be listed', async () => {
    const root = realpathSync.native(scratch())
    const failed = join(root, 'failed')
    listAgesWith(root, `[ -e '${failed}' ] && exec /bin/ps "$@"; touch '${failed}'; exit 1`)
    const ended = leftBy(root)
    await new Promise((resolve) => setTimeout(resolve, 200))
    await endWorkIn([root])

    expect(await Promise.race([ended, 'still runs'])).toBe('SIGKILL')
  })

  // Linux reads /proc for each process, and has no such gap between two programs.
  it.runIf(process.platform === 'darwin')(
    'finds what a program started and left behind in the middle of a look',
    async () => {
      const root = realpathSync.native(scratch())
      const tree = join(root, 'tree')
      mkdirSync(tree)
      const [go, pids] = [join(root, 'go'), join(root, 'pids')]
      mkdirSync(pids)
      const left = `require('node:fs').writeFileSync('${pids}/pid-' + process.pid, ''); setInterval(() => {}, 1000)`
      const launcher = `setInterval(() => {
        if (!require('node:fs').existsSync('${go}')) return
        require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(left)}], { stdio: 'ignore', detached: true }).unref()
        process.exit()
      }, 20)`
      // The list of processes is made by now, and holds the launcher alone.
      putInPlaceOf(
        'lsof',
        root,
        `touch '${go}'; until ls '${pids}' | grep -q pid; do sleep 0.02; done; exec /usr/sbin/lsof "$@"`,
      )
      const started = spawn(process.execPath, ['-e', launcher], { cwd: tree, stdio: 'ignore' })
      onTestFinished(() => {
        started.kill('SIGKILL')
        for (const pid of pidsIn(pids).filter(isAlive)) process.kill(pid, 'SIGKILL')
      })
      await new Promise((resolve) => started.on('spawn', resolve))
      await endWorkIn([tree])

      expect(pidsIn(pids)).toHaveLength(1)
      await vi.waitFor(() => expect(pidsIn(pids).filter(isAlive)).toEqual([]))
    },
  )

  it('says so when they never can be, and still ends what it can find', async () => {
    const root = realpathSync.native(scratch())
    // One folder for each way to end a process, so that neither does the work of the other.
    const [own, elsewhere] = [join(root, 'own'), join(root, 'elsewhere')]
    for (const folder of [own, elsewhere]) mkdirSync(folder)
    listAgesWith(root, 'exit 1')
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stubborn = `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync('${own}/pid-' + process.pid, ''); setInterval(() => {}, 1000)`
    const began = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(stubborn)}], { stdio: 'inherit' })
      console.log('42')
      setInterval(() => require('node:fs').readdirSync('${own}').length && process.exit(), 20)`
    onTestFinished(() => {
      for (const pid of pidsIn(own).filter(isAlive)) process.kill(pid, 'SIGKILL')
    })
    const left = leftBy(elsewhere)
    const [session] = await Promise.all([
      runSession({
        command: process.execPath,
        args: ['-e', began],
        cwd: own,
        prompt: '',
        minutes: 1,
      }),
      expect(endWorkIn([elsewhere])).rejects.toThrow('cannot list the processes'),
    ])

    expect(session).toMatchObject({ stream: '42\n', timedOut: false })
    expect(said).toHaveBeenCalledWith(expect.stringContaining('cannot list the processes'))
    expect(pidsIn(own)).toHaveLength(1)
    await vi.waitFor(() => expect(pidsIn(own).filter(isAlive)).toEqual([]))
    expect(await Promise.race([left, 'still runs'])).toBe('SIGKILL')
  })
})

describe('the runner', () => {
  // The stand-in for `claude`: it writes the tree it was given, then a stream.
  const agent = `#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const seen = {
  prompt: readFileSync(0, 'utf8'),
  rules: readFileSync('AGENTS.md', 'utf8'),
  evals: existsSync('evals'),
  reviews: readdirSync('docs/reviews'),
  scripts: readdirSync('scripts/lib'),
  commits: git('log', '--format=%s').split('\\n'),
  remotes: git('remote'),
  main: git('rev-parse', 'origin/main') === git('rev-parse', 'HEAD'),
  excludes: git('config', 'core.excludesFile'),
  terms: readFileSync(process.env.PRIVATE_TERMS_FILE, 'utf8'),
  shell: readFileSync(process.env.CLAUDE_ENV_FILE, 'utf8'),
  temporary: process.env.CLAUDE_CODE_TMPDIR,
}
writeFileSync(join(seen.temporary, 'left.log'), '')
writeFileSync('done.txt', 'done')
git('add', '.')
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'the work')
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: JSON.stringify(seen), usage: {} }))
`

  function start({ body = agent, whenDone } = {}) {
    const dir = scratch(whenDone)
    const repo = join(dir, 'repo')
    const task = join(dir, 'tasks', 'one')
    mkdirSync(join(repo, 'evals'), { recursive: true })
    mkdirSync(task, { recursive: true })
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'AGENTS.md'), 'committed')
    writeFileSync(join(repo, 'evals/answer.md'), 'the answer')
    mkdirSync(join(repo, 'scripts/lib'), { recursive: true })
    for (const name of ['gate', 'with-env']) {
      writeFileSync(join(repo, `scripts/lib/${name}.test.mjs`), '')
    }
    for (const [name, text] of [
      ['other/brief.md', 'a review of a screen'],
      ['this/brief.md', 'the grader wants done.txt'],
      ['named/brief.md', 'adds `pnpm evals:history`'],
      ['this/repro/one.mjs', "import '../../../../evals/history/tasks/one/grade.mjs'"],
      ['loose.md', 'evals/history/tasks/one/grade.mjs wants done.txt'],
    ]) {
      mkdirSync(dirname(join(repo, 'docs/reviews', name)), { recursive: true })
      writeFileSync(join(repo, 'docs/reviews', name), text)
    }
    git(repo, 'add', '.')
    git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'the secret history')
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
      status: () => git(repo, 'status', '--porcelain').stdout,
    }
  }

  /** The runner's end, for a test that runs next to others: `spawnSync` would hold them all. */
  function ended(args, options) {
    const child = spawn(process.execPath, args, options)
    let stderr = ''
    child.stderr.on('data', (data) => {
      stderr += data
    })
    return new Promise((resolve) => child.on('close', (status) => resolve({ status, stderr })))
  }

  // The tests that start the runner go together, since each mostly waits.
  async function run(whenDone) {
    const { dir, repo, args, status } = start({ whenDone })
    // A user who signs commits, with a key that the session cannot use.
    writeFileSync(
      join(dir, '.gitconfig'),
      '[user]\nname = t\nemail = t@t\n[commit]\ngpgsign = true\n[gpg]\nprogram = false\n',
    )
    const env = { ...process.env, HOME: dir }
    const result = await ended(args, { cwd: repo, env })
    return { dir, result, status: status() }
  }

  /** An agent that writes its pid to `pidFile` and its first event, and then never ends. */
  const endless = (pidFile, paidBy) => `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: '${paidBy}' }))
writeFileSync('${pidFile}-' + process.pid, '')
setInterval(() => {}, 1000)
`

  it.concurrent('gives the session the edited tree, with no history, remote or evals, and writes a row', async (test) => {
    const { dir, result, status } = await run(test.onTestFinished)
    const row = JSON.parse(readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8'))
    const stream = readFileSync(join(dir, 'out/run/one-1.jsonl'), 'utf8')

    expect(result.status).toBe(0)
    const { temporary, ...seen } = JSON.parse(readTranscript(stream).answer)
    expect(seen).toEqual({
      prompt: 'do it',
      rules: 'edited, not committed',
      evals: false,
      reviews: ['other'],
      // The sandbox can refuse what the other one does, and the gate would fail on it.
      scripts: ['gate.test.mjs'],
      commits: ['The tree the session starts from'],
      remotes: '',
      main: true,
      excludes: '/dev/null',
      terms: 'Upper Marlow Fellowship\n',
      shell: expect.stringContaining('setopt NOMATCH'),
    })
    expect(existsSync(temporary), 'its temporary folder is gone').toBe(false)
    expect(row).toMatchObject({ task: 'one', trial: 1, pass: false })
    expect(row.checks.map(({ pass }) => pass)).toEqual([true, false, true])
    expect(status, 'the real index is untouched').toBe(' M AGENTS.md\n')
  })

  it.concurrent('runs a task named twice once, and refuses a label that holds a run or a task by its path', async (test) => {
    const { dir, repo, args } = start({ whenDone: test.onTestFinished })
    const again = (...more) => ended([...args, ...more], { cwd: repo })
    const rows = () => readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8').trim().split('\n')

    expect((await again('--task', 'one', '--task', 'one', '--jobs', '2')).status).toBe(0)
    expect(rows()).toHaveLength(1)
    expect(await again()).toMatchObject({ status: 2, stderr: expect.stringContaining('--label') })
    expect(rows()).toHaveLength(1)
    expect(await again('--label', 'other', '--task', '../tasks/one')).toMatchObject({
      status: 2,
      stderr: expect.stringContaining('--task'),
    })
  })

  it.concurrent('fails the run whose grader throws or whose session takes too long, and goes on with the rest', async (test) => {
    const { dir, repo, args } = start({ whenDone: test.onTestFinished })
    const task = (id, grade) => {
      mkdirSync(join(dir, 'tasks', id))
      writeFileSync(join(dir, 'tasks', id, 'prompt.md'), id)
      writeFileSync(join(dir, 'tasks', id, 'grade.mjs'), grade)
    }
    task('a-throw', "export const grade = () => { throw new Error('the file is gone') }")
    task('b-wait', 'export const grade = () => []')
    writeFileSync(
      join(dir, 'agent.mjs'),
      agent.replace(
        "writeFileSync('done",
        "if (seen.prompt === 'b-wait') await new Promise((go) => setTimeout(go, 30_000))\n$&",
      ),
    )
    const limited = ['--label', 'limited', '--task', 'b-wait', '--minutes', '0.05']
    await ended([...args, '--task', 'a-throw', '--task', 'one'], { cwd: repo })
    await ended([...args, ...limited], { cwd: repo })
    const failed = ['run', 'limited'].flatMap((label) => {
      const rows = readFileSync(join(dir, 'out', label, 'rows.jsonl'), 'utf8')
        .trim()
        .split('\n')
      return rows.map((row) => {
        const { task: id, checks } = JSON.parse(row)
        return [id, checks.find(({ pass }) => !pass).detail]
      })
    })

    expect(Object.fromEntries(failed)).toEqual({
      'a-throw': expect.stringContaining('the file is gone'),
      one: 'on purpose',
      'b-wait': expect.stringContaining('stopped after 0.05 minutes'),
    })
  })

  it.concurrent('writes to no repository that a git hook names', async (test) => {
    const { dir, repo, args } = start({ whenDone: test.onTestFinished })
    git(dir, 'init', '-q', 'hooked')
    const env = { ...process.env, GIT_DIR: join(dir, 'hooked/.git') }
    const config = readFileSync(join(dir, 'hooked/.git/config'), 'utf8')
    const result = await ended(args, { cwd: repo, env })

    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(join(dir, 'hooked/.git/config'), 'utf8')).toBe(config)
    expect(git(join(dir, 'hooked'), 'log').status, 'no commit in it').not.toBe(0)
  })

  it.concurrent('closes the results of every label and every checkout to a session', async (test) => {
    const { dir, repo, args } = start({
      whenDone: test.onTestFinished,
      body: `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const settings = process.argv[process.argv.indexOf('--settings') + 1]
writeFileSync(join(import.meta.dirname, 'settings.json'), settings)
`,
    })
    git(repo, 'worktree', 'add', '-q', join(dir, 'worktree'))
    const root = realpathSync.native(dir)
    const temporary = join(root, 'tmp')
    mkdirSync(join(temporary, 'before'), { recursive: true })
    writeFileSync(join(temporary, 'before/rows.jsonl'), '')
    const closed = async (out) => {
      await ended(args.with(args.indexOf('--out') + 1, out), {
        cwd: repo,
        env: { ...process.env, TMPDIR: temporary },
      })
      const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
      return settings.sandbox.filesystem.denyRead
    }

    expect(await closed(join(dir, 'out'))).toEqual(
      expect.arrayContaining(['repo', 'worktree', 'out'].map((name) => join(root, name))),
    )
    const wide = await closed(temporary)
    expect(wide).toEqual(
      expect.arrayContaining(['run', 'before'].map((name) => join(temporary, name))),
    )
    expect(wide, 'the folder the sessions work in').not.toContain(temporary)

    const label = args.concat('--label', `evals-history-${process.pid}`)
    const own = join('/tmp', label.at(-1))
    test.onTestFinished(() => rmSync(own, { recursive: true, force: true }))
    await ended(label.with(args.indexOf('--out') + 1, '/tmp'), { cwd: repo })
    const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
    const { denyRead } = settings.sandbox.filesystem
    expect(denyRead).toContain(realpathSync.native(own))
    expect(denyRead, 'where each session has its temporary folder').not.toContain(
      realpathSync.native('/tmp'),
    )
  })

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

  it.concurrent('reads who pays from the events that say so, and from a last line without a break', async (test) => {
    const event = (value) => `console.log(JSON.stringify(${JSON.stringify(value)}))`
    const free = event({ type: 'system', subtype: 'init', apiKeySource: 'none' })
    const quotes = event({ type: 'assistant', message: { id: 'a', input: { subtype: 'init' } } })
    const broken = `console.log('half a line with "subtype":"init"')`
    const paid = `process.stdout.write('{"type":"system","subtype":"init","apiKeySource":"KEY"}')`
    const result = async (...lines) => {
      const body = ['#!/usr/bin/env node', ...lines].join('\n')
      const { repo, args } = start({ whenDone: test.onTestFinished, body })
      return ended(args, { cwd: repo })
    }

    expect(await result(free, quotes, broken)).toMatchObject({ status: 0 })
    expect((await result(paid)).stderr).toContain('billed to KEY')
  })

  it.concurrent('ends what a session of any of its trees left in another folder', async (test) => {
    const root = realpathSync.native(scratch(test.onTestFinished))
    const left = (folder) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        cwd: '/',
        env: { ...process.env, SESSION_FOLDER: folder },
        stdio: 'ignore',
      })
      test.onTestFinished(() => void child.kill('SIGKILL'))
      return new Promise((resolve) => child.on('spawn', () => resolve(child.pid)))
    }
    const [own, neighbour] = await Promise.all([left(join(root, 'run-1')), left(`${root}0`)])
    await endWorkIn([root])

    await vi.waitFor(() => expect(isAlive(own)).toBe(false), 10_000)
    expect(isAlive(neighbour), 'a folder whose name only starts the same').toBe(true)
  })

  it.concurrent('ends every session once the plan has run out and something else pays', async (test) => {
    const pids = scratch(test.onTestFinished)
    const body = endless(join(pids, 'pid'), 'none').concat(
      "console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { isUsingOverage: true } }))\n",
    )
    const { repo, args } = start({ whenDone: test.onTestFinished, body })
    const result = await ended(args, { cwd: repo })

    expect(result.stderr).toContain('billed to usage beyond the plan')
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  })

  it.concurrent('ends what a grader started, when the run ends and when it is stopped', async (test) => {
    const pids = scratch(test.onTestFinished)
    const { dir, repo, args } = start({ whenDone: test.onTestFinished })
    const child = `require('node:fs').writeFileSync('${join(pids, 'pid')}-' + process.pid, ''); setInterval(() => {}, 1000)`
    const grader = (spawning) => `import { spawn, spawnSync } from 'node:child_process'
export const grade = ({ tree }) => { ${spawning}(process.execPath, ['-e', ${JSON.stringify(child)}], { cwd: tree, stdio: 'ignore' }); return [] }`
    const file = join(dir, 'tasks/one/grade.mjs')

    writeFileSync(file, grader('spawn'))
    await ended([...args, '--keep'], { cwd: repo, env: { ...process.env, TMPDIR: dir } })
    expect(pidsIn(pids).filter(isAlive)).toEqual([])

    writeFileSync(file, grader('spawnSync'))
    const before = pidsIn(pids).length
    const runnerProcess = spawn(process.execPath, [...args, '--label', 'stopped'], { cwd: repo })
    const closed = new Promise((resolve) => runnerProcess.on('close', resolve))
    test.onTestFinished(() => void runnerProcess.kill('SIGKILL'))
    await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(before + 1), 30_000)
    runnerProcess.kill('SIGTERM')
    await closed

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
  })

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
    await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 30_000)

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
  ])('ends a stubborn process %s', async ([, act, stop], { onTestFinished: whenDone }) => {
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
    await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 30_000)

    if (stop) runnerProcess.kill(stop)
    await closed

    expect(pidsIn(pids).filter(isAlive)).toEqual([])
    expect(readdirSync(join(dir, 'phon-history-evals'))).toEqual([])
  })

  describe('refuses to write its results into', () => {
    let dir
    let repo
    beforeAll(() => {
      const made = start({ whenDone: () => {} })
      dir = made.dir
      repo = made.repo
      symlinkSync(repo, join(dir, 'link'))
      git(repo, 'worktree', 'add', '-q', join(dir, 'worktree'))
      git(dir, 'init', '-q', 'other')
    })
    afterAll(() => rmSync(dir, { recursive: true, force: true }))

    it.for([
      ['a folder in the repository', () => ['--out', join(repo, 'results')]],
      ['one whose name starts with two dots', () => ['--out', join(repo, '..results')]],
      ['a link to it', () => ['--out', join(dir, 'link', 'results')]],
      ['a label that names it', () => ['--out', '..', '--label', 'repo']],
      ['a label that is a link to it', () => ['--out', dir, '--label', 'link']],
      ['another worktree of it', () => ['--out', join(dir, 'worktree', 'results')]],
      ['a checkout of another repository', () => ['--out', join(dir, 'other', 'results')]],
      ...(process.platform === 'darwin'
        ? [
            ['its path in another case', () => ['--out', join(dir, 'REPO', 'results')]],
            [
              'its second path on macOS',
              () => ['--out', join('/System/Volumes/Data', realpathSync.native(repo), 'results')],
            ],
          ]
        : []),
    ])('%s', ([, where]) => {
      const result = spawnSync(process.execPath, [runner, ...where()], {
        cwd: repo,
        encoding: 'utf8',
      })

      expect(result).toMatchObject({ status: 2, stderr: expect.stringContaining('git checkout') })
    })

    it('a label that is a path', () => {
      const args = [runner, '--out', '..', '--label', 'repo/results']
      const result = spawnSync(process.execPath, args, { cwd: repo, encoding: 'utf8' })

      expect(result).toMatchObject({ status: 2, stderr: expect.stringContaining('--label') })
    })
  })
})
