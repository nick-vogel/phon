// Run from the repo root: node docs/reviews/t3/compute-eval-store/repro/edited-script-misses-store.cjs
// A store that can only be read, as in an eval session, and two arms that differ in one script of
// apps/app/package.json. Exits 1 when the second arm gets nothing from the store.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { shareTransforms } = require(path.resolve('apps/app/test/router/shared-transforms.js'))

const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cold-store-')))
const root = path.join(temp, 'store')
fs.mkdirSync(root)
let compiled = 0
const base = {
  process: (code) => {
    compiled += 1
    return { code, map: null }
  },
}

function run(arm, scripts) {
  const checkout = path.join(temp, arm)
  const app = path.join(checkout, 'apps/app')
  const packages = path.join(checkout, 'node_modules/.pnpm')
  fs.mkdirSync(app, { recursive: true })
  fs.mkdirSync(packages, { recursive: true })
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'app', scripts }))
  fs.writeFileSync(path.join(packages, 'lock.yaml'), 'lockfileVersion: 9\n')
  const before = compiled
  const config = { rootDir: app, cwd: app, cache: true }
  shareTransforms(base, {}, { root, mode: undefined }).process(
    'module.exports = 1',
    path.join(packages, 'a@1.0.0/node_modules/a/index.js'),
    { config },
  )
  return compiled - before
}

function chmodAll(folder, mode) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true }))
    if (entry.isDirectory()) chmodAll(path.join(folder, entry.name), mode)
  fs.chmodSync(folder, mode)
}

const warm = run('checkout', { test: 'jest' })
chmodAll(root, 0o555)
const same = run('before', { test: 'jest' })
const edited = run('after', { test: 'jest --silent' })
chmodAll(root, 0o755)
console.log({ warm, same, edited })
process.exitCode = edited === 0 ? 0 : 1
