// The history evals: work that agents in this repository got wrong again and again, given to real
// Claude Code sessions, and graded by scripts. evals/history/README.md says how to add and tune one.
//
//   pnpm evals:history --out <dir> [--task <id>]... [--trials 5] [--jobs 3] [--arm <commit>]
//                      [--label <name>] [--model <id>] [--effort <level>] [--no-user]
//                      [--append-system-prompt-file <file>] [--minutes 25] [--keep]
//
// Each run writes `<label>/<task>-<trial>.jsonl`, the session's stream, and one row to
// `<label>/rows.jsonl`. `--out` sits outside the repository, since a stream holds what the session
// read from this machine.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  buildTemplate,
  defaults,
  endWorkIn,
  isStopping,
  runSession,
  scratchRoot,
  sessionArgs,
  sh,
  stopSessions,
} from './lib/run.mjs'
import { noSlips, slipsOf } from './lib/slips.mjs'
import { inThread } from './lib/step.mjs'
import { readTranscript } from './lib/transcript.mjs'

const tasksDir = fileURLToPath(new URL('./tasks/', import.meta.url))

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    task: { type: 'string', multiple: true },
    trials: { type: 'string', default: '5' },
    jobs: { type: 'string', default: '3' },
    arm: { type: 'string' },
    label: { type: 'string', default: 'run' },
    model: { type: 'string', default: defaults.model },
    effort: { type: 'string', default: defaults.effort },
    'no-user': { type: 'boolean', default: false },
    'append-system-prompt-file': { type: 'string' },
    minutes: { type: 'string', default: String(defaults.minutes) },
    keep: { type: 'boolean', default: false },
    // The tests' stand-ins for the CLI and the task set.
    agent: { type: 'string', default: 'claude' },
    tasks: { type: 'string', default: tasksDir },
  },
})

function refuse(message) {
  console.error(message)
  process.exit(2)
}

// The native call answers a path in the case it has on disk, where macOS opens it in any case.
const real = realpathSync.native
const repo = real(sh('git', ['rev-parse', '--show-toplevel']))
const gitDir = real(sh('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']))
// Git lists a worktree until it is pruned, also when its folder is gone.
const checkouts = sh('git', ['worktree', 'list', '--porcelain'])
  .split('\n')
  .filter((line) => line.startsWith('worktree '))
  .map((line) => line.slice('worktree '.length))
  .filter((path) => existsSync(path))
  .map((path) => real(path))
const [trials, jobs] = [values.trials, values.jobs].map(Number)
if (![trials, jobs].every((count) => Number.isInteger(count) && count > 0)) {
  refuse('--trials and --jobs are whole numbers from 1')
}
const minutes = Number(values.minutes)
if (!(minutes > 0)) refuse('--minutes is a number above 0')
if (!/^\w[\w.-]*$/.test(values.label)) refuse('--label is one folder name')
if (!values.out) refuse('--out <dir> names a folder for the rows and the streams')
/** Whether the path is the folder or inside it. Both are real paths. */
function isIn(folder, path) {
  const from = relative(folder, path)
  return from === '' || (from !== '..' && !from.startsWith(`..${sep}`))
}

function identityOf(folder) {
  const { dev, ino } = statSync(folder)
  return `${dev}:${ino}`
}

/** Whether the path leads into a checkout, once every link in it is followed. */
function isInRepo(path) {
  let found = resolve(path)
  const missing = []
  for (;;) {
    try {
      found = join(real(found), ...missing)
      break
    } catch {
      missing.unshift(found.slice(found.lastIndexOf(sep) + 1))
      found = resolve(found, '..')
    }
  }
  // By identity and not by name: macOS has a second path to every folder, under /System/Volumes/Data.
  const kept = new Set([repo, gitDir, ...checkouts].map(identityOf))
  for (let folder = found; folder !== dirname(folder); folder = dirname(folder)) {
    if (existsSync(folder) && kept.has(identityOf(folder))) return true
    // Another repository's checkout, or a second clone of this one.
    if (existsSync(join(folder, '.git'))) return true
  }
  return false
}
const out = join(resolve(values.out), values.label)
if (isInRepo(out)) refuse('--out is inside a git checkout, and a stream is private')
if (existsSync(join(out, 'rows.jsonl'))) refuse(`${out} holds a run. Pick another --label`)

