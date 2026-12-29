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

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-async-'))
  try {
    const store = path.join(dir, 'store')
    const one = makeCheckout(dir, 'one')
    const two = makeCheckout(dir, 'two')
    const app1 = path.join(one, 'apps/app')
    const app2 = path.join(two, 'apps/app')
    let syncCalls = 0
    let asyncCalls = 0
    const base = {
      getCacheKey: (s) => `k:${s}`,
      getCacheKeyAsync: async (s) => `k:${s}`,
      process(s, f) {
        syncCalls++
        return { code: `/* ${f} */ ${s}`, map: { version: 3, sources: [f], mappings: '' } }
      },
      async processAsync(s, f) {
        asyncCalls++
        return { code: `/* ${f} */ ${s}`, map: { version: 3, sources: [f], mappings: '' } }
      },
    }

    const opts1 = { config: { rootDir: app1, cwd: app1, cache: true }, instrument: false }
    const opts2 = { config: { rootDir: app2, cwd: app2, cache: true }, instrument: false }
    const t1 = shareTransforms(base, { root: app1 }, { root: store, mode: 'share' })
    const t2 = shareTransforms(base, { root: app2 }, { root: store, mode: 'share' })

    t1.process('export const a = 1', path.join(one, PKG), opts1)
    await t2.processAsync('export const a = 1', path.join(two, PKG), opts2)
    assert.equal(
      asyncCalls,
      0,
      `processAsync bypassed shared store and invoked base.processAsync ${asyncCalls} time(s)`,
    )

    // Spoil the entry and confirm verify rejects through processAsync as well
    const [entryRel] = fs
      .readdirSync(store, { recursive: true, encoding: 'utf8' })
      .filter((n) => !n.includes('compilers') && /\w{64}\.json$/.test(n))
    const entryPath = path.join(store, entryRel)
    fs.writeFileSync(
      entryPath,
      fs.readFileSync(entryPath, 'utf8').replace('export const a = 1', 'spoiled'),
    )
    const tVerify = shareTransforms(base, { root: app2 }, { root: store, mode: 'verify' })
    await assert.rejects(
      () => tVerify.processAsync('export const a = 1', path.join(two, PKG), opts2),
      /holds other code/,
      'processAsync in verify mode did not detect spoiled store entry',
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
