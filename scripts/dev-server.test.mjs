import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectedNames } from './lib/local-env.mjs'
import { runFromRepoRoot } from './lib/repo-root.mjs'

// phon#40. The Worker as `pnpm dev:server` serves it, run for real with invented values: the origin
// it sees is `wrangler dev`'s to decide, from its flags and `apps/server/wrangler.jsonc` together,
// so no test of the arguments or of the Worker alone can hold it.

const REPO_ROOT = runFromRepoRoot()
const EXPECTED = expectedNames(readFileSync(join(REPO_ROOT, '.env.example'), 'utf8'))
// Nothing listens there, so whatever wrangler asks of the internet fails at once.
const NO_INTERNET = 'http://127.0.0.1:9'

/** A port nothing listens on. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

describe('pnpm dev:server', () => {
  let home
  let wrapper
  let origin
  let output = ''

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), 'dev-server-'))
    const port = await freePort()
    origin = `http://localhost:${port}`
    wrapper = spawn(
      process.execPath,
      [
        'scripts/with-env.mjs',
        'dev:server',
        ...['--port', `${port}`],
        ...['--inspector-port', '0'],
        ...['--persist-to', join(home, 'state')],
      ],
      {
        cwd: REPO_ROOT,
        // Its own process group, so stopping it stops wrangler and workerd too.
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          ...Object.fromEntries(EXPECTED.map((name) => [name, 'invented'])),
          CI: '1',
          HOME: home,
          XDG_CONFIG_HOME: join(home, 'config'),
          // No secrets repo there, so the invented values stand and `sops` never runs.
          SOPS_ENV_DIR: join(home, 'envs'),
          CLOUDFLARE_CF_FETCH_ENABLED: 'false',
          WRANGLER_SEND_METRICS: 'false',
          WRANGLER_SEND_ERROR_REPORTS: 'false',
          WRANGLER_HIDE_BANNER: 'true',
          WRANGLER_LOG_PATH: join(home, 'logs'),
          WRANGLER_REGISTRY_PATH: join(home, 'registry'),
          HTTP_PROXY: NO_INTERNET,
          HTTPS_PROXY: NO_INTERNET,
          NO_PROXY: 'localhost,127.0.0.1,::1',
        },
      },
    )
    for (const stream of [wrapper.stdout, wrapper.stderr]) {
      stream.on('data', (chunk) => {
        output += chunk
      })
    }
    while (!output.includes('Ready on')) {
      if (wrapper.exitCode !== null || wrapper.signalCode !== null) {
        throw new Error(`dev:server stopped:\n${output}`)
      }
      await sleep(100)
    }
  }, 60_000)

  afterAll(async () => {
    if (wrapper !== undefined && wrapper.exitCode === null && wrapper.signalCode === null) {
      const exited = new Promise((resolve) => wrapper.once('exit', resolve))
      process.kill(-wrapper.pid, 'SIGTERM')
      await exited
    }
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }, 20_000)

  it.each([
    ['/auth/start', '/auth/callback'],
    ['/connect/start', '/connect/callback'],
  ])(
    'sends Planning Center back to the local Worker from %s, not to the deployed one',
    async (start, callback) => {
      const query = `code_challenge=${'c'.repeat(43)}&state=${'s'.repeat(43)}&nonce=${'n'.repeat(43)}`
      const answer = await fetch(`${origin}${start}?${query}`, { redirect: 'manual' })
      expect(answer.status).toBe(302)
      const redirectUri = new URL(answer.headers.get('location')).searchParams.get('redirect_uri')

      expect(redirectUri).toBe(`${origin}${callback}`)
    },
  )
})
