import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

const stubborn = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"
const neighbour = spawn(process.execPath, ['-e', stubborn], { cwd: '/', stdio: 'ignore' })
try {
  await once(neighbour, 'spawn')
  const suite = spawn(
    'pnpm',
    ['test:scripts', 'evals/history-runner.test.mjs', '-t', 'says so when they never can be'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 80000,
    },
  )
  let text = ''
  for (const pipe of [suite.stdout, suite.stderr])
    pipe.on('data', (data) => {
      text += data
    })
  const [code] = await once(suite, 'close')
  console.log({
    negativeAssertion: text.includes('not to contain') || text.includes('not.toContain'),
    target: text.includes('says so when they never can be'),
    neighbourRunning: neighbour.exitCode === null && neighbour.signalCode === null,
  })
  assert.equal(code, 0, 'another copy of the helper made the cleanup test fail')
} finally {
  neighbour.kill('SIGKILL')
}
