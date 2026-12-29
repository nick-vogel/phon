const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

if (process.env.TRACE_PHON_STORE) {
  const read = fs.readFileSync
  let attempts = 0
  let hits = 0
  fs.readFileSync = function (file, ...args) {
    const shared = String(file).includes('/phon/jest-packages/') && String(file).endsWith('.json')
    if (shared) attempts++
    const value = read.call(this, file, ...args)
    if (shared) hits++
    return value
  }
  process.on('exit', () =>
    fs.writeFileSync(process.env.TRACE_PHON_STORE, JSON.stringify({ attempts, hits })),
  )
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-review-'))
  const run = (label, cache, flags) => {
    const env = {
      ...process.env,
      HOME: root,
      XDG_CACHE_HOME: root,
      TRACE_PHON_STORE: path.join(root, `${label}.json`),
      NODE_OPTIONS: `--require=${JSON.stringify(__filename)}`,
    }
    delete env.CI
    delete env.PHON_JEST_STORE
    if (label === 'verify') env.PHON_JEST_STORE = 'verify'
    const proc = spawnSync(
      'node_modules/.bin/jest',
      [
        '--runInBand',
        '--testNamePattern=^load-only$',
        `--cacheDirectory=${path.join(root, cache)}`,
        `--coverageDirectory=${path.join(root, 'reports')}`,
        ...flags,
        '--runTestsByPath',
        'test/router/signed-out-start.test.tsx',
      ],
      { cwd: 'apps/app', env, encoding: 'utf8' },
    )
    if (proc.status !== 0) throw new Error(proc.stderr || proc.error)
    const counts = JSON.parse(fs.readFileSync(env.TRACE_PHON_STORE, 'utf8'))
    console.log(label, counts)
    return counts
  }
  try {
    const cold = run('cold', 'jest', [])
    if (!cold.attempts) throw new Error('No shared packages visited')
    const verify = run('verify', 'jest', [])
    const coverage = run('coverage', 'coverage', ['--coverage', '--coverageReporters=none'])
    const v8 = run('v8', 'v8', ['--coverage', '--coverageProvider=v8', '--coverageReporters=none'])
    const fresh = run('fresh', 'fresh', ['--no-cache'])
    if (!verify.hits || coverage.attempts || v8.attempts || fresh.attempts) process.exitCode = 1
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
