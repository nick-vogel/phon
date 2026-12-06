import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { unstable_convertConfigBindingsToStartWorkerBindings, unstable_readConfig } from 'wrangler'
import { readFlag } from '../../src/flags.ts'

/** The settings of one half of the configuration that these tests read, as wrangler names them. */
interface Settings {
  r2_buckets?: { binding: string; bucket_name?: string; preview_bucket_name?: string }[]
  ratelimits?: { name: string; namespace_id: string; simple: { limit: number; period: number } }[]
  send_email?: {
    name: string
    destination_address?: string
    allowed_destination_addresses?: string[]
  }[]
  vars?: Record<string, unknown>
}

type Config = Settings & { previews?: Settings }

/**
 * The Worker's configuration as wrangler reads it to deploy. A Preview takes no setting from the top
 * level: `npx wrangler preview` deploys the `previews` block alone, so each test below reads the two
 * halves side by side. The return type is this file's own: wrangler declares its own with a type
 * from a package it bundles and does not install, so TypeScript reads that one as `any`.
 */
function config(): Config {
  return unstable_readConfig({ config: join(import.meta.dirname, '..', '..', 'wrangler.jsonc') })
}

function previews(of: Config): Settings {
  assert.ok(of.previews, 'wrangler.jsonc has no previews block')
  return of.previews
}

/**
 * The name of each binding one half declares, of every kind wrangler deploys, except vars: a var
 * left out reads as unset, while a binding left out fails the Preview with error 1101 when the
 * Worker reads it.
 */
function bindingNames(of: Settings): string[] {
  // Typed here for the same reason as config(): wrangler's own binding type reads as `unknown`.
  const bindings = (unstable_convertConfigBindingsToStartWorkerBindings(of) ?? {}) as Record<
    string,
    { type: string }
  >
  return Object.entries(bindings)
    .filter(([, binding]) => binding.type !== 'plain_text' && binding.type !== 'json')
    .map(([name, binding]) => `${binding.type} ${name}`)
    .sort()
}

describe('the Worker Previews configuration', () => {
  it('declares every binding production declares, under the same name', () => {
    const production = config()
    assert.deepEqual(bindingNames(previews(production)), bindingNames(production))
  })

  it('binds a test bucket, never one of production', () => {
    const production = config()
    const productionBuckets = new Set(
      (production.r2_buckets ?? []).flatMap((bucket) => [
        bucket.bucket_name,
        bucket.preview_bucket_name,
      ]),
    )
    assert.ok(productionBuckets.has('phon-images'))
    for (const bucket of previews(production).r2_buckets ?? []) {
      assert.ok(
        !productionBuckets.has(bucket.bucket_name),
        `${bucket.binding} names ${bucket.bucket_name}, a production bucket`,
      )
    }
  })

  it("holds each rate limit to production's limit, in a namespace of its own", () => {
    const production = config()
    const productionLimits = new Map(
      (production.ratelimits ?? []).map((limit) => [limit.name, limit]),
    )
    const counted = new Map<string, string>()
    for (const limit of previews(production).ratelimits ?? []) {
      const productionLimit = productionLimits.get(limit.name)
      assert.ok(productionLimit, `${limit.name} has no production limit`)
      assert.deepEqual(limit.simple, productionLimit.simple, limit.name)
      for (const other of productionLimits.values()) {
        assert.notEqual(
          limit.namespace_id,
          other.namespace_id,
          `${limit.name} counts in ${other.name}'s production namespace`,
        )
      }
      const sharer = counted.get(limit.namespace_id)
      assert.equal(sharer, undefined, `${limit.name} counts in ${sharer}'s Preview namespace`)
      counted.set(limit.namespace_id, limit.name)
    }
  })

  it('sends email only to the one test inbox on phon.chat', () => {
    for (const email of previews(config()).send_email ?? []) {
      const allowed =
        email.destination_address !== undefined
          ? [email.destination_address]
          : (email.allowed_destination_addresses ?? [])
      assert.equal(allowed.length, 1, `${email.name} may send to ${allowed.length} addresses`)
      assert.match(
        allowed[0] ?? '',
        /^[^@\s]+@phon\.chat$/,
        `${email.name} may send to ${allowed[0]}`,
      )
    }
  })

  it('keeps GIF search off, so a Preview never spends the KLIPY quota', () => {
    const vars = previews(config()).vars ?? {}
    assert.equal(readFlag(vars as unknown as Env, 'ops_gif_search'), false)
  })
})
