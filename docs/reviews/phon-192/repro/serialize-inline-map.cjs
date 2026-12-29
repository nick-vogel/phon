'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '../../../..')
const { shareTransforms } = require(
  path.join(repoRoot, 'apps/app/test/router/shared-transforms.js'),
)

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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-inline-map-'))

try {
  const one = makeCheckout(dir, 'one')
  const two = makeCheckout(dir, 'two')
  const app1 = path.join(one, 'apps/app')
  const app2 = path.join(two, 'apps/app')
  const opts1 = { config: { rootDir: app1, cwd: app1, cache: true }, instrument: false }
  const opts2 = { config: { rootDir: app2, cwd: app2, cache: true }, instrument: false }

  const srcWithInline =
    'const a = 1;\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozfQ=='

  // Case 1: map is undefined while code ends with an inline source map
  const store1 = path.join(dir, 'store-undef')
  const baseUndef = { getCacheKey: (s) => s, process: (s) => ({ code: s }) }
  shareTransforms(baseUndef, { root: app1 }, { root: store1, mode: 'share' }).process(
    srcWithInline,
    path.join(one, PKG),
    opts1,
  )
  const hit1 = shareTransforms(baseUndef, { root: app2 }, { root: store1, mode: 'share' }).process(
    srcWithInline,
    path.join(two, PKG),
    opts2,
  )
  assert.equal(hit1.code, srcWithInline)

  // Case 2: map is null while code ends with an inline source map
  const store2 = path.join(dir, 'store-null')
  const baseNull = { getCacheKey: (s) => s, process: (s) => ({ code: s, map: null }) }
  shareTransforms(baseNull, { root: app1 }, { root: store2, mode: 'share' }).process(
    srcWithInline,
    path.join(one, PKG),
    opts1,
  )
  const hit2 = shareTransforms(baseNull, { root: app2 }, { root: store2, mode: 'share' }).process(
    srcWithInline,
    path.join(two, PKG),
    opts2,
  )
  assert.equal(hit2.code, srcWithInline)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
