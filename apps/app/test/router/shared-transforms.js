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
const { createHash } = require('node:crypto')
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

/** The environment names that Babel, the Expo preset and the worklets plugin read. */
const ENV_NAMES = /^(EXPO_|BABEL_|BROWSERSLIST|WORKLETS_|REANIMATED_|NODE_ENV$)/

/** What the Expo preset replaces with a value of the app itself, so its output is the app's own. */
const NAMES_THE_APP = /EXPO_ROUTER_APP_ROOT|EXPO_PROJECT_ROOT|APP_MANIFEST/

/** Files in the app's folder that can change how Babel compiles a package. */
const APP_CONFIG = /^(package\.json|\.browserslistrc|\.babelrc.*|babel\.config\..+)$/

const INLINE_MAP = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,\S+\s*$/

const sha = (...parts) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part).update('\0')
  return hash.digest('hex')
}

/** `text` with the two folders of this checkout named by a mark, and the way back. */
function portable(packagesRoot, appRoot) {
  const marks = [
    ['@@phon-app@@/', `${appRoot}/`],
    ['@@phon-packages@@/', `${packagesRoot}/`],
  ].sort((a, b) => b[1].length - a[1].length)
  return {
    pack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(folder, mark), text),
    unpack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(mark, folder), text),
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
    ...fs
      .readdirSync(appRoot)
      .filter((name) => APP_CONFIG.test(name))
      .sort()
      .flatMap((name) => [name, fs.readFileSync(path.join(appRoot, name))]),
    JSON.stringify(
      Object.entries(process.env)
        .filter(([name]) => ENV_NAMES.test(name))
        .sort(),
    ),
  ).slice(0, 32)
}

/**
 * Whether someone edited an installed package that is loaded here, such as a Babel plugin, after the
 * install. Its output must not reach the other checkouts. pnpm keeps a package's own, older times.
 */
function makeEditCheck(packagesRoot) {
  const installed = fs.statSync(path.join(packagesRoot, PACKAGES, 'lock.yaml')).mtimeMs
  const seen = new Set()
  let edited = false
  return () => {
    for (const file of Object.keys(require.cache)) {
      if (edited || seen.has(file)) continue
      seen.add(file)
      if (!file.startsWith(packagesRoot + PACKAGES)) continue
      // A file that is gone was changed too.
      const { mtimeMs = Infinity } = fs.statSync(file, { throwIfNoEntry: false }) ?? {}
      edited = mtimeMs > installed
    }
    return edited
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
  fs.utimesSync(folder, now, now)
  return folder
}

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** Other workers and checkouts read while this writes, so a file appears whole or not at all. */
function write(file, text) {
  const partial = `${file}.${process.pid}`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(partial, text)
  fs.renameSync(partial, file)
}

/** `result` as text, without the copy of its source map that Babel puts at the end of the code. */
function serialize({ code, map }) {
  const inline = INLINE_MAP.test(code)
  return JSON.stringify({ code: inline ? code.replace(INLINE_MAP, '') : code, map, inline })
}

function deserialize(text) {
  const { code, map, inline } = JSON.parse(text)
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

  function storeOf(packagesRoot, appRoot) {
    const id = `${packagesRoot}\0${appRoot}`
    if (!stores.has(id)) {
      const paths = portable(packagesRoot, appRoot)
      const name = toolchain(packagesRoot, appRoot, options, paths.pack)
      stores.set(id, {
        ...paths,
        folder: openStore(root, name),
        toolchainEdited: makeEditCheck(packagesRoot),
      })
    }
    return stores.get(id)
  }

  /** Where the store keeps this file, or `null` for a file it does not share. */
  function entryOf(source, filename, transformOptions) {
    const at = filename.indexOf(PACKAGES)
    const { rootDir, cwd, cache } = transformOptions.config
    const coverage = transformOptions.collectCoverage || transformOptions.instrument
    // `cache` is false under `jest --no-cache`, which asks for a fresh compile.
    if (at === -1 || !cache || coverage || NAMES_THE_APP.test(source)) return null

    const store = storeOf(filename.slice(0, at), rootDir)
    const callers = Object.entries(transformOptions).filter(([name]) => name.startsWith('supports'))
    const key = sha(
      filename.slice(at),
      source,
      store.pack(`${cwd}/`),
      JSON.stringify(callers.sort()),
    )
    return { store, file: path.join(store.folder, key.slice(0, 2), `${key}.json`) }
  }

  /** Compiles a file, keeps it, and fails where the store holds other code for it. */
  function compileInto({ store, file }, stored, ...source) {
    const result = base.process(...source)
    const text = store.pack(serialize(result))
    if (stored !== null && stored !== text) {
      throw new Error(`The shared Jest store holds other code for ${source[1]}: ${file}`)
    }
    if (stored === null && !store.toolchainEdited()) write(file, text)
    return result
  }

  // The file `verify` compiled last. Jest asks for a file's code right after its key.
  let verified = null

  /** Jest takes a file from its own cache without asking for its code, but always asks for its key. */
  function verify(...source) {
    if (mode !== 'verify') return
    const entry = entryOf(...source)
    if (entry === null) return
    verified = { file: entry.file, result: compileInto(entry, read(entry.file), ...source) }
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
      const stored = read(entry.file)
      if (stored !== null && mode !== 'verify') return deserialize(entry.store.unpack(stored))
      return compileInto(entry, stored, ...source)
    },
  }
}

module.exports = {
  shareTransforms,
  createTransformer: ({ babelJest, options }) =>
    shareTransforms(withPresetKeys(require(babelJest).default.createTransformer(options)), options),
}
