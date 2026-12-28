import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

// smoke-check.mjs against a local stand-in for the Worker. Each test gives the stand-in one answer
// per attempt: the answers to `GET /health` and `GET /churches` for that attempt.
const SCRIPT = fileURLToPath(new URL('./smoke-check.mjs', import.meta.url))
const SHA = '4fb52f6a0c1d9e8b7a6f5e4d3c2b1a0f9e8d7c6b'
const OTHER_SHA = '843d32a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6'

const healthy = { status: 200, body: { commit: SHA } }
const listed = { status: 200, body: { churches: [{ churchId: 'c1', name: 'Riverside Chapel' }] } }

let server
afterEach(async () => {
  if (server) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  server = undefined
})

/**
 * Starts the stand-in, which answers attempt n with `attempts[n]` (the last one once they run
 * out), and answers its origin. An attempt starts with its `GET /health`. An answer of
 * `'no answer'` never answers.
 */
async function worker(attempts) {
  let attempt = -1
  server = createServer((request, response) => {
    if (request.url === '/health') attempt += 1
    const answers = attempts[Math.min(Math.max(attempt, 0), attempts.length - 1)]
    const answer = request.url === '/health' ? answers.health : answers.churches
    // Held open until afterEach closes every connection.
    if (answer === 'no answer') return
    if (answer === undefined) {
      response.writeHead(404).end()
      return
    }
    const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
    response.writeHead(answer.status, { 'content-type': 'application/json' }).end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${server.address().port}`
}

/** Runs the check against an origin, two attempts 10 ms apart unless told otherwise. */
function smokeCheck(origin, { commit = SHA, attempts = '2', timeoutMs = '10000' } = {}) {
  return run([
    ...['--origin', origin, '--commit', commit, '--attempts', attempts],
    ...['--wait-ms', '10', '--timeout-ms', timeoutMs],
  ])
}

/** Runs the check with exactly these arguments, and answers its exit code and output. */
function run(args) {
  const child = spawn('node', [SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => {
    stdout += chunk
  })
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  return new Promise((resolve) =>
    child.on('close', (status) => resolve({ status, stdout, stderr })),
  )
}

describe('the smoke check', () => {
  it('passes when /health names the commit and /churches answers a list', async () => {
    const origin = await worker([{ health: healthy, churches: listed }])

    // The release workflow's own arguments, so the defaults of the others are read too.
    const result = await run(['--origin', origin, '--commit', SHA])

    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('passes once a deploy still propagating answers the new commit', async () => {
    const origin = await worker([
      { health: { status: 200, body: { commit: OTHER_SHA } }, churches: listed },
      { health: healthy, churches: listed },
    ])

    expect((await smokeCheck(origin)).status).toBe(0)
  })

  it('fails when /health names another commit, naming both', async () => {
    const origin = await worker([
      { health: { status: 200, body: { commit: OTHER_SHA } }, churches: listed },
    ])

    const result = await smokeCheck(origin)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /health')
    expect(result.stderr).toContain(OTHER_SHA)
    expect(result.stderr).toContain(SHA)
  })

  it('fails when /health names no commit', async () => {
    const origin = await worker([
      { health: { status: 200, body: { commit: null } }, churches: listed },
    ])

    const result = await smokeCheck(origin)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /health')
  })

  it('fails when /churches answers other than 200, naming the status', async () => {
    const origin = await worker([{ health: healthy, churches: { status: 500, body: 'oops' } }])

    const result = await smokeCheck(origin)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /churches')
    expect(result.stderr).toContain('500')
  })

  it.each([
    ['an object with no list', { problem: 'none' }],
    ['a list that is not under churches', [{ churchId: 'c1', name: 'Riverside Chapel' }]],
    ['a body that is not JSON', 'not json'],
  ])('fails when /churches answers %s', async (_case, body) => {
    const origin = await worker([{ health: healthy, churches: { status: 200, body } }])

    const result = await smokeCheck(origin)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /churches')
  })

  it('surfaces the last failure when every attempt fails', async () => {
    const origin = await worker([
      { health: { status: 200, body: { commit: OTHER_SHA } }, churches: listed },
      { health: { status: 200, body: { commit: OTHER_SHA } }, churches: listed },
      { health: healthy, churches: { status: 503, body: 'down' } },
    ])

    const result = await smokeCheck(origin, { attempts: '3' })

    expect(result.status).toBe(1)
    const verdict = result.stderr.trim().split('\n').at(-1)
    expect(verdict).toContain('after 3 attempts')
    expect(verdict).toContain('GET /churches')
    expect(verdict).toContain('503')
  })

  it('fails, naming the check, when the Worker cannot be reached', async () => {
    const origin = await worker([{ health: healthy, churches: listed }])
    await new Promise((resolve) => server.close(resolve))
    server = undefined

    const result = await smokeCheck(origin)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /health')
  })

  it('fails, naming the check, when the Worker does not answer in time', async () => {
    const origin = await worker([{ health: 'no answer', churches: listed }])

    const result = await smokeCheck(origin, { timeoutMs: '50' })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GET /health failed')
  })

  it('refuses to run without a commit', async () => {
    const result = await run(['--origin', 'http://127.0.0.1:9'])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('--commit')
  })
})
