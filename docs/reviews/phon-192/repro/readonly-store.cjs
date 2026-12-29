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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-readonly-'))
const roRoot = path.join(dir, 'ro-store')
fs.mkdirSync(roRoot)
fs.chmodSync(roRoot, 0o555)

try {
  const root = path.join(dir, 'one')
  const app = path.join(root, 'apps/app')
  put(path.join(root, 'node_modules/.pnpm/lock.yaml'), 'pkg@1.0.0')
  put(path.join(app, 'package.json'), '{}')
  const pkgFile = path.join(root, 'node_modules/.pnpm/pkg@1.0.0/node_modules/pkg/index.js')
  const opts = { config: { rootDir: app, cwd: app, cache: true }, instrument: false }
  const base = {
    getCacheKey: (s) => s,
    process: (s) => ({ code: `compiled:${s}`, map: null }),
  }

  const transformer = shareTransforms(base, { root: app }, { root: roRoot, mode: 'share' })
  const res = transformer.process('export const a = 1', pkgFile, opts)
  assert.equal(res.code, 'compiled:export const a = 1')
} finally {
  fs.chmodSync(roRoot, 0o755)
  fs.rmSync(dir, { recursive: true, force: true })
}
