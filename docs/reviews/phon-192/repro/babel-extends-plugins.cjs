'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '../../../..')
const appDir = path.join(repoRoot, 'apps/app')
const { shareTransforms } = require(path.join(appDir, 'test/router/shared-transforms.js'))
const jestExpoDir = path.dirname(
  fs.realpathSync(path.join(appDir, 'node_modules/jest-expo/package.json')),
)
const babelJest = require(require.resolve('babel-jest', { paths: [jestExpoDir] })).default

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

function makeCheckout(baseDir, name) {
  const root = path.join(baseDir, name)
  put(path.join(root, 'node_modules/.pnpm/lock.yaml'), 'pkg@1.0.0')
  put(path.join(root, 'apps/app/package.json'), '{}')
  return root
}

const PKG = 'node_modules/.pnpm/pkg@1.0.0/node_modules/pkg/index.js'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-extends-'))

try {
  const one = makeCheckout(dir, 'one')
  const two = makeCheckout(dir, 'two')
  const app1 = path.join(one, 'apps/app')
  const app2 = path.join(two, 'apps/app')
  const plugin1 = path.join(app1, 'config/tag-plugin.js')
  const plugin2 = path.join(app2, 'config/tag-plugin.js')
  const ext1 = path.join(app1, 'config/custom-babel.json')
  const ext2 = path.join(app2, 'config/custom-babel.json')
  put(
    plugin1,
    'module.exports = () => ({ visitor: { StringLiteral(p) { if (p.node.value === "TAG") p.node.value = "V1"; } } })',
  )
  put(
    plugin2,
    'module.exports = () => ({ visitor: { StringLiteral(p) { if (p.node.value === "TAG") p.node.value = "V2"; } } })',
  )
  put(ext1, JSON.stringify({ plugins: [plugin1] }))
  put(ext2, JSON.stringify({ plugins: [plugin2] }))

  const src = 'const x = "TAG";'
  const to1 = {
    config: { rootDir: app1, cwd: app1, cache: true },
    configString: '{}',
    instrument: false,
  }
  const to2 = {
    config: { rootDir: app2, cwd: app2, cache: true },
    configString: '{}',
    instrument: false,
  }

  // Case 1: options.extends pointing to a Babel config outside appRoot's ancestors
  const storeA = path.join(dir, 'store-extends')
  const opts1a = { root: app1, babelrc: false, configFile: false, extends: ext1 }
  const opts2a = { root: app2, babelrc: false, configFile: false, extends: ext2 }
  shareTransforms(babelJest.createTransformer(opts1a), opts1a, {
    root: storeA,
    mode: 'share',
  }).process(src, path.join(one, PKG), to1)
  const res2a = shareTransforms(babelJest.createTransformer(opts2a), opts2a, {
    root: storeA,
    mode: 'share',
  }).process(src, path.join(two, PKG), to2)
  assert.ok(
    res2a.code.includes('"V2"'),
    `options.extends served stale V1 output: ${res2a.code.slice(0, 80)}`,
  )

  // Case 2: local plugin path in options.plugins outside node_modules/.pnpm/
  const storeB = path.join(dir, 'store-plugins')
  const opts1b = { root: app1, babelrc: false, configFile: false, plugins: [plugin1] }
  const opts2b = { root: app2, babelrc: false, configFile: false, plugins: [plugin2] }
  shareTransforms(babelJest.createTransformer(opts1b), opts1b, {
    root: storeB,
    mode: 'share',
  }).process(src, path.join(one, PKG), to1)
  const res2b = shareTransforms(babelJest.createTransformer(opts2b), opts2b, {
    root: storeB,
    mode: 'share',
  }).process(src, path.join(two, PKG), to2)
  assert.ok(
    res2b.code.includes('"V2"'),
    `local options.plugins served stale V1 output: ${res2b.code.slice(0, 80)}`,
  )
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
