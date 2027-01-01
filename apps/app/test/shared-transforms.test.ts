import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, it, type TestContext } from 'node:test'

const require = createRequire(import.meta.url)
/** The same object the store has, so a test can watch or stop what it writes. */
const fs = require('node:fs') as typeof import('node:fs')
const { shareTransforms, createTransformer } = require('./router/shared-transforms.js')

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
  getCacheKey: (source: string) => `key of ${source}`,
  getCacheKeyAsync: async (source: string) => `key of ${source}`,
  process(source: string, filename: string) {
    compiled.push(filename)
    const map = { version: 3, sources: [filename], mappings: 'AAAA' }
    const inline = Buffer.from(JSON.stringify(map)).toString('base64')
    const comment = `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${inline}`
    return { code: `/* ${filename} */ ${source}\n${comment}`, map }
  },
}

type Run = {
  source?: string
  file?: string
  mode?: string
  options?: object
  jest?: object
  packages?: string
}

/** One Jest process of `root`, with a file to ask it for, which can be a package that `root` borrows. */
function jestOf(root: string, how: Run = {}) {
  const { source = SOURCE, file = PACKAGE, options, jest, packages = root } = how
  const appRoot = join(root, 'apps/app')
  // Without a mode of its own, a run has the ordinary one, whatever the developer's shell holds.
  const mode = 'mode' in how ? how.mode : 'share'
  const transformer = shareTransforms(babel, options ?? { root: appRoot }, { root: store, mode })
  const config = { rootDir: appRoot, cwd: appRoot, cache: true }
  const ask = [source, join(packages, file), { config, instrument: false, ...jest }]
  return { transformer, ask }
}

/** What one Jest process of `root` gets for a file, and whether Babel had to compile it. */
function run(root: string, how: Run = {}) {
  const before = compiled.length
  const { transformer, ask } = jestOf(root, how)
  return { result: transformer.process(...ask), compiled: compiled.length > before }
}

