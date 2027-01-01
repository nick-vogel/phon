// Builds the environment of one history eval run, and runs Claude Code in it.
//
// The template is the working tree as it stands, uncommitted edits included, so an edit to
// AGENTS.md, a rule, a skill or a script is measured before it is committed. `--arm` takes a commit
// in its place. Neither holds evals/, any git history or a remote, so a session cannot read the
// graders, find an answer in the log, or push.
import { spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { envWithoutGitDiscovery } from '../../../scripts/lib/repo-root.mjs'

/** Runs a command to its end and answers its standard output, or throws with what it wrote. */
export function sh(command, args, { cwd, env, input } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...envWithoutGitDiscovery(), ...env },
    input,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')}: ${result.stderr || result.error || ''}`)
  }
  return result.stdout.trim()
}

/** The git tree of the working tree, untracked files included, without touching the real index. */
function workingTree(repo, scratch) {
  const env = { GIT_INDEX_FILE: join(scratch, 'index') }
  sh('git', ['read-tree', 'HEAD'], { cwd: repo, env })
  sh('git', ['add', '--all'], { cwd: repo, env })
  return sh('git', ['write-tree'], { cwd: repo, env })
}

const author = [
  '-c',
  'user.name=evals',
  '-c',
  'user.email=evals@users.noreply.github.com',
  '-c',
  'commit.gpgsign=false',
]

/** Commits everything in the tree, so a grader's `git diff` shows the session's work alone. */
export function commitAll(tree, message) {
  sh('git', ['add', '--all'], { cwd: tree })
  sh('git', [...author, 'commit', '-q', '--allow-empty', '--no-verify', '-m', message], {
    cwd: tree,
  })
}

/**
 * The review folders that speak of these evals, which would tell a session what it is graded on: by
 * their folder, or by the script's name.
 */
function reviewsOfTheEvals(repo, tree) {
  // Not `sh`: git grep ends with 1 when it finds none.
  const { stdout } = spawnSync(
    'git',
    ['grep', '-lz', '--full-name', '-E', 'evals[/:]', tree, '--', 'docs/reviews'],
    { cwd: repo, env: envWithoutGitDiscovery(), encoding: 'utf8' },
  )
  const files = stdout
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(entry.indexOf(':') + 1))
  // A repro sits in `repro/` in its review's folder. A file with no folder of its own goes alone.
  const folders = files.map((file) => dirname(file).replace(/\/repro(?:\/.*)?$/, ''))
  return new Set(folders.map((folder, at) => (folder === 'docs/reviews' ? files[at] : folder)))
}

/**
 * Tests that make and delete an `.env` file. Where the user's own settings deny reading one, the sandbox
 * refuses that too. `pnpm gate` then fails in every session, and the session looks for a fault that its
 * own change does not have.
 */
const refusedInSandbox = ['scratch-tree', 'with-env', 'with-env-cli'].map(
  (name) => `scripts/lib/${name}.test.mjs`,
)

/** Writes the arm's files to `<scratch>/template`, installs its packages, and commits it. */
export function buildTemplate({ repo, arm, scratch }) {
  const template = join(scratch, 'template')
  mkdirSync(template, { recursive: true })
  const tree = arm
    ? sh('git', ['rev-parse', '--verify', `${arm}^{tree}`], { cwd: repo })
    : workingTree(repo, scratch)
  const archive = join(scratch, 'arm.tar')
  sh('git', ['archive', '--format=tar', `--output=${archive}`, tree], { cwd: repo })
  sh('tar', ['-xf', archive, '-C', template])
  rmSync(archive)
  for (const path of ['evals', ...refusedInSandbox, ...reviewsOfTheEvals(repo, tree)]) {
    rmSync(join(template, path), { recursive: true, force: true })
  }
  sh('git', ['init', '-q', '-b', 'main'], { cwd: template })
  // A session cannot read the keys that a user's own settings may sign commits with.
  sh('git', ['config', 'commit.gpgsign', 'false'], { cwd: template })
  // Nor the user's own ignore file, and git says so at every command.
  sh('git', ['config', 'core.excludesFile', '/dev/null'], { cwd: template })
  if (existsSync(join(template, 'pnpm-lock.yaml'))) {
    sh('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], { cwd: template })
  }
  commitAll(template, 'The tree the session starts from')
  // The checks read the commits since `origin/main`. The ref stands alone, with no remote behind it.
  sh('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: template })
  return { template, tree }
}

// clonefile(2) copies a whole folder in one call, where `cp -Rc` calls it for each file. Node has no binding for it, and macOS has Python.
const cloneFolder = `
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.clonefile(sys.argv[1].encode(), sys.argv[2].encode(), 0):
    sys.exit(os.strerror(ctypes.get_errno()))
`

/** A private copy of the template for one run. On macOS the copy shares its blocks until written. */
export function copyTemplate(template, target) {
  if (process.platform === 'darwin') sh('python3', ['-c', cloneFolder, template, target])
  else cpSync(template, target, { recursive: true, verbatimSymlinks: true })
}

// What a session gets of this process's environment. Everything else stays out: a token or a database
// URL, what the session that started this one set, and ANTHROPIC_API_KEY, which would bill the API in
// place of the signed-in plan.
const keptEnv =
  /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|LANG|LC_\w+|TERM|COLORTERM|TZ|PNPM_HOME|CLAUDE_CONFIG_DIR)$/

export function sessionEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => keptEnv.test(name))
  return { ...Object.fromEntries(kept), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }
}

