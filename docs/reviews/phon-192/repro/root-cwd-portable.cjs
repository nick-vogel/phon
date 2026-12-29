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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-root-cwd-'))

try {
  const store = path.join(dir, 'store')
  const one = makeCheckout(dir, 'one')
  const two = makeCheckout(dir, 'two')
  const app1 = path.join(one, 'apps/app')
  const app2 = path.join(two, 'apps/app')

  let compiled = 0
  const base = {
    getCacheKey: (s) => s,
    process: (s, f) => {
      compiled++
      return { code: `/* ${f} */ ${s}`, map: { version: 3, sources: [f], mappings: '' } }
    },
  }

  // Matches jest-expo/src/resolveBabelOptions.js when Jest is invoked with cwd at the repo root.
  const t1 = shareTransforms(base, { root: one, babelrcRoots: one }, { root: store, mode: 'share' })
  const t2 = shareTransforms(base, { root: two, babelrcRoots: two }, { root: store, mode: 'share' })
  t1.process('export const a = 1', path.join(one, PKG), {
    config: { rootDir: app1, cwd: one, cache: true },
    instrument: false,
  })
  t2.process('export const a = 1', path.join(two, PKG), {
    config: { rootDir: app2, cwd: two, cache: true },
    instrument: false,
  })

  assert.equal(
    compiled,
    1,
    `expected checkout two to hit the store, but Babel compiled ${compiled} times across ${fs.readdirSync(store).length} store folders`,
  )
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
