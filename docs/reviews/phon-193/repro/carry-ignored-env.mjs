import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { makeScratchTree } from '../../../../scripts/lib/scratch-tree.mjs'

const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n"
const base = realpathSync(mkdtempSync(join(tmpdir(), 'repro-193-carry-')))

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

let failed = false
try {
  const root = join(base, 'repo')
  mkdirSync(root, { recursive: true })
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Maintainer')
  git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  put(root, '.gitignore', 'node_modules/\n.env\n')
  put(root, 'package.json', `${JSON.stringify({ name: 'scratch', private: true })}\n`)
  put(root, 'pnpm-lock.yaml', LOCK)
  put(root, 'apps/server/entry', 'tracked file\n')
  git(root, 'add', '.')
  git(root, 'commit', '-q', '-m', 'First commit')
  put(root, 'node_modules/.pnpm/lock.yaml', LOCK)

  rmSync(join(root, 'apps/server/entry'))
  put(root, 'apps/server/entry/index.js', 'replacement\n')
  put(root, 'apps/server/entry/.env', 'SECRET=from-dir\n')

  const nested = join(root, 'nested-repo')
  mkdirSync(nested, { recursive: true })
  git(nested, 'init', '-q', '-b', 'main')
  put(nested, '.env', 'SECRET=from-nested\n')
  put(nested, 'readme.md', 'nested\n')

  symlinkSync('does-not-exist', join(root, 'apps/server/dangling'))

  const tree = makeScratchTree(root)
  try {
    if (existsSync(join(tree, 'apps/server/entry/.env'))) {
      failed = true
      console.error('FAIL: ignored .env inside directory replacing a tracked file was carried over')
    }
    if (!existsSync(join(tree, 'apps/server/entry/index.js'))) {
      failed = true
      console.error('FAIL: non-ignored file inside directory replacing a tracked file was lost')
    }
    if (existsSync(join(tree, 'nested-repo/.env'))) {
      failed = true
      console.error('FAIL: ignored .env inside untracked nested git repo was carried over')
    }
    const dangling = lstatSync(join(tree, 'apps/server/dangling'), { throwIfNoEntry: false })
    if (!dangling?.isSymbolicLink()) {
      failed = true
      console.error('FAIL: uncommitted broken symlink was dropped')
    }
    if (!failed) console.log('PASS: no ignored files leaked and broken symlink preserved')
  } finally {
    rmSync(tree, { recursive: true, force: true })
  }
} finally {
  rmSync(base, { recursive: true, force: true })
}

process.exit(failed ? 1 : 0)