/**
 * What a session may reach. It runs in `bypassPermissions`, as the real ones do. So settings that
 * hold in every mode are the fence: the file tools stay inside the run's tree, and Bash stays in the
 * sandbox, which writes only there and in its own temporary folder, and reaches no other machine. It
 * does reach the ports of this one, since the server's tests listen on one. So the commands that
 * drive a phone through such a port are refused by name. Claude Code still reads its own files under
 * ~/.claude, such as the skills. `closed` names the folders no tool may read wherever they are: this
 * repository, which holds the graders and the history, and the results.
 */
export function sessionSettings({
  closed = [],
  home = homedir(),
  config = process.env.CLAUDE_CONFIG_DIR,
} = {}) {
  // The transcripts hold how earlier sessions solved the same work. The rest hold credentials.
  const paths = [
    ...(config ? [join(resolve(config), 'projects')] : []),
    ...['.claude/projects', '.config', '.ssh', '.aws', '.gnupg', '.kube', '.docker', '.t3'].map(
      (path) => join(home, path),
    ),
    // Where the other sessions of this user keep their output and their scratch trees.
    `/tmp/claude-${userInfo().uid}`,
    `/private/tmp/claude-${userInfo().uid}`,
    ...closed,
  ]
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], strictAllowlist: true, allowLocalBinding: true },
      filesystem: {
        denyRead: paths,
        // The home folder is closed as a whole. `pnpm` runs from there, and the user's own
        // instructions send an agent to the docs beside them. The router tests take the compiled
        // packages from a store there, or compile them all again in each session.
        allowRead: [
          'Library/pnpm',
          'Library/Preferences/pnpm',
          'Library/Caches/phon/jest-packages',
          '.claude/docs',
        ].map((path) => join(home, path)),
      },
    },
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      // A rule for an absolute path starts with two slashes.
      deny: [
        'Edit(~/**)',
        ...paths.map((path) => `Read(/${path}/**)`),
        ...['adb', 'agent-device', 'xcrun', 'eas', 'maestro'].map((name) => `Bash(${name}:*)`),
      ],
    },
  }
}

export const defaults = { model: 'claude-opus-5-6', effort: 'high', turns: 60, minutes: 25 }

/** The `claude` arguments of a session, its prompt left to standard input. */
export function sessionArgs({ model, effort, turns, user, systemPromptFile, closed }) {
  return [
    '-p',
    '--model',
    model,
    '--effort',
    effort,
    '--max-turns',
    String(turns),
    '--output-format',
    'stream-json',
    '--verbose',
    '--no-session-persistence',
    // No MCP server: one signed in on this machine reaches real accounts.
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--permission-mode',
    'bypassPermissions',
    // The default set without what reaches other sessions, the web or the maintainer's phone. It
    // has no Grep or Glob on macOS, so the shell is how a session searches.
    '--tools',
    'Bash,Read,Edit,Write,Skill,Monitor,TaskStop',
    '--setting-sources',
    user ? 'user,project' : 'project',
    '--settings',
    JSON.stringify(sessionSettings({ closed })),
    ...(systemPromptFile ? ['--append-system-prompt-file', systemPromptFile] : []),
  ]
}

const running = new Map()

const read = (command, args) =>
  spawnSync(command, args, { encoding: 'utf8', maxBuffer: Number.POSITIVE_INFINITY }).stdout ?? ''

/** The seconds of an elapsed time as `ps` prints it: `[[days-]hours:]minutes:seconds`. */
export function secondsOf(elapsed) {
  const [clock, days = 0] = elapsed.split('-').reverse()
  return clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + days * 86_400
}

