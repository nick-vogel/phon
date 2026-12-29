import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { makeScratchTree } from '../../../../scripts/lib/scratch-tree.mjs'

const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n"

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim()
}

function put(base, file, text) {
  mkdirSync(dirname(join(base, file)), { recursive: true })
  writeFileSync(join(base, file), text)
}

const base = realpathSync(mkdtempSync(join(tmpdir(), 'repro-shared-workspace-link-')))
try {
  // Another checkout that owns the installed node_modules folders.
  const other = realpathSync(mkdtempSync(join(base, 'other-')))
  put(other, 'packages/api-types/index.js', 'from-other-checkout\n')
  put(other, 'node_modules/.pnpm/lock.yaml', LOCK)
  mkdirSync(join(other, 'apps/server/node_modules/@phon'), { recursive: true })
  symlinkSync(
    '../../../../packages/api-types',
    join(other, 'apps/server/node_modules/@phon/api-types'),
  )

  // This checkout borrows other's installed node_modules via symlinks.
  const root = realpathSync(mkdtempSync(join(base, 'root-')))
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Maintainer')
  git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  put(root, '.gitignore', 'node_modules/\n')
  put(root, 'package.json', '{"name":"root","private":true}\n')
  put(root, 'pnpm-lock.yaml', LOCK)
  put(root, 'packages/api-types/index.js', 'from-root-checkout\n')
  put(root, 'apps/server/index.js', 'server\n')
  git(root, 'add', '.')
  git(root, 'commit', '-q', '-m', 'init')
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')

  symlinkSync(join(other, 'node_modules'), join(root, 'node_modules'))
  symlinkSync(join(other, 'apps/server/node_modules'), join(root, 'apps/server/node_modules'))

  const tree = makeScratchTree(root)
  try {
    writeFileSync(join(tree, 'packages/api-types/index.js'), 'edited-in-scratch-tree\n')
    const linkTarget = readlinkSync(join(tree, 'apps/server/node_modules/@phon/api-types'))
    const resolvedText = readFileSync(
      join(tree, 'apps/server/node_modules/@phon/api-types/index.js'),
      'utf8',
    ).trim()
    assert.equal(
      resolvedText,
      'edited-in-scratch-tree',
      `expected tree/apps/server/node_modules/@phon/api-types to read tree's own copy, got "${resolvedText}" via link "${linkTarget}"`,
    )
    console.log('PASS: workspace package link resolved to scratch tree copy')
  } finally {
    rmSync(tree, { recursive: true, force: true })
  }
} finally {
  rmSync(base, { recursive: true, force: true })
}
