import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gitIn, initScratchRepo } from '../../../../scripts/lib/scratch-repo.mjs'
import { makeScratchTree } from '../../../../scripts/lib/scratch-tree.mjs'

const layout = process.argv[2]
assert.ok(['shared', 'individual', 'group'].includes(layout))
const root = realpathSync(await initScratchRepo('workspace-aliases-'))
function put(file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}
function check(cwd) {
  const output = execFileSync(process.execPath, ['packages/tool/index.cjs'], {
    cwd,
    encoding: 'utf8',
  })
  assert.equal(output.trim(), '42')
}

try {
  put('.gitignore', 'node_modules/\n')
  put('.npmrc', 'shared-workspace-lockfile=true\n')
  put('package.json', '{"name":"work","private":true}\n')
  put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n  - "packages/*"\n')
  put('vendor/lib/package.json', '{"name":"lib","version":"1.0.0","main":"index.js"}')
  put('vendor/lib/index.js', 'module.exports = 42\n')
  const folder = layout === 'shared' ? 'apps/tool' : 'libs/tool'
  put(`${folder}/package.json`, '{"name":"tool","dependencies":{"lib":"file:../../vendor/lib"}}')
  put(`${folder}/index.cjs`, "console.log(require('lib'))\n")
  if (layout === 'individual') {
    mkdirSync(join(root, 'packages'))
    symlinkSync('../libs/tool', join(root, 'packages/tool'))
  } else {
    symlinkSync(layout === 'shared' ? 'apps' : 'libs', join(root, 'packages'))
  }
  execFileSync('pnpm', ['install', '--offline', '--no-frozen-lockfile'], { cwd: root })
  gitIn(root, 'add', '.')
  gitIn(root, 'commit', '-qm', 'Fixture')
  assert.equal(
    readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'),
    readFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), 'utf8'),
  )
  check(root)
  for (const install of [true, false]) {
    console.log(layout, install ? 'own install' : 'borrowed packages')
    const tree = makeScratchTree(root, { install })
    try {
      check(tree)
    } finally {
      rmSync(tree, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