/**
 * The processes that a session of this runner can have started, each with its parent and its group:
 * those no older than the runner. Or `null` when `ps` cannot say. To ask `lsof` for the folder of
 * every process took 129 ms on a Mac with 800 of them, and 36 ms for 8 (2026-12-31).
 */
function youngProcesses() {
  const { status, stdout } = spawnSync('ps', ['-axo', 'pid=,ppid=,pgid=,etime='], {
    encoding: 'utf8',
    maxBuffer: Number.POSITIVE_INFINITY,
  })
  if (status !== 0 || !stdout.trim()) return null
  // By the wall clock, as in `ps`: `process.uptime()` stands still while a Mac sleeps. And after the
  // list, since it can sleep in between. The minute is for a clock that was set back since the start.
  const oldest = (Date.now() - performance.timeOrigin) / 1000 + 60
  return stdout
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, , , elapsed]) => secondsOf(elapsed) <= oldest)
    .map((fields) => fields.slice(0, 3).map(Number))
}

const notListed = 'cannot list the processes, so what a session started can still run'

const markOf = (tree) => `SESSION_FOLDER=${tree}`

/**
 * Those of the processes that work in one of the folders, or hold a session's mark for a folder in one.
 * macOS shows no environment for its own programs, such as `sh`, and a server can change folder. Without
 * `pids` it looks at every process.
 */
function markedBy(trees, pids) {
  const isInTree = (folder) => trees.some((tree) => `${folder}/`.startsWith(`${tree}/`))
  if (process.platform === 'linux') {
    const all = () => readdirSync('/proc').filter((name) => /^\d+$/.test(name))
    return (pids ?? all().map(Number)).filter((pid) => {
      try {
        if (isInTree(readlinkSync(`/proc/${pid}/cwd`))) return true
        return readFileSync(`/proc/${pid}/environ`, 'utf8')
          .split('\0')
          .some((entry) => trees.some((tree) => `${entry}/`.startsWith(`${markOf(tree)}/`)))
      } catch {
        // It has ended, or is another user's.
        return false
      }
    })
  }
  const only = pids ? ['-p', pids.join(',')] : []
  const folders = read('lsof', ['-a', '-d', 'cwd', '-Fpn', ...only]).matchAll(
    /^p(\d+)\nfcwd\nn(.*)$/gm,
  )
  const everyOne = pids ? '' : 'ax'
  const environments = read('ps', [`-${everyOne}Eww`, '-o', 'pid=,command=', ...only]).split('\n')
  return [
    ...[...folders].filter(([, , folder]) => isInTree(folder)).map(([, pid]) => Number(pid)),
    ...environments
      .filter((line) =>
        trees.some((tree) =>
          [' ', '/'].some((end) => `${line} `.includes(` ${markOf(tree)}${end}`)),
        ),
      )
      .map((line) => Number.parseInt(line, 10)),
  ]
}

/**
 * The process groups of a session as they stand. It leads its own, and a command it runs can lead
 * another. What it started goes by its parent, or by the session's mark once that parent has ended,
 * as with `server &`, which outlives its shell. Or `null` when the processes cannot be listed.
 */
function groupsOf(child, tree) {
  const processes = youngProcesses()
  if (!processes) return null
  const marked = markedBy(
    [tree],
    processes.map(([pid]) => pid),
  )
  const family = new Set([child.pid, ...marked])
  const groups = new Set([child.pid])
  // Until a pass finds no one new: `ps` does not list a parent before its children.
  for (let size = 0; size < family.size; ) {
    size = family.size
    for (const [pid, parent, group] of processes) {
      if (!family.has(pid) && !family.has(parent)) continue
      family.add(pid)
      groups.add(group)
    }
  }
  groups.delete(processes.find(([pid]) => pid === process.pid)?.[2])
  return groups
}

/** Signals a process group, and answers whether any of it was still there. */
function signal(group, name) {
  try {
    return process.kill(-group, name)
  } catch {
    return false
  }
}

const ending = new Map()

/** Ends a session and all it started: asks first, and stops asking after two seconds. */
function end(child, tree) {
  if (!ending.has(child)) ending.set(child, endGroups(child, tree))
  return ending.get(child)
}

