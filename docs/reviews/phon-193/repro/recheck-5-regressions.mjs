import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gitIn, initScratchRepo } from '../../../../scripts/lib/scratch-repo.mjs'
import { makeScratchTree, ScratchTreeError } from '../../../../scripts/lib/scratch-tree.mjs'

const mode = process.argv[2]
assert.ok(['at-linked-group', 'case-alias', 'root-node-modules-link'].includes(mode))

const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n"
const root = realpathSync(await initScratchRepo(`recheck-5-${mode}-`))

function put(file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

try {
  if (mode === 'at-linked-group') {
    put('.gitignore', 'node_modules/\n')
    put('.npmrc', 'shared-workspace-lockfile=true\n')
    put('package.json', '{"name":"work","private":true}\n')
    put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n  - "packages/*"\n')
    put('vendor/lib/package.json', '{"name":"lib","version":"1.0.0","main":"index.js"}')
    put('vendor/lib/index.js', 'module.exports = 42\n')
    put('libs/tool/package.json', '{"name":"tool","dependencies":{"lib":"file:../../vendor/lib"}}')
    put('libs/tool/index.cjs', "console.log(require('lib'))\n")
    symlinkSync('libs', join(root, 'packages'))
    execFileSync('pnpm', ['install', '--offline', '--no-frozen-lockfile'], { cwd: root })
    gitIn(root, 'add', '.')
    gitIn(root, 'commit', '-qm', 'Linked group')
    const linkedSha = gitIn(root, 'rev-parse', 'HEAD').trim()

    rmSync(join(root, 'packages'))
    rmSync(join(root, 'libs/tool/node_modules'), { recursive: true, force: true })
    rmSync(join(root, 'node_modules'), { recursive: true, force: true })
    execFileSync('mv', [join(root, 'libs'), join(root, 'packages')])
    execFileSync('pnpm', ['install', '--offline', '--frozen-lockfile'], { cwd: root })
    gitIn(root, 'add', '-A')
    gitIn(root, 'commit', '-qm', 'Real folder')

    const tree = makeScratchTree(root, { at: linkedSha })
    try {
      const output = execFileSync(process.execPath, ['packages/tool/index.cjs'], {
        cwd: tree,
        encoding: 'utf8',
      })
      assert.equal(output.trim(), '42')
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  } else if (mode === 'case-alias') {
    put('.gitignore', 'node_modules/\n')
    put('package.json', '{"name":"work","private":true}\n')
    put('pnpm-lock.yaml', LOCK)
    put('apps/server/index.js', 'one\n')
    mkdirSync(join(root, 'packages'))
    symlinkSync('../Apps/server', join(root, 'packages/alias'))
    gitIn(root, 'add', '.')
    gitIn(root, 'commit', '-qm', 'Fixture')
    put('node_modules/.pnpm/lock.yaml', LOCK)
    put('apps/server/node_modules/.bin/tool', 'run tool\n')

    const tree = makeScratchTree(root)
    try {
      assert.equal(
        readFileSync(join(tree, 'apps/server/node_modules/.bin/tool'), 'utf8'),
        'run tool\n',
      )
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  } else if (mode === 'root-node-modules-link') {
    put('.gitignore', 'node_modules/\n')
    put('.npmrc', 'shared-workspace-lockfile=true\n')
    put(
      'package.json',
      '{"name":"work","private":true,"dependencies":{"dep":"file:./vendor/dep"}}\n',
    )
    put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n  - "packages/*"\n')
    put('vendor/dep/package.json', '{"name":"dep","version":"1.0.0","main":"index.js"}\n')
    put('vendor/dep/index.js', 'module.exports = 2\n')
    put('apps/app1/package.json', '{"name":"app1"}\n')
    execFileSync('pnpm', ['install', '--offline', '--no-frozen-lockfile'], { cwd: root })
    mkdirSync(join(root, 'packages'))
    symlinkSync('../node_modules/dep', join(root, 'packages/ext'))
    gitIn(root, 'add', '.')
    gitIn(root, 'commit', '-qm', 'Fixture')

    let tree
    try {
      assert.throws(() => {
        tree = makeScratchTree(root)
      }, ScratchTreeError)
    } finally {
      if (tree) rmSync(tree, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
