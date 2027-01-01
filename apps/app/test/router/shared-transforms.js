/**
 * Shares Babel's output for installed packages between the checkouts on one machine.
 *
 * Jest names a cached file by a hash that holds the checkout's absolute path, so each new worktree
 * used to compile every package again: 16 to 24 s before its first router test (2026-12-28). This
 * wraps the preset's `babel-jest` and changes neither Jest's cache nor its keys. Only when Jest's
 * own cache misses, and only for a file of an installed package, it looks in a store outside the
 * checkout first. The app's own files are never stored, so no checkout can run another's code.
 *
 * `PHON_JEST_STORE=verify` compiles every stored file again and fails on a difference, and
 * `PHON_JEST_STORE=off` and `jest --no-cache` leave the store alone. CI does not use it (`jest.config.js`).
 */
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const STORE = path.join(
  process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library/Caches')
    : process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'),
  'phon/jest-packages',
)
const PACKAGES = '/node_modules/.pnpm/'
const KEPT_DAYS = 30

/** The errors of a folder that cannot be used, as in a sandbox. The tests then run without it. */
const REFUSED = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOSPC'])

/** The environment names that Babel, the Expo preset and the worklets plugin read. */
const ENV_NAMES = /^(EXPO_|BABEL_|BROWSERSLIST|WORKLETS_|REANIMATED_|NODE_ENV$)/

/** What the Expo preset replaces with a value of the app itself, so its output is the app's own. */
const NAMES_THE_APP = /EXPO_ROUTER_APP_ROOT|EXPO_PROJECT_ROOT|APP_MANIFEST/

/** A file, or a field of `package.json`, that configures Babel or the browsers it compiles for. */
const BABEL_FILE = /^(\.browserslistrc|browserslist|\.babelrc.*|babel\.config\..+)$/
const BABEL_FIELD = /"(babel|browserslist)"\s*:/

const INLINE_MAP = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,\S+\s*$/

const sha = (...parts) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part).update('\0')
  return hash.digest('hex')
}

/**
 * `text` with the two folders of this checkout named by a mark, and the way back. A scratch tree's app
 * is not under the folder of the packages it borrows, so each has a mark of its own. An option names a
 * folder with no slash after it, and `/phon` is no part of `/phon-2`.
 */
function portable(packagesRoot, appRoot) {
  const marks = [
    ['@@phon-app@@', appRoot],
    ['@@phon-packages@@', packagesRoot],
  ]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([mark, folder]) => [mark, folder, new RegExp(`${RegExp.escape(folder)}(?![\\w.-])`, 'g')])
  return {
    pack: (text) => marks.reduce((all, [mark, , named]) => all.replace(named, mark), text),
    unpack: (text) =>
      marks.reduce((all, [mark, folder]) => all.replaceAll(mark, () => folder), text),
  }
}

/** The options of the Expo preset, whose whole effect is in the key. `presets` is looked at below. */
const KNOWN_OPTIONS = new Set([
  'root',
  'babelrcRoots',
  'babelrc',
  'configFile',
  'caller',
  'presets',
])

/**
 * Whether this checkout configures Babel itself. Such a configuration can load a plugin that reads
 * anything, so nothing here can tell when its output changes. Babel looks for browsers in each
 * folder above the app too.
 */
function configuresBabel(packagesRoot, appRoot, options) {
  const { configFile, presets = [] } = options
  const installed = (preset) =>
    typeof preset === 'string' && preset.startsWith(packagesRoot + PACKAGES)
  if (typeof configFile === 'string' || !presets.every(installed)) return true
  const known = ([name, value]) => value === undefined || KNOWN_OPTIONS.has(name)
  if (!Object.entries(options).every(known)) return true
  for (let folder = appRoot; ; folder = path.dirname(folder)) {
    if (fs.readdirSync(folder).some((name) => BABEL_FILE.test(name))) return true
    if (BABEL_FIELD.test(read(path.join(folder, 'package.json')) ?? '')) return true
    if (folder === path.dirname(folder)) return false
  }
}

/** One name for everything but the file itself that decides what Babel makes of it. */
function toolchain(packagesRoot, appRoot, options, pack) {
  return sha(
    fs.readFileSync(__filename),
    // What is installed, which can differ from the lockfile the branch holds.
    fs.readFileSync(path.join(packagesRoot, PACKAGES, 'lock.yaml')),
    process.version,
    pack(JSON.stringify(options)),
    fs.readFileSync(path.join(appRoot, 'package.json')),
    JSON.stringify(
      Object.entries(process.env)
        .filter(([name]) => ENV_NAMES.test(name))
        .sort(),
    ),
  ).slice(0, 32)
}

