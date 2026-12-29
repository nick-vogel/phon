import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { makeScratchTree } from '../../../../scripts/lib/scratch-tree.mjs'

const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n  apps/server: {}\n"
const base = realpathSync(mkdtempSync(join(tmpdir(), 'repro-193-subdir-')))

function git(cwd, ...args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
}

function put(root, file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

function makeFixture(name) {
  const root = join(base, name)
  mkdirSync(root, { recursive: true })
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Maintainer')
  git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  put(root, '.gitignore', 'node_modules/\n.env\n')
  put(root, 'package.json', `${JSON.stringify({ name: 'scratch', private: true })}\n`)
  put(root, 'pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n')
  put(root, 'pnpm-lock.yaml', LOCK)
  put(
    root,
    'apps/server/package.json',
    `${JSON.stringify({ name: '@scratch/server', private: true })}\n`,
  )
  git(root, 'add', '.')
  git(root, 'commit', '-q', '-m', 'First commit')
  put(root, 'node_modules/.pnpm/lock.yaml', LOCK)
  mkdirSync(join(root, 'apps/server/node_modules'), { recursive: true })
  return root
}

const cases = [
  ['pnpm -C apps/server up --offline', '.', ['-C', 'apps/server', 'up', '--offline']],
  ['cd apps/server && pnpm up --offline', 'apps/server', ['up', '--offline']],
  ['cd apps/server && pnpm prune', 'apps/server', ['prune']],
  ['cd apps/server && pnpm add --offline nope', 'apps/server', ['add', '--offline', 'nope']],
]

let failed = false
try {
  for (const [label, subdir, args] of cases) {
    const root = makeFixture(label.replace(/\W+/g, '_'))
    const tree = makeScratchTree(root)
    try {
      const result = spawnSync('pnpm', args, {
        cwd: join(tree, subdir),
        env: { ...process.env, CI: 'true' },
        encoding: 'utf8',
      })
      const output = result.stdout + result.stderr
      const blocked = result.status !== 0 && output.includes('--install')
      const stateWritten = existsSync(join(root, 'node_modules/.pnpm-workspace-state-v1.json'))
      if (!blocked || stateWritten) {
        failed = true
        console.error(
          `FAIL ${label}: exit=${result.status} blocked=${blocked} stateWritten=${stateWritten}`,
        )
      } else {
        console.log(`PASS ${label}`)
      }
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(base, { recursive: true, force: true })
}

process.exit(failed ? 1 : 0)
