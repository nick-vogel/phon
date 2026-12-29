'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Worker } = require('node:worker_threads')

const repoRoot = path.resolve(__dirname, '../../../..')
const sharedTransformsPath = path.join(repoRoot, 'apps/app/test/router/shared-transforms.js')
const { shareTransforms } = require(sharedTransformsPath)

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-192-worker-threads-'))
  try {
    const store = path.join(dir, 'store')
    const root = path.join(dir, 'one')
    const app = path.join(root, 'apps/app')
    put(path.join(root, 'node_modules/.pnpm/lock.yaml'), 'pkg@1.0.0')
    put(path.join(app, 'package.json'), '{}')

    // Part 1: concurrent worker threads sharing process.pid collide on `${file}.${process.pid}`
    const workerCode = `
      const { workerData, parentPort } = require('node:worker_threads');
      const { shareTransforms } = require(workerData.mod);
      const base = {
        getCacheKey: (s) => s,
        process: (s, f) => ({
          code: '/* ' + f + ' */ ' + s + ' '.repeat(workerData.pad),
          map: { version: 3, sources: [f], mappings: 'AAAA' },
        }),
      };
      const t = shareTransforms(base, { root: workerData.app }, { root: workerData.store, mode: 'share' });
      const errors = [];
      for (let i = 0; i < 40; i++) {
        const src = 'export const x = ' + i + ';';
        const file = workerData.root + '/node_modules/.pnpm/pkg@1.0.0/node_modules/pkg/f' + i + '.js';
        try {
          t.process(src, file, { config: { rootDir: workerData.app, cwd: workerData.app, cache: true }, instrument: false });
        } catch (err) {
          errors.push(err.code + ': ' + err.message);
        }
      }
      parentPort.postMessage(errors);
    `
    const runWorker = (pad) =>
      new Promise((resolve, reject) => {
        const w = new Worker(workerCode, {
          eval: true,
          workerData: { mod: sharedTransformsPath, root, app, store, pad },
        })
        w.on('message', resolve)
        w.on('error', reject)
      })

    const workerErrors = (
      await Promise.all([runWorker(10), runWorker(5000), runWorker(20000), runWorker(50000)])
    ).flat()
    assert.equal(
      workerErrors.length,
      0,
      `worker_threads write race threw ${workerErrors.length} errors (e.g. ${workerErrors[0]})`,
    )

    let corruptCount = 0
    for (const rel of fs.readdirSync(store, { recursive: true, encoding: 'utf8' })) {
      if (rel.includes('compilers') || !/\w{64}\.json$/.test(rel)) continue
      const txt = fs.readFileSync(path.join(store, rel), 'utf8')
      const body = txt.slice(txt.indexOf('\n') + 1)
      try {
        JSON.parse(body)
      } catch {
        corruptCount++
      }
    }
    assert.equal(
      corruptCount,
      0,
      `concurrent worker_threads left ${corruptCount} corrupt JSON files in store`,
    )

    // Part 2: a truncated entry or compiler list must recover as a miss in share mode, not throw SyntaxError
    const store2 = path.join(dir, 'store2')
    const pkgFile = path.join(root, 'node_modules/.pnpm/pkg@1.0.0/node_modules/pkg/index.js')
    const opts = { config: { rootDir: app, cwd: app, cache: true }, instrument: false }
    const base = {
      getCacheKey: (s) => s,
      process: (s, f) => ({
        code: `/* ${f} */ ${s}`,
        map: { version: 3, sources: [f], mappings: '' },
      }),
    }
    shareTransforms(base, { root: app }, { root: store2, mode: 'share' }).process(
      'export const a = 1',
      pkgFile,
      opts,
    )

    const [entryRel] = fs
      .readdirSync(store2, { recursive: true, encoding: 'utf8' })
      .filter((n) => !n.includes('compilers') && /\w{64}\.json$/.test(n))
    const entryPath = path.join(store2, entryRel)
    const validEntry = fs.readFileSync(entryPath, 'utf8')
    fs.writeFileSync(entryPath, validEntry.slice(0, validEntry.indexOf('\n') + 10))
    const recoveredEntry = shareTransforms(
      base,
      { root: app },
      { root: store2, mode: 'share' },
    ).process('export const a = 1', pkgFile, opts)
    assert.equal(recoveredEntry.code, `/* ${pkgFile} */ export const a = 1`)

    const [compRel] = fs
      .readdirSync(store2, { recursive: true, encoding: 'utf8' })
      .filter((n) => n.includes('compilers') && n.endsWith('.json'))
    fs.writeFileSync(path.join(store2, compRel), '[{"truncated')
    const recoveredComp = shareTransforms(
      base,
      { root: app },
      { root: store2, mode: 'share' },
    ).process('export const a = 1', pkgFile, opts)
    assert.equal(recoveredComp.code, `/* ${pkgFile} */ export const a = 1`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