const ids =
  (values.task && [...new Set(values.task)]) ??
  readdirSync(values.tasks, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort()
if (!ids.every((id) => /^\w[\w.-]*$/.test(id))) refuse('--task is the name of one task')
const tasks = ids.map((id) => {
  const dir = resolve(values.tasks, id)
  return { id, dir, prompt: readFileSync(join(dir, 'prompt.md'), 'utf8') }
})

mkdirSync(out, { recursive: true })
mkdirSync(scratchRoot, { recursive: true })
const scratch = mkdtempSync(join(scratchRoot, 'run-'))
/** The folders of results: all of `--out`, or only its labels where it holds more, such as `~` or `/tmp`. */
function resultFolders() {
  const all = real(values.out)
  if (![homedir(), scratch, '/tmp'].some((path) => isIn(all, real(path)))) return [all, real(out)]
  const labels = readdirSync(all).map((name) => join(all, name))
  return [out, ...labels.filter((label) => existsSync(join(label, 'rows.jsonl')))].map((path) =>
    real(path),
  )
}

const args = sessionArgs({
  model: values.model,
  effort: values.effort,
  turns: defaults.turns,
  user: !values['no-user'],
  closed: [
    ...new Set([
      repo,
      gitDir,
      // `sessionSettings` closes ~/.t3 whole, and it can hold a hundred worktrees.
      ...checkouts.filter((path) => !isIn(join(real(homedir()), '.t3'), path)),
      ...resultFolders(),
    ]),
  ],
  systemPromptFile:
    values['append-system-prompt-file'] && resolve(values['append-system-prompt-file']),
})

// The maintainer's own list names real churches, so a session gets one that names none.
const privateTerms = join(scratch, 'private-terms.txt')
writeFileSync(privateTerms, 'Upper Marlow Fellowship\n')

// Claude Code runs this before each shell command, and what a hook of the repository adds after it. It
// takes back the one zsh option that the maintainer's own startup file has set since 2026-12-29, so a
// score tells what the repository does for a Mac without it.
const stockShell = join(scratch, 'stock-shell.sh')
writeFileSync(stockShell, 'builtin setopt NOMATCH 2>/dev/null || :\n')

/** The temporary folders of the runs that go on. */
const temporaries = new Set()

/** The runs still to start. */
const queue = []

/**
 * Ends what works in the run's folders and removes them, and only says so when it cannot: the error that
 * ended the run matters more. `--keep` keeps the trees, and nothing that runs in them.
 */
async function remove(temporary, tree) {
  const folders = [...temporary, tree]
  try {
    await endWorkIn(folders.filter((folder) => existsSync(folder)))
    for (const folder of values.keep ? temporary : folders)
      await rm(folder, { recursive: true, force: true, maxRetries: 5 })
  } catch (error) {
    console.error(`Left behind: ${error.message}`)
  }
}

/** Ends what still runs, then removes the runs' trees, in that order: a live session writes to them. */
async function cleanUp() {
  queue.length = 0
  await stopSessions()
  if (values.keep) console.log(`The trees are in ${scratch}`)
  await remove([...temporaries], scratch)
}

// A session does not share the terminal's process group, so a closed terminal has to end it here.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) {
  process.on(signal, async () => {
    await cleanUp()
    process.exit(1)
  })
}

const rows = []

/** What the task's grader says. One that throws fails its own run, and no other. */
async function graded(task, input) {
  try {
    return await inThread('grade', task.dir, input)
  } catch (error) {
    return [{ name: 'the grader ends', pass: false, detail: error.message }]
  }
}

async function runOne(template, treeId, task, trial) {
  const tree = join(scratch, `${task.id}-${trial}`)
  // Its own, or a session reads the logs and scratch trees that others left in the one they share. It
  // is short, since a socket's path has to be.
  const temporary = mkdtempSync('/tmp/phon-eval-')
  temporaries.add(temporary)
  try {
    const start = await inThread('prepare', task.dir, { template, tree })
    const session = await runSession({
      command: values.agent,
      args,
      cwd: tree,
      env: {
        PRIVATE_TERMS_FILE: privateTerms,
        CLAUDE_ENV_FILE: stockShell,
        CLAUDE_CODE_TMPDIR: temporary,
      },
      prompt: task.prompt,
      minutes,
    })
    if (!session) return
    const file = join(out, `${task.id}-${trial}.jsonl`)
    await writeFile(file, session.stream)
    const transcript = readTranscript(session.stream)
    const ended = session.timedOut ? `stopped after ${minutes} minutes` : transcript.ended
    const slips = slipsOf(transcript.shell)
    const checks =
      ended === 'success'
        ? await graded(task, { stream: session.stream, tree, start })
        : [{ name: 'the session ends', pass: false, detail: `${ended} ${session.stderr}`.trim() }]
    checks.push(noSlips(slips))
    const row = {
      label: values.label,
      task: task.id,
      trial,
      pass: checks.every(({ pass }) => pass),
      checks,
      arm: treeId,
      model: values.model,
      effort: values.effort,
      user: !values['no-user'],
      version: transcript.init?.claude_code_version,
      seconds: session.seconds,
      slips,
      ...transcript.usage,
    }
    rows.push(row)
    appendFileSync(join(out, 'rows.jsonl'), `${JSON.stringify(row)}\n`)
    const failed = checks.filter(({ pass }) => !pass)
    console.log(
      `${row.pass ? 'pass' : 'FAIL'}  ${task.id} ${trial}  ${row.turns} turns, ${row.seconds}s${failed
        .map(({ name, detail }) => `\n        ${name}: ${detail}`)
        .join('')}`,
    )
  } finally {
    await remove([temporary], tree)
    temporaries.delete(temporary)
  }
}

try {
  const { template, tree: treeId } = buildTemplate({ repo, arm: values.arm, scratch })
  for (let trial = 1; trial <= trials; trial += 1) {
    for (const task of tasks) queue.push([task, trial])
  }
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let next = queue.shift(); next && !isStopping(); next = queue.shift()) {
        await runOne(template, treeId, ...next)
      }
    }),
  )
} finally {
  await cleanUp()
}

console.log(`\n${values.label}`)
for (const { id } of tasks) {
  const own = rows.filter(({ task }) => task === id)
  const mean = (key) => Math.round(own.reduce((sum, row) => sum + row[key], 0) / own.length)
  const passed = own.filter(({ pass }) => pass).length
  console.log(
    `  ${passed}/${own.length}  ${id}  (mean ${mean('turns')} turns, ${mean('seconds')}s)`,
  )
}
console.log(`  ${rows.filter(({ pass }) => pass).length}/${rows.length}  all`)
for (const slip of new Set(rows.flatMap(({ slips }) => Object.keys(slips)))) {
  const hit = rows.filter(({ slips }) => slips[slip])
  const times = hit.reduce((sum, { slips }) => sum + slips[slip], 0)
  console.log(`  ${slip}: ${times} times in ${hit.length} runs`)
}