/** The files the store holds: what it compiled, and the lists of what compiled that. */
function kept() {
  const all = readdirSync(store, { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\w{64}\.json/.test(name),
  )
  return {
    entries: all.filter((name) => !name.includes('compilers')),
    lists: all.filter((name) => name.includes('compilers')),
  }
}

/** Puts other code in the one entry the store holds. */
function spoil() {
  const [entry = ''] = kept().entries
  const text = readFileSync(join(store, entry), 'utf8')
  assert.ok(text.includes(SOURCE))
  writeFileSync(join(store, entry), text.replace(SOURCE, 'stale'))
}

describe('the store of compiled packages the checkouts share', () => {
  it('gives a second checkout what Babel would have made there, without running Babel', () => {
    const [one, two] = [checkout('one'), checkout('two')]
    assert.equal(run(one).compiled, true)

    const shared = run(two)
    assert.equal(shared.compiled, false)
    assert.deepEqual(shared.result, babel.process(SOURCE, join(two, PACKAGE)))
  })

  // `scripts/scratch-tree.mjs` links a tree to the packages of a checkout, and Jest sees their real path.
  it('shares with the scratch trees of a checkout, whose app is not beside its packages', () => {
    const one = checkout('one')
    const options = (root: string) => ({
      root: join(root, 'apps/app'),
      babelrcRoots: [join(root, 'apps/app')],
    })
    // Babel can name the app's folder in its output too, with no slash after it.
    const { process: compile } = babel
    babel.process = (source, filename) => compile(`${source} // in "${app}"`, filename)
    let app = join(one, 'apps/app')
    try {
      run(one, { options: options(one) })
      for (const name of ['tree', 'tree-2']) {
        const tree = checkout(name)
        app = join(tree, 'apps/app')
        const shared = run(tree, { options: options(tree), packages: one })
        assert.equal(shared.compiled, false)
        assert.deepEqual(shared.result, babel.process(SOURCE, join(one, PACKAGE)))
      }
    } finally {
      babel.process = compile
    }
  })

  it('leaves the path of a folder whose name only starts like the checkout as it is', () => {
    const one = checkout('one')
    const source = `require('${one}-2/index.js')`
    run(one, { source })
    const two = checkout('two')
    assert.deepEqual(run(two, { source }), {
      result: babel.process(source, join(two, PACKAGE)),
      compiled: false,
    })
  })

  it('never shares a file of the app itself', () => {
    const file = 'apps/app/src/store.ts'
    run(checkout('one'), { file })
    assert.equal(run(checkout('two'), { file }).compiled, true)
  })

  const changes: [string, () => Run & { lock?: string }][] = [
    ['the source of the file', () => ({ source: `${SOURCE} + 1` })],
    ['what is installed', () => ({ lock: 'list@1.0.0, babel@8' })],
    ["Babel's options", () => ({ options: { caller: { platform: 'android' } } })],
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

  // Such a file can load a plugin that reads anything at all, such as a build setting.
  const ownConfigs: [string, string][] = [
    ['apps/app/babel.config.js', 'module.exports = {}'],
    ['apps/app/.babelrc', '{}'],
    ['apps/app/package.json', '{ "babel": {} }'],
    ['apps/app/.browserslistrc', 'last 1 version'],
    ['package.json', '{ "browserslist": ["last 1 version"] }'],
  ]
  for (const [file, text] of ownConfigs) {
    it(`shares nothing with a checkout that configures Babel in ${file}`, () => {
      const one = checkout('one')
      run(one)
      put(join(one, file), text)
      run(one)
      assert.equal(run(one).compiled, true)
      assert.equal(run(one, { mode: 'verify' }).compiled, true)
    })
  }

  // Each of these can lead to code that no installed lockfile names.
  const ownOptions: object[] = [
    { configFile: '/elsewhere/babel.js' },
    { extends: './config/babel.json' },
    { presets: ['/elsewhere/preset.js'] },
    { presets: [() => ({})] },
    { plugins: ['./plugin.js'] },
    { overrides: [{ plugins: ['./plugin.js'] }] },
  ]
  for (const options of ownOptions) {
    it(`shares nothing with a checkout whose options hold ${JSON.stringify(options)}`, () => {
      const one = checkout('one')
      run(one, { options })
      assert.equal(run(one, { options }).compiled, true)
    })
  }

  it('shares with the options the Expo preset has, whose own preset is an installed package', () => {
    const options = (root: string) => ({
      root: join(root, 'apps/app'),
      babelrcRoots: join(root, 'apps/app'),
      babelrc: true,
      configFile: true,
      extends: undefined,
      presets: [join(root, 'node_modules/.pnpm/expo@58.0.0/node_modules/expo/preset.js')],
      caller: { name: 'metro', platform: 'ios' },
    })
    const [one, two] = [checkout('one'), checkout('two')]
    run(one, { options: options(one) })
    assert.equal(run(two, { options: options(two) }).compiled, false)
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

  /** The Babel plugin of a checkout, with `days` between the install and the file's own time. */
  function putPlugin(root: string, text: string, days: number) {
    const plugin = join(root, 'node_modules/.pnpm/plugin@1.0.0/node_modules/plugin/index.js')
    put(plugin, text)
    const time = new Date(Date.now() + days * 86_400_000)
    utimesSync(plugin, time, time)
    return plugin
  }

  it('keeps nothing from a Babel plugin that was edited after the install', () => {
    const one = checkout('one')
    require(putPlugin(one, 'module.exports = {}', 1))
    run(one)
    assert.equal(run(one).compiled, true)
  })

  it('takes nothing that another version of a plugin made, also before the plugin is loaded', () => {
    const [one, two] = [checkout('one'), checkout('two')]
    const plugin = putPlugin(one, 'module.exports = {}', -1)
    putPlugin(two, 'module.exports = {}', -1)
    // Babel loads a plugin while it compiles, so the store learns of it only then.
    const compile = babel.process
    babel.process = (...ask) => {
      require(plugin)
      return compile(...ask)
    }
    try {
      run(one)
    } finally {
      babel.process = compile
    }
    assert.equal(run(two).compiled, false)

    for (const text of ['module.exports = { edited: true }', undefined]) {
      if (text === undefined) rmSync(plugin.replace(one, two))
      else putPlugin(two, text, -1)
      assert.equal(run(two).compiled, true)
      // The other version is no fault of the store's, so `verify` has nothing to compare.
      assert.equal(run(two, { mode: 'verify' }).compiled, true)
      rmSync(store, { recursive: true })
      run(one)
    }
  })

  for (const part of ['entries', 'lists'] as const) {
    it(`compiles again when one of its ${part} is cut short, and mends it`, () => {
      const one = checkout('one')
      const { result } = run(one)
      const [name = ''] = kept()[part]
      const whole = readFileSync(join(store, name), 'utf8')
      writeFileSync(join(store, name), whole.slice(0, -5))
      assert.deepEqual(run(one), { result, compiled: true })
      assert.equal(readFileSync(join(store, name), 'utf8'), whole)
      assert.equal(run(one).compiled, false)
    })
  }

  // Threads of one process share its id, so a name made of that alone is not enough.
  it('writes each time to a name of its own, and leaves none behind', (t) => {
    const names: string[] = []
    const { writeFileSync: original } = fs
    t.mock.method(fs, 'writeFileSync', (file: string, text: string) => {
      names.push(file)
      original(file, text)
    })
    const one = checkout('one')
    run(one)
    rmSync(store, { recursive: true })
    run(one)
    const partial = names.filter((name) => name.startsWith(store))
    assert.ok(partial.length > 0)
    assert.equal(new Set(partial).size, partial.length)
    assert.ok(
      Object.values(kept())
        .flat()
        .every((name) => name.endsWith('.json')),
    )
  })

  /** What the system answers in a sandbox, or on a disk that is full or read-only. */
  const refuse = (code: string) => () => {
    throw Object.assign(new Error(`${code}: refused`), { code })
  }

  for (const code of ['EACCES', 'EPERM', 'EROFS', 'ENOSPC']) {
    it(`compiles without a store when making one answers ${code}, and fails under \`verify\``, (t) => {
      const one = checkout('one')
      t.mock.method(fs, 'mkdirSync', refuse(code))
      assert.equal(run(one).compiled, true)
      assert.throws(() => run(one, { mode: 'verify' }), { code })
    })

    it(`reads a store it cannot write to (${code}), and compiles what that lacks`, (t) => {
      const one = checkout('one')
      run(one)
      const { entries } = kept()
      for (const name of ['mkdirSync', 'writeFileSync', 'renameSync', 'utimesSync'] as const) {
        t.mock.method(fs, name, refuse(code))
      }
      assert.equal(run(one).compiled, false)
      run(one, { mode: 'verify' })
      assert.equal(run(one, { source: 'other' }).compiled, true)
      assert.deepEqual(kept().entries, entries)
    })
  }

  it('compiles without a store it may not read', (t) => {
    const one = checkout('one')
    run(one)
    t.mock.method(fs, 'accessSync', refuse('EPERM'))
    assert.equal(run(one).compiled, true)
    assert.throws(() => run(one, { mode: 'verify' }), { code: 'EPERM' })
  })

  it('writes no entry whose list of compiler files it could not write', (t) => {
    const { writeFileSync: original } = fs
    t.mock.method(fs, 'writeFileSync', (file: string, text: string) => {
      if (file.includes('compilers')) refuse('ENOSPC')()
      original(file, text)
    })
    run(checkout('one'))
    assert.deepEqual(kept(), { entries: [], lists: [] })
  })

  it('still fails on any other error of the disk', (t) => {
    const one = checkout('one')
    t.mock.method(fs, 'renameSync', refuse('EIO'))
    assert.throws(() => run(one), { code: 'EIO' })
  })

  it('fails under `verify` when the store holds other code than Babel makes now', () => {
    const one = checkout('one')
    run(one)
    assert.equal(run(one, { mode: 'verify' }).compiled, true)

    spoil()
    assert.throws(() => run(one, { mode: 'verify' }), /holds other code/)
  })

  // With a warm cache of its own, Jest asks a transformer for a key and never for the code.
  it('compares under `verify` as soon as Jest asks for a key, and compiles once for both', async () => {
    const one = checkout('one')
    run(one)
    const { transformer, ask } = jestOf(one, { mode: 'verify' })
    const before = compiled.length
    assert.equal(transformer.getCacheKey(...ask), babel.getCacheKey(SOURCE))
    assert.equal(compiled.length, before + 1)
    assert.deepEqual(transformer.process(...ask), run(one).result)
    assert.equal(compiled.length, before + 1)

    spoil()
    assert.throws(() => transformer.getCacheKey(...ask), /holds other code/)
    await assert.rejects(transformer.getCacheKeyAsync(...ask), /holds other code/)
  })

  it('only compiles for a key under `verify`, and there only what it shares', () => {
    const one = checkout('one')
    for (const how of [{}, { mode: 'verify', file: 'apps/app/src/store.ts' }]) {
      const { transformer, ask } = jestOf(one, how)
      transformer.getCacheKey(...ask)
    }
    assert.deepEqual(compiled, [])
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

  // Jest names its own cached files by a hash of this text, which holds each transform and its options.
  for (const mode of ['share', 'off', 'verify']) {
    it(`leaves Jest's own cache keys as the preset has them, under \`${mode}\``, async (t) => {
      setEnv(t, 'PHON_JEST_STORE', mode)
      const babelJest = join(folder, 'babel-jest.js')
      put(
        babelJest,
        `const key = (source, file, { configString }) => configString
        const make = () => ({ getCacheKey: key, getCacheKeyAsync: async (...all) => key(...all) })
        exports.default = { createTransformer: make }`,
      )
      const config = (js: unknown[]) =>
        JSON.stringify({ rootDir: folder, transform: [['png$', 'assets.js', {}], js] })
      const options = { caller: { name: 'metro' } }
      const preset = config(['js$', babelJest, options])
      const configString = config([
        'js$',
        require.resolve('./router/shared-transforms.js'),
        { babelJest, options },
      ])

      const transformer = createTransformer({ babelJest, options })
      const jest = { configString, config: { rootDir: folder, cwd: folder, cache: true } }
      assert.equal(transformer.getCacheKey(SOURCE, 'app.ts', jest), preset)
      assert.equal(await transformer.getCacheKeyAsync(SOURCE, 'app.ts', jest), preset)
    })
  }
})