/**
 * The files of installed packages that are loaded into this process: the compiler, down to a plugin
 * that Babel loads only when a file needs it. An entry names the ones that made it by their contents,
 * and a checkout takes the entry only if it has the same files, loaded or not.
 */
function makeCompiler(packagesRoot, folder) {
  const installed = fs.statSync(path.join(packagesRoot, PACKAGES, 'lock.yaml')).mtimeMs
  const seen = new Set()
  const loaded = []
  const hashes = new Map()
  const same = new Map()
  let edited = false
  let id = null

  const hashOf = (name) => {
    if (!hashes.has(name)) hashes.set(name, sha(read(path.join(packagesRoot, name)) ?? 'gone'))
    return hashes.get(name)
  }
  const listOf = (name) => path.join(folder, 'compilers', `${name}.json`)

  function look() {
    for (const file of Object.keys(require.cache)) {
      if (seen.has(file)) continue
      seen.add(file)
      if (!file.startsWith(packagesRoot + PACKAGES)) continue
      // pnpm keeps a package's own, older times. A file that is gone was changed too.
      const { mtimeMs = Infinity } = fs.statSync(file, { throwIfNoEntry: false }) ?? {}
      if (mtimeMs > installed) edited = true
      loaded.push(file.slice(packagesRoot.length))
      id = null
    }
  }
  return {
    /** Whether a loaded file was edited after the install, so its output must reach no other checkout. */
    edited() {
      look()
      return edited
    },
    /** The name of the list of loaded files, which is in the store from then on, or `null`. */
    id() {
      look()
      if (id === null) {
        const text = JSON.stringify(loaded.sort().map((name) => [name, hashOf(name)]))
        const name = sha(text)
        if (read(listOf(name)) === text || write(listOf(name), text)) id = name
      }
      return id
    },
    /** Whether this checkout has each file of a list as the list has it. */
    has(name) {
      if (!same.has(name)) {
        const files = parse(read(listOf(name)))
        same.set(name, files?.every(([file, hash]) => hashOf(file) === hash) ?? false)
      }
      return same.get(name)
    },
  }
}

/** Whether `action` was allowed. Any other error is thrown. */
function allowed(action) {
  try {
    action()
    return true
  } catch (error) {
    if (REFUSED.has(error.code)) return false
    throw error
  }
}

/** The store of one toolchain. Opening a new one drops those that nothing used for a month. */
function openStore(root, name) {
  const folder = path.join(root, name)
  const now = new Date()
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true })
    for (const other of fs.readdirSync(root)) {
      const old = path.join(root, other)
      const days = (now - (fs.statSync(old, { throwIfNoEntry: false })?.mtime ?? now)) / 86_400_000
      if (days > KEPT_DAYS) fs.rmSync(old, { recursive: true, force: true })
    }
  }
  fs.accessSync(folder, fs.constants.R_OK | fs.constants.X_OK)
  // One that can only be read is still of use.
  allowed(() => fs.utimesSync(folder, now, now))
}

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** What a file of the store holds, or `null` when it is damaged. */
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * Other workers and checkouts read while this writes, so a file appears whole or not at all. Answers
 * whether it could.
 */
function write(file, text) {
  const partial = `${file}.${randomUUID()}`
  return allowed(() => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      fs.writeFileSync(partial, text)
      fs.renameSync(partial, file)
    } catch (error) {
      fs.rmSync(partial, { force: true })
      throw error
    }
  })
}

/** `result` as text, without the copy of its source map that Babel puts at the end of the code. */
function serialize({ code, map }) {
  const inline = INLINE_MAP.test(code)
  return JSON.stringify({ code: inline ? code.replace(INLINE_MAP, '') : code, map, inline })
}

function deserialize({ code, map, inline }) {
  if (!inline) return { code, map }
  const encoded = Buffer.from(JSON.stringify(map)).toString('base64')
  return {
    code: `${code}//# sourceMappingURL=data:application/json;charset=utf-8;base64,${encoded}`,
    map,
  }
}