async function endGroups(child, tree) {
  const began = Date.now()
  const asked = new Set()
  /** The looks in a row that got no list. After ten of them, a second, the rest would not either. */
  let unlisted = 0
  // Looks again each time, since a session can start a command while it ends. Ten seconds in all:
  // nothing ends a process that is stuck in the kernel.
  for (let waited = 0; waited < 10_000; waited = Date.now() - began) {
    // Before the look: whatever these started last is there to find once they are gone.
    const left = [...asked].filter((group) => signal(group, waited < 2000 ? 0 : 'SIGKILL'))
    const groups = groupsOf(child, tree)
    unlisted = groups ? 0 : unlisted + 1
    // The session's own group is known without a list.
    const found = [...(groups ?? [child.pid])].filter(
      (group) => !asked.has(group) && signal(group, 'SIGTERM'),
    )
    for (const group of found) asked.add(group)
    if (left.length + found.length === 0 && (groups || unlisted >= 10)) break
    await sleep(100)
  }
  if (unlisted > 0) console.error(`evals: ${notListed}`)
  // What the session wrote last can still be on its way. A process that got away can hold these open
  // for good, and `close` waits for them.
  const late = Date.now() + 5000
  while (!(child.stdout.closed && child.stderr.closed) && Date.now() < late) await sleep(50)
  child.stdout.destroy()
  child.stderr.destroy()
}

let stopping = false

export const isStopping = () => stopping

/** Ends every session still running, and answers once they are gone. No other can start after it. */
export async function stopSessions() {
  stopping = true
  await Promise.all([...running].map(([child, { tree }]) => end(child, tree)))
  await Promise.all([...running.values()].map(({ ended }) => ended))
}

/** Who else than the signed-in plan one line of the stream says is paying, or undefined. */
function otherPayer(line) {
  if (!/"subtype":"init"|"type":"rate_limit_event"/.test(line)) return undefined
  let event
  try {
    event = JSON.parse(line)
  } catch {
    // Half a line, or no event at all.
    return undefined
  }
  if (event.type === 'rate_limit_event') {
    // A plan that has run out goes on at the API's prices where its owner allows that.
    return event.rate_limit_info?.isUsingOverage ? 'usage beyond the plan' : undefined
  }
  if (event.type !== 'system') return undefined
  const source = event.apiKeySource ?? 'an unnamed source'
  return source === 'none' ? undefined : source
}

/**
 * Runs one session in `cwd`, a folder of its own, since what works in there ends with the session.
 * Answers its stream, stopping it after `minutes`, or undefined when `stopSessions` ended it. Throws
 * as soon as the stream says that anything but the signed-in plan pays for it.
 */
export async function runSession({ command = 'claude', args, cwd, env, prompt, minutes }) {
  if (stopping) return undefined
  const began = Date.now()
  const tree = realpathSync.native(cwd)
  const child = spawn(command, args, {
    cwd,
    env: { ...sessionEnv(), ...env, SESSION_FOLDER: tree },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true,
  })
  const failure = new Promise((resolve) => child.on('error', resolve))
  const closed = new Promise((resolve) => child.on('close', () => resolve()))
  // A session that ends by itself can leave a server behind too.
  child.on('exit', () => void end(child, tree))
  const ended = Promise.race([failure, closed.then(() => end(child, tree))]).finally(() =>
    running.delete(child),
  )
  running.set(child, { tree, ended })
  let stream = ''
  let stderr = ''
  let unread = ''
  let paidBy
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    void end(child, tree)
  }, minutes * 60_000)
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stream += chunk
    const lines = (unread + chunk).split('\n')
    unread = lines.pop()
    for (const line of lines) paidBy ??= otherPayer(line)
    if (paidBy) void stopSessions()
  })
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr += chunk
  })
  child.stdin.on('error', () => {})
  child.stdin.end(prompt)
  const error = await ended
  clearTimeout(timer)
  if (error) throw error
  // The last line can end without a break.
  paidBy ??= otherPayer(unread)
  if (paidBy) {
    throw new Error(`the session was billed to ${paidBy}, not to the subscription`)
  }
  if (stopping) return undefined
  return { stream, stderr, timedOut, seconds: Math.round((Date.now() - began) / 1000) }
}

/**
 * Ends what still works in these folders of the runs. A grader runs the tests that a session left, and what
 * those started has no group of its own to end it by.
 */
export async function endWorkIn(folders) {
  const trees = folders.map((folder) => realpathSync.native(folder))
  let processes
  let empty = 0
  for (let look = 0; look < 20; look += 1) {
    processes = youngProcesses()
    const pids = processes?.map(([pid]) => pid)
    const found = markedBy(trees, pids).filter((pid) => pid !== process.pid)
    // What a process starts once the list is made is not on it, so a second list has to be empty too.
    empty = processes && found.length === 0 ? empty + 1 : 0
    if (empty === 2) return
    for (const pid of found) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // It ended by itself.
      }
    }
    if (empty === 0) await sleep(100)
  }
  if (!processes) throw new Error(notListed)
}

/** Where the runs' trees go: outside every repository, so git never finds one above them. */
export const scratchRoot = join(tmpdir(), 'phon-history-evals')
