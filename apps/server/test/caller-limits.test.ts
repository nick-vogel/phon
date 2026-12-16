import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import deployed from '../src/index.ts'
import {
  fromCaller as from,
  inOneLimitPeriod,
  LIMIT_TEST_TIMEOUT_MS,
  newCallerAddress,
} from './support/callers.ts'
import { asMember, seedChurch } from './support/church.ts'
import { fetchDeployed } from './support/deployed.ts'

/**
 * The limits each caller has on the routes the Worker answers before sign-in (phon#176). Pure
 * `callerKey` rules live in `test/unit/pure.test.ts`.
 *
 * What these tests cannot observe: the local simulation of the Rate Limiting binding counts exact
 * requests on fixed 60-second wall-clock windows, whereas the deployed Cloudflare binding counts
 * roughly and per location. A check against a deployed Preview or production Worker covers the
 * deployed binding's own counting behaviour.
 */

const limited = {
  status: 429,
  retryAfter: '60',
  cacheControl: 'no-store',
  body: { problem: 'try-again' },
}

async function answerOf(response: Response) {
  return {
    status: response.status,
    retryAfter: response.headers.get('retry-after'),
    cacheControl: response.headers.get('cache-control'),
    body: await response.json(),
  }
}

/** Every route the Worker answers before it knows who is asking, with the method it takes. */
const ROUTES_BEFORE_SIGN_IN: Array<[method: string, path: string]> = [
  ['GET', '/auth/start'],
  ['GET', '/auth/callback'],
  ['POST', '/auth/session'],
  ['GET', '/auth/connect/start'],
  ['POST', '/auth/connect'],
  ['GET', '/connect/start'],
  ['GET', '/connect/callback'],
  ['POST', '/connect'],
  ['GET', '/churches'],
  ['POST', '/auth/email/code'],
  ['POST', '/auth/email/session'],
  ['POST', '/auth/email/choice'],
  ['POST', '/me/sign-out'],
]

function countingBindings(limit: number) {
  const counts = new Map<string, number>()
  const preSignInLimit: RateLimit = {
    limit: async ({ key }) => {
      const next = (counts.get(key) ?? 0) + 1
      counts.set(key, next)
      return { success: next <= limit }
    },
  }
  return { bindings: { ...env, ANONYMOUS_REQUESTS: preSignInLimit } as Env, counts }
}

describe('the limit on requests before sign-in', { timeout: LIMIT_TEST_TIMEOUT_MS }, () => {
  it('enforces the local RateLimit binding at 100 requests per minute', async () => {
    await inOneLimitPeriod()
    const caller = newCallerAddress()
    for (let request = 0; request < 100; request += 1) {
      expect((await fetchDeployed('/churches', from(caller))).status).toBe(200)
    }

    expect(await answerOf(await fetchDeployed('/churches', from(caller)))).toEqual(limited)
  })

  it('isolates another caller into its own limit', async () => {
    const { bindings } = countingBindings(1)
    const first = newCallerAddress()
    const second = newCallerAddress()

    expect((await fetchDeployed('/churches', from(first), bindings)).status).toBe(200)
    expect(await answerOf(await fetchDeployed('/churches', from(first), bindings))).toEqual(limited)
    expect((await fetchDeployed('/churches', from(second), bindings)).status).toBe(200)
  })

  it('leaves authenticated routes outside the pre-sign-in limit', async () => {
    const { churchId } = await seedChurch({
      people: [{ personId: 'ana', name: 'Ana Ortiz' }],
      channels: [],
    })
    const caller = newCallerAddress()
    await inOneLimitPeriod()
    for (let request = 0; request < 100; request += 1) {
      expect((await fetchDeployed('/churches', from(caller))).status).toBe(200)
    }
    expect((await fetchDeployed('/churches', from(caller))).status).toBe(429)
    expect((await asMember(churchId, 'ana', '/me', from(caller))).status).toBe(200)
  })

  it('counts every route answered before sign-in in one limit for the caller', async () => {
    const { bindings, counts } = countingBindings(1)
    const caller = newCallerAddress()

    expect((await fetchDeployed('/churches', from(caller), bindings)).status).toBe(200)
    for (const [method, path] of ROUTES_BEFORE_SIGN_IN) {
      const answer = await answerOf(await fetchDeployed(path, from(caller, { method }), bindings))
      expect({ method, path, ...answer }).toEqual({ method, path, ...limited })
    }
    expect(counts.size).toBe(1)
    expect([...counts.values()]).toEqual([ROUTES_BEFORE_SIGN_IN.length + 1])
  })

  it('counts an IPv6 caller by its /64', async () => {
    const { bindings, counts } = countingBindings(1)
    const prefix = newCallerAddress().replace(/::1$/, '')

    expect((await fetchDeployed('/churches', from(`${prefix}::1`), bindings)).status).toBe(200)
    expect(
      await answerOf(await fetchDeployed('/churches', from(`${prefix}:ff:ee:dd:cc`), bindings)),
    ).toEqual(limited)
    expect((await fetchDeployed('/churches', from(newCallerAddress()), bindings)).status).toBe(200)
    expect(counts.size).toBe(2)
  })

  it('shares one limit key for requests with no caller address', async () => {
    const { bindings, counts } = countingBindings(1)

    const unnamed = async () => {
      const ctx = createExecutionContext()
      const request = new Request('https://phon.test/churches') as Request<
        unknown,
        IncomingRequestCfProperties
      >
      const response = await deployed.fetch?.(request, bindings, ctx)
      await waitOnExecutionContext(ctx)
      if (response === undefined) throw new Error('The deployed entry has no fetch handler')
      return response
    }
    expect((await unnamed()).status).toBe(200)
    expect((await unnamed()).status).toBe(429)
    expect(counts.size).toBe(1)
  })
})
