const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')

const app = createRequire(path.resolve('apps/app/jest.config.js'))
const [babelJest] = Object.values(app('jest-expo/jest-preset').transform).find(Array.isArray)
const { shareTransforms } = app('./test/router/shared-transforms.js')
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'phon-siblings-')))
const store = path.join(temp, 'store')
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

try {
  const first = path.join(temp, 'one')
  const second = path.join(temp, 'two')
  const sibling = `${first} copy/index.js`
  put(sibling, 'module.exports = 1')
  const source = `module.exports = ${JSON.stringify(sibling)}`
  let compiled = 0
  const run = (root, mode) => {
    const rootDir = path.join(root, 'apps/app')
    const file = path.join(root, 'node_modules/.pnpm/list@1/node_modules/list/index.js')
    put(path.join(rootDir, 'package.json'), '{}')
    put(path.join(root, 'node_modules/.pnpm/lock.yaml'), 'lockfileVersion: "9.0"')
    put(file, source)
    const options = { root: rootDir, babelrcRoots: rootDir }
    const babel = require(babelJest).default.createTransformer(options)
    const base = {
      ...babel,
      process(...args) {
        compiled++
        return babel.process(...args)
      },
    }
    return shareTransforms(base, options, { root: store, mode }).process(source, file, {
      config: { rootDir, cwd: rootDir, cache: true },
      configString: '{}',
      instrument: false,
    })
  }
  run(first, 'share')
  const cached = run(second, 'share')
  assert.equal(compiled, 1)
  const fresh = run(second, 'off')
  assert.equal(cached.code.split('\n')[0], fresh.code.split('\n')[0])
  assert.equal(cached.code, fresh.code)
  assert.deepEqual(cached.map.sourcesContent, fresh.map.sourcesContent)
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