/** `base` with the cache keys it has under the preset alone. Jest puts its whole configuration in them. */
function withPresetKeys(base) {
  let from
  let preset
  const asPreset = (transformOptions) => {
    if (transformOptions.configString !== from) {
      from = transformOptions.configString
      const config = JSON.parse(from)
      config.transform = config.transform.map((entry) => {
        const [files, transformer, own] = entry
        return transformer === __filename ? [files, own.babelJest, own.options] : entry
      })
      preset = JSON.stringify(config)
    }
    return { ...transformOptions, configString: preset }
  }
  return {
    ...base,
    getCacheKey: (source, filename, transformOptions) =>
      base.getCacheKey(source, filename, asPreset(transformOptions)),
    getCacheKeyAsync: (source, filename, transformOptions) =>
      base.getCacheKeyAsync(source, filename, asPreset(transformOptions)),
  }
}

/** `base` (what `babel-jest` makes), with the store in front of its `process`. */
function shareTransforms(base, options, { root = STORE, mode = process.env.PHON_JEST_STORE } = {}) {
  if (mode === 'off') return base
  const stores = new Map()

  /** The store for this checkout, or `null` for one that shares nothing. */
  function storeOf(packagesRoot, appRoot) {
    const id = `${packagesRoot}\0${appRoot}`
    if (!stores.has(id)) stores.set(id, makeStore(packagesRoot, appRoot))
    return stores.get(id)
  }

  function makeStore(packagesRoot, appRoot) {
    if (configuresBabel(packagesRoot, appRoot, options)) return null
    const paths = portable(packagesRoot, appRoot)
    const name = toolchain(packagesRoot, appRoot, options, paths.pack)
    const open = () => openStore(root, name)
    // Under `verify`, a store that cannot be used is a failure: nothing would be compared.
    if (mode === 'verify') open()
    else if (!allowed(open)) return null
    const folder = path.join(root, name)
    return { ...paths, folder, compiler: makeCompiler(packagesRoot, folder) }
  }

  /** Where the store keeps this file, or `null` for a file it does not share. */
  function entryOf(source, filename, transformOptions) {
    const at = filename.indexOf(PACKAGES)
    const { rootDir, cwd, cache } = transformOptions.config
    const coverage = transformOptions.collectCoverage || transformOptions.instrument
    // `cache` is false under `jest --no-cache`, which asks for a fresh compile.
    if (at === -1 || !cache || coverage || NAMES_THE_APP.test(source)) return null

    const store = storeOf(filename.slice(0, at), rootDir)
    if (store === null) return null
    const callers = Object.entries(transformOptions).filter(([name]) => name.startsWith('supports'))
    const key = sha(
      filename.slice(at),
      source,
      store.pack(`${cwd}/`),
      JSON.stringify(callers.sort()),
    )
    return { store, file: path.join(store.folder, key.slice(0, 2), `${key}.json`) }
  }

  /** What the store holds for a file, if the compiler that made it is the one installed here. */
  function find({ store, file }) {
    const entry = read(file)
    if (entry === null) return null
    const end = entry.indexOf('\n')
    return store.compiler.has(entry.slice(0, end)) ? entry.slice(end + 1) : null
  }

  /** Compiles a file, keeps it, and fails where the store holds other code for it. */
  function compileInto({ store, file }, stored, ...source) {
    const result = base.process(...source)
    const text = store.pack(serialize(result))
    if (stored !== null && stored !== text) {
      throw new Error(`The shared Jest store holds other code for ${source[1]}: ${file}`)
    }
    if (stored === null && !store.compiler.edited()) {
      const compiler = store.compiler.id()
      if (compiler !== null) write(file, `${compiler}\n${text}`)
    }
    return result
  }

  // The file `verify` compiled last. Jest asks for a file's code right after its key.
  let verified = null

  /** Jest takes a file from its own cache without asking for its code, but always asks for its key. */
  function verify(...source) {
    if (mode !== 'verify') return
    const entry = entryOf(...source)
    if (entry === null) return
    verified = { file: entry.file, result: compileInto(entry, find(entry), ...source) }
  }

  return {
    ...base,
    getCacheKey(...source) {
      verify(...source)
      return base.getCacheKey(...source)
    },
    async getCacheKeyAsync(...source) {
      verify(...source)
      return base.getCacheKeyAsync(...source)
    },
    process(...source) {
      const entry = entryOf(...source)
      if (entry === null) return base.process(...source)
      if (verified?.file === entry.file) return verified.result
      const stored = find(entry)
      if (stored === null || mode === 'verify') return compileInto(entry, stored, ...source)
      const whole = parse(entry.store.unpack(stored))
      return whole === null ? compileInto(entry, null, ...source) : deserialize(whole)
    },
  }
}

module.exports = {
  STORE,
  shareTransforms,
  createTransformer: ({ babelJest, options }) =>
    shareTransforms(withPresetKeys(require(babelJest).default.createTransformer(options)), options),
}
