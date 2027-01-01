const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { createRequire } = require('node:module')

const app = createRequire(resolve('apps/app/package.json'))
const { shareTransforms } = app('./test/router/shared-transforms.js')
const [, { babelJest, options }] = Object.values(app('./jest.config.js').transform).find(
  Array.isArray,
)
// Use the installed preset and a package filename with controlled input text.
const filename = app.resolve('expo')
const dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'portable-')))
const store = join(dir, 'store')
const scenario = process.argv[2]
const one = join(dir, scenario === 'quote' ? 'tree"one' : 'tree', 'apps/app')
const two = join(dir, 'second', 'apps/app')
const literal = {
  sibling: `${one} copy/index.js`,
  marker: '@@phon-app@@',
  quote: 'same source',
}[scenario]
assert.ok(literal)
const source =
  scenario === 'quote'
    ? fs.readFileSync(filename, 'utf8')
    : `module.exports = ${JSON.stringify(literal)}`

function load(root) {
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(join(root, 'package.json'), '{}')
  const opts = { ...options, root, babelrcRoots: root }
  const babel = require(babelJest).default.createTransformer(opts)
  const args = [
    source,
    filename,
    { config: { cwd: root, rootDir: root, cache: true }, instrument: false },
  ]
  const fresh = babel.process(...args)
  let compiled = false
  const counted = {
    process(...values) {
      compiled = true
      return babel.process(...values)
    },
  }
  const got = shareTransforms(counted, opts, { root: store, mode: 'share' }).process(...args)
  console.log({ compiled, folders: fs.readdirSync(store).length, code: got.code.split('\n')[0] })
  assert.equal(got.code.split('\n')[0], fresh.code.split('\n')[0])
  assert.equal(got.code, fresh.code)
  assert.equal(JSON.stringify(got.map), JSON.stringify(fresh.map))
  return compiled
}

try {
  assert.equal(load(one), true)
  const compiled = load(scenario === 'marker' ? one : two)
  if (scenario === 'quote') {
    assert.equal(compiled, false)
    assert.equal(fs.readdirSync(store).length, 1)
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
