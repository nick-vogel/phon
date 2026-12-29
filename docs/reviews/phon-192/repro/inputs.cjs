const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createRequire } = require('node:module')

if (process.argv[2]) {
  const [, , root, mode] = process.argv
  const app = createRequire(path.resolve('apps/app/jest.config.js'))
  const [babelJest] = Object.values(app('jest-expo/jest-preset').transform).find(Array.isArray)
  const { shareTransforms } = app('./test/router/shared-transforms.js')
  const rootDir = path.join(root, 'apps/app')
  const options = { root: rootDir, configFile: path.join(rootDir, 'babel.config.cjs') }
  const base = require(babelJest).default.createTransformer(options)
  const wrapper = shareTransforms(base, options, { root: path.join(root, 'store'), mode })
  const file = path.join(root, 'node_modules/.pnpm/list@1/node_modules/list/index.js')
  const opts = {
    config: { rootDir, cwd: rootDir, cache: true },
    instrument: false,
    configString: '{}',
  }
  const source = fs.readFileSync(file, 'utf8')
  wrapper.getCacheKey(source, file, opts)
  console.log(wrapper.process(source, file, opts).code.split('\n')[0])
} else {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'phon-inputs-')))
  const put = (name, text) => {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  const run = (mode, flavor) => {
    const result = spawnSync(process.execPath, [__filename, root, mode], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test', BUILD_FLAVOR: flavor },
    })
    if (result.status !== 0) throw new Error(result.stderr)
    return result.stdout.trim()
  }
  const plugin = 'node_modules/.pnpm/plugin@1/node_modules/plugin/index.js'
  const install = (label) => {
    put(
      plugin,
      `module.exports = () => ({ visitor: { StringLiteral(p) {
      if (p.node.value === 'flavor') p.node.value = process.env.BUILD_FLAVOR + '-${label}'
    } } })`,
    )
  }
  try {
    put('node_modules/.pnpm/list@1/node_modules/list/index.js', 'module.exports = "flavor"')
    put('apps/app/babel.config.cjs', `module.exports = {plugins: [require('../../${plugin}')]}\n`)
    install('first')
    put('node_modules/.pnpm/lock.yaml', 'lockfileVersion: "9.0"')
    console.log('seed', run('normal', 'a'))
    for (const change of ['environment', 'plugin']) {
      if (change === 'plugin') install('second')
      const flavor = change === 'plugin' ? 'a' : 'b'
      const cached = run('normal', flavor)
      const fresh = run('off', flavor)
      console.log(change, { cached, fresh })
      if (cached !== fresh) process.exitCode = 1
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
