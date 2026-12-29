const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createRequire } = require('node:module')
const { isDeepStrictEqual } = require('node:util')

async function main() {
  process.chdir('apps/app')
  process.env.NODE_ENV = 'test'
  const app = createRequire(path.resolve('jest.config.js'))
  const jest = createRequire(app.resolve('jest'))
  const { readConfig } = createRequire(jest.resolve('jest-cli'))('jest-config')
  const { createScriptTransformer } = createRequire(jest.resolve('@jest/core'))('@jest/transform')
  const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-keys-'))
  process.env.HOME = cacheDirectory
  process.env.XDG_CACHE_HOME = cacheDirectory
  const rootDir = process.cwd()
  const current = app('./jest.config.js')
  const presetOnly = { ...current }
  delete presetOnly.transform
  const inputs = ['test/router/fakes.ts', 'node_modules/react-native/index.js']
  try {
    const outputs = []
    for (const config of [presetOnly, current]) {
      const { projectConfig } = await readConfig(
        { $0: 'jest', _: [] },
        { ...config, rootDir, cacheDirectory },
        false,
        rootDir,
      )
      const transformer = await createScriptTransformer(projectConfig)
      outputs.push(
        inputs.map((input) => {
          const file = fs.realpathSync(input)
          const result = transformer.transformSource(file, fs.readFileSync(file, 'utf8'), {
            instrument: false,
            supportsDynamicImport: false,
            supportsStaticESM: false,
            supportsExportNamespaceFrom: false,
            supportsTopLevelAwait: false,
          })
          return { key: path.basename(result.sourceMapPath), code: result.code }
        }),
      )
    }
    for (const [i, input] of inputs.entries()) {
      const [a, b] = outputs.map((row) => row[i])
      console.log(input, a.key, b.key, 'same output', a.code === b.code)
    }
    if (!isDeepStrictEqual(...outputs)) process.exitCode = 1
  } finally {
    fs.rmSync(cacheDirectory, { recursive: true, force: true })
  }
}
main()
