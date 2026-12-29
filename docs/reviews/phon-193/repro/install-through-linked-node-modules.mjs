import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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

const LOCK_ROOT = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n"
const LOCK_WORKSPACE = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n\n  apps/server: {}\n"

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

function snapshot(folder) {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { recursive: true })
    .toSorted()
    .map((name) => {
      const target = join(folder, name)
      const stat = lstatSync(target)
      if (stat.isSymbolicLink()) return [name, `link:${readlinkSync(target)}`]
      if (stat.isDirectory()) return [name, 'dir']
      return [name, `file:${readFileSync(target, 'utf8')}`]
    })
}

const base = realpathSync(mkdtempSync(join(tmpdir(), 'repro-install-linked-nm-')))
const prevCI = process.env.CI
const failures = []

try {
  // Case 1: CI=true with root/node_modules linked to another checkout's packages.
  {
    const root = realpathSync(mkdtempSync(join(base, 'case1-root-')))
    const externalNm = realpathSync(mkdtempSync(join(base, 'case1-ext-')))
    git(root, 'init', '-q', '-b', 'main')
    git(root, 'config', 'user.name', 'Maintainer')
    git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
    put(root, '.gitignore', 'node_modules/\n')
    put(root, 'package.json', '{"name":"case1","private":true}\n')
    put(root, 'pnpm-lock.yaml', LOCK_ROOT)
    git(root, 'add', '.')
    git(root, 'commit', '-q', '-m', 'init')
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')

    put(externalNm, '.pnpm/lock.yaml', LOCK_ROOT)
    put(externalNm, '.pnpm/sentinel@1/node_modules/sentinel/index.js', 'original\n')
    symlinkSync('.pnpm/sentinel@1/node_modules/sentinel', join(externalNm, 'sentinel'))
    put(externalNm, '.modules.yaml', 'sentinel: true\n')
    symlinkSync(externalNm, join(root, 'node_modules'))

    const before = snapshot(externalNm)
    process.env.CI = 'true'
    const tree = makeScratchTree(root, { install: true })
    try {
      const after = snapshot(externalNm)
      try {
        assert.equal(lstatSync(join(tree, 'node_modules')).isDirectory(), true)
      } catch {
        failures.push('case 1 (CI=true): tree/node_modules remained a symlink to externalNm')
      }
      try {
        assert.deepEqual(after, before)
      } catch {
        failures.push('case 1 (CI=true): externalNm was wiped/mutated through symlink')
      }
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  }

  // Case 2: CI unset with root/node_modules linked to another checkout's real pnpm install.
  {
    const other = realpathSync(mkdtempSync(join(base, 'case2-other-')))
    put(
      other,
      'package.json',
      `${JSON.stringify({ name: 'other', private: true, devDependencies: { typescript: '7.0.2' } })}\n`,
    )
    const installed = spawnSync('pnpm', ['install', '--no-frozen-lockfile', '--offline'], {
      cwd: other,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true' },
    })
    assert.equal(installed.status, 0, installed.stderr)

    const root = realpathSync(mkdtempSync(join(base, 'case2-root-')))
    git(root, 'init', '-q', '-b', 'main')
    git(root, 'config', 'user.name', 'Maintainer')
    git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
    put(root, '.gitignore', 'node_modules/\n')
    put(root, 'package.json', '{"name":"case2","private":true}\n')
    put(root, 'pnpm-lock.yaml', LOCK_ROOT)
    git(root, 'add', '.')
    git(root, 'commit', '-q', '-m', 'init')
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    symlinkSync(join(other, 'node_modules'), join(root, 'node_modules'))

    delete process.env.CI
    const tree = makeScratchTree(root, { install: true })
    try {
      const stat = lstatSync(join(tree, 'node_modules'))
      if (stat.isSymbolicLink()) {
        failures.push(
          `case 2 (CI unset): tree/node_modules remained a symlink to ${readlinkSync(join(tree, 'node_modules'))}`,
        )
      }
      if (existsSync(join(tree, 'node_modules/typescript'))) {
        failures.push(
          'case 2 (CI unset): tree/node_modules still exposes other checkout packages instead of its own lockfile',
        )
      }
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  }

  // Case 3: CI unset with apps/server/node_modules linked to another checkout's folder.
  {
    const root = realpathSync(mkdtempSync(join(base, 'case3-root-')))
    const externalAppNm = realpathSync(mkdtempSync(join(base, 'case3-ext-app-')))
    git(root, 'init', '-q', '-b', 'main')
    git(root, 'config', 'user.name', 'Maintainer')
    git(root, 'config', 'user.email', 'maintainer@users.noreply.github.com')
    put(root, '.gitignore', 'node_modules/\n')
    put(root, 'package.json', '{"name":"case3","private":true}\n')
    put(root, 'pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n')
    put(root, 'apps/server/package.json', '{"name":"@case3/server","private":true}\n')
    put(root, 'pnpm-lock.yaml', LOCK_WORKSPACE)
    git(root, 'add', '.')
    git(root, 'commit', '-q', '-m', 'init')
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')

    put(externalAppNm, 'sentinel/index.js', 'original\n')
    symlinkSync(externalAppNm, join(root, 'apps/server/node_modules'))

    const before = snapshot(externalAppNm)
    delete process.env.CI
    const tree = makeScratchTree(root, { install: true })
    try {
      const after = snapshot(externalAppNm)
      const stat = lstatSync(join(tree, 'apps/server/node_modules'), { throwIfNoEntry: false })
      if (stat?.isSymbolicLink()) {
        failures.push('case 3 (CI unset): tree/apps/server/node_modules remained a symlink')
      }
      try {
        assert.deepEqual(after, before)
      } catch {
        failures.push('case 3 (CI unset): externalAppNm was mutated through symlink')
      }
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  }
} finally {
  if (prevCI === undefined) delete process.env.CI
  else process.env.CI = prevCI
  rmSync(base, { recursive: true, force: true })
}

if (failures.length > 0) {
  for (const line of failures) console.error(`FAIL: ${line}`)
  process.exit(1)
}
console.log(
  'PASS: --install isolated all node_modules directories without touching symlink targets',
)
