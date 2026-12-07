import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { fetchDeployed } from './support/deployed.ts'

/** The Worker's own bindings, as a version that the release workflow tagged with `tag`. */
function taggedVersion(tag: string): Env {
  return {
    ...env,
    CF_VERSION_METADATA: { id: 'version-1', tag, timestamp: '2026-12-06T12:00:00.000Z' },
  }
}

/** A Rate Limiting binding that refuses every caller, as a caller past its limit sees it. */
const refusingLimit: RateLimit = { limit: async () => ({ success: false }) }

describe('GET /health', () => {
  it('answers the version tag, with no session', async () => {
    const response = await fetchDeployed('/health', {}, taggedVersion('4fb52f6a0c1d'))

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ commit: '4fb52f6a0c1d' })
  })

  it('answers null for a version with no tag, such as wrangler dev', async () => {
    // Miniflare gives the suite's own version an empty tag, as `wrangler dev` does.
    const response = await fetchDeployed('/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ commit: null })
  })

  it('answers a caller past the limit on requests before sign-in', async () => {
    const limited = { ...taggedVersion('4fb52f6a0c1d'), ANONYMOUS_REQUESTS: refusingLimit }

    // The same caller is refused a route open before sign-in, so the limit does refuse it.
    expect((await fetchDeployed('/churches', {}, limited)).status).toBe(429)
    const response = await fetchDeployed('/health', {}, limited)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ commit: '4fb52f6a0c1d' })
  })

  it('refuses any other method', async () => {
    const response = await fetchDeployed('/health', { method: 'POST' }, taggedVersion('abc'))

    expect(response.status).toBe(405)
  })
})
