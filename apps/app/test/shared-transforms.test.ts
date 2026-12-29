import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, it, type TestContext } from 'node:test'

const { shareTransforms } = createRequire(import.meta.url)('./router/shared-transforms.js')

const PACKAGE = 'node_modules/.pnpm/list@1.0.0/node_modules/list/index.js'
const SOURCE = 'export const list = 1'

let folder: string
let store: string
let compiled: string[]

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'shared-transforms-')))
  store = join(folder, 'store')
  compiled = []
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

function put(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/** A checkout with one package installed, whose installed lockfile reads `lock`. */
function checkout(name: string, lock = 'list@1.0.0') {
  const root = join(folder, name)
  put(join(root, 'node_modules/.pnpm/lock.yaml'), lock)
  put(join(root, 'apps/app/package.json'), '{}')
  return root
}

function setEnv(t: TestContext, name: string, value: string | undefined) {
  const before = process.env[name]
  const set = (to: string | undefined) => {
    if (to === undefined) delete process.env[name]
    else process.env[name] = to
  }
  t.after(() => set(before))
  set(value)
}

/** Babel's part: its output names the source, the file's own path and a source map, as Babel's does. */
const babel = {
  process(source: string, filename: string) {
    compiled.push(filename)
    const map = { version: 3, sources: [filename], mappings: 'AAAA' }
    const inline = Buffer.from(JSON.stringify(map)).toString('base64')
    const comment = `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${inline}`
    return { code: `/* ${filename} */ ${source}\n${comment}`, map }
  },
}

type Run = { source?: string; file?: string; mode?: string; options?: object; jest?: object }

/** What one Jest process of `root` gets for a file, and whether Babel had to compile it. */
function run(root: string, how: Run = {}) {
  const { source = SOURCE, file = PACKAGE, options, jest } = how
  const before = compiled.length
  const appRoot = join(root, 'apps/app')
  // Without a mode of its own, a run has the ordinary one, whatever the developer's shell holds.
  const mode = 'mode' in how ? how.mode : 'share'
  const { process } = shareTransforms(babel, options ?? { root: appRoot }, { root: store, mode })
  const config = { rootDir: appRoot, cwd: appRoot, cache: true }
  const result = process(source, join(root, file), { config, instrument: false, ...jest })
  return { result, compiled: compiled.length > before }
}

describe('the store of compiled packages the checkouts share', () => {
  it('gives a second checkout what Babel would have made there, without running Babel', () => {
    const [one, two] = [checkout('one'), checkout('two')]
    assert.equal(run(one).compiled, true)

    const shared = run(two)
    assert.equal(shared.compiled, false)
    assert.deepEqual(shared.result, babel.process(SOURCE, join(two, PACKAGE)))
  })

  it('never shares a file of the app itself', () => {
    const file = 'apps/app/src/store.ts'
    run(checkout('one'), { file })
    assert.equal(run(checkout('two'), { file }).compiled, true)
  })

  const changes: [string, () => Run & { lock?: string }][] = [
    ['the source of the file', () => ({ source: `${SOURCE} + 1` })],
    ['what is installed', () => ({ lock: 'list@1.0.0, babel@8' })],
    ["Babel's options", () => ({ options: { presets: ['other'] } })],
    ['what the caller supports', () => ({ jest: { supportsStaticESM: true } })],
  ]
  for (const [what, change] of changes) {
    it(`compiles again after a change of ${what}`, () => {
      const { lock, ...changed } = change()
      run(checkout('one'))
      assert.equal(run(checkout('two', lock), changed).compiled, true)
    })
  }

  for (const name of ['NODE_ENV', 'EXPO_PUBLIC_PHON_API_URL', 'BABEL_ENV']) {
    it(`compiles again after a change of ${name}`, (t) => {
      const one = checkout('one')
      run(one)
      setEnv(t, name, 'https://changed.example')
      assert.equal(run(one).compiled, true)
    })
  }

  it('takes its mode from `PHON_JEST_STORE` where the caller names none', (t) => {
    const one = checkout('one')
    setEnv(t, 'PHON_JEST_STORE', undefined)
    run(one, { mode: undefined })
    assert.equal(run(one, { mode: undefined }).compiled, false)
    process.env.PHON_JEST_STORE = 'off'
    assert.equal(run(one, { mode: undefined }).compiled, true)
  })

  it('compiles again once the app has a Babel configuration of its own, and when that changes', () => {
    const one = checkout('one')
    run(one)
    put(join(one, 'apps/app/babel.config.js'), 'module.exports = {}')
    assert.equal(run(one).compiled, true)
    put(join(one, 'apps/app/babel.config.js'), 'module.exports = { plugins: [] }')
    assert.equal(run(one).compiled, true)
  })

  it('compiles every time a file whose output names the app, and under coverage and --no-cache', () => {
    const one = checkout('one')
    const never: Run[] = [
      { source: 'require.context(process.env.EXPO_ROUTER_APP_ROOT)' },
      { jest: { instrument: true } },
      { jest: { config: { rootDir: join(one, 'apps/app'), cwd: one, cache: false } } },
    ]
    for (const how of never) {
      run(one, how)
      assert.equal(run(one, how).compiled, true)
    }
  })

  // Jest leaves `instrument` off for a package under `--coverage`, with either provider.
  it('neither reads nor fills the store in a coverage run', () => {
    const one = checkout('one')
    const coverage = { jest: { collectCoverage: true } }
    run(one, coverage)
    assert.equal(run(one).compiled, true)
    assert.equal(run(one, coverage).compiled, true)
  })

  it('keeps nothing from a Babel plugin that was edited after the install', () => {
    const one = checkout('one')
    const plugin = join(one, 'node_modules/.pnpm/plugin@1.0.0/node_modules/plugin/index.js')
    put(plugin, 'module.exports = {}')
    const tomorrow = new Date(Date.now() + 86_400_000)
    utimesSync(plugin, tomorrow, tomorrow)
    createRequire(import.meta.url)(plugin)

    run(one)
    assert.equal(run(one).compiled, true)
  })

  it('fails under `verify` when the store holds other code than Babel makes now', () => {
    const one = checkout('one')
    run(one)
    assert.equal(run(one, { mode: 'verify' }).compiled, true)

    const [toolchain = ''] = readdirSync(store)
    const [part = ''] = readdirSync(join(store, toolchain))
    const [entry = ''] = readdirSync(join(store, toolchain, part))
    put(join(store, toolchain, part, entry), JSON.stringify({ code: 'stale', map: null }))
    assert.throws(() => run(one, { mode: 'verify' }), /holds other code/)
  })

  it('drops the store of a toolchain that nothing used for a month, and keeps a recent one', () => {
    for (const [name, days] of [['old', 31] as const, ['recent', 29] as const]) {
      mkdirSync(join(store, name), { recursive: true })
      const used = new Date(Date.now() - days * 86_400_000)
      utimesSync(join(store, name), used, used)
    }
    run(checkout('one'))
    const left = readdirSync(store)
    assert.equal(left.includes('old'), false)
    assert.equal(left.includes('recent'), true)
  })
})
