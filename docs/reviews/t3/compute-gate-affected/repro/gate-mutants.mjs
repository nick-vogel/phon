// Breaks the gate one way at a time, each in a scratch tree of its own, and says whether
// `scripts/lib/gate.test.mjs` notices. Exits 1 while a break goes unnoticed.
// Run from the repository's root: node docs/reviews/t3/compute-gate-affected/repro/gate-mutants.mjs
import { execFile } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const SELECTION = 'values.all ? null : changedPaths(root)'
const BREAKS = [
  ['1', '--all is ignored', 'scripts/gate.mjs', SELECTION, 'changedPaths(root)'],
  ['1', 'nothing is ever left out', 'scripts/gate.mjs', SELECTION, 'null'],
  ['1', 'no change is ever seen', 'scripts/gate.mjs', SELECTION, '[]'],
  ['1', 'what was left out is not said', 'scripts/gate.mjs', 'running, skipped })', 'running })'],
  [
    '4',
    'a named folder counts anywhere in a path',
    'scripts/lib/gate.mjs',
    'path.startsWith(place)',
    'path.includes(place)',
  ],
  [
    '4',
    'the server suite ignores tsconfig.base.json',
    'scripts/lib/gate.mjs',
    "server: ['apps/app/',",
    "server: ['tsconfig.base.json', 'apps/app/',",
  ],
  [
    '4',
    'the app suite ignores patches/',
    'scripts/lib/gate.mjs',
    "app: ['evals/',",
    "app: ['patches/', 'evals/',",
  ],
  [
    '4',
    'an --exclude matches no file',
    'scripts/lib/gate.mjs',
    '`--exclude=${' + 'file}`',
    '`--exclude=/${' + 'file}`',
  ],
]

async function isNoticed([, , file, from, to]) {
  const { stdout } = await run('node', ['scripts/scratch-tree.mjs'])
  const tree = stdout.trim().split('\n').at(-1)
  try {
    const source = readFileSync(join(tree, file), 'utf8')
    if (!source.includes(from)) throw new Error(`${file} no longer holds: ${from}`)
    writeFileSync(
      join(tree, file),
      source.replace(from, () => to),
    )
    return await run('pnpm', ['exec', 'vitest', 'run', 'scripts/lib/gate.test.mjs'], {
      cwd: tree,
    }).then(
      () => false,
      () => true,
    )
  } finally {
    rmSync(tree, { recursive: true, force: true })
  }
}

const left = [...BREAKS]
async function work() {
  for (let next = left.shift(); next; next = left.shift()) {
    const noticed = await isNoticed(next)
    if (!noticed) process.exitCode = 1
    console.log(`finding ${next[0]}: ${noticed ? 'noticed  ' : 'UNNOTICED'} ${next[1]}`)
  }
}
await Promise.all([work(), work(), work()])
