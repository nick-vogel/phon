import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { unstable_readConfig } from 'wrangler'
import { FLAGS } from '../../src/flags.ts'

/** The bindings of one half of the configuration that these tests read, as wrangler names them. */
interface Bindings {
  durable_objects?: { bindings: { name: string }[] }
  r2_buckets?: { binding: string; bucket_name?: string; preview_bucket_name?: string }[]
  kv_namespaces?: { binding: string }[]
  d1_databases?: { binding: string }[]
  ratelimits?: { name: string; namespace_id: string; simple: { limit: number; period: number } }[]
  send_email?: {
    name: string
    destination_address?: string
    allowed_destination_addresses?: string[]
  }[]
  services?: { binding: string }[]
  queues?: { producers?: { binding: string }[] }
  version_metadata?: { binding: string }
  vars?: Record<string, unknown>
}

type Config = Bindings & { previews?: Bindings }

/**
 * The Worker's configuration as wrangler reads it to deploy. A Preview takes no setting from the top
 * level: `npx wrangler preview` deploys the `previews` block alone, so each test below reads the two
 * halves side by side. The return type is this file's own: wrangler declares its own with a type
 * from a package it bundles and does not install, so TypeScript reads that one as `any`.
 */
function config(): Config {
  return unstable_readConfig({ config: join(import.meta.dirname, '..', '..', 'wrangler.jsonc') })
}

/** The `previews` block, which fails the test when it is missing. */
function previews(of: Config): Bindings {
  assert.ok(of.previews, 'wrangler.jsonc has no previews block')
  return of.previews
}

/**
 * The name the Worker reads from `env` for each binding of one kind, so a test can match the
 * Preview's bindings to production's. A Preview without one of production's bindings fails with
 * error 1101 when the Worker reads it.
 */
function bindingNames(of: Bindings): string[] {
  return [
    ...(of.durable_objects?.bindings ?? []).map((binding) => `durable object ${binding.name}`),
    ...(of.r2_buckets ?? []).map((bucket) => `r2 ${bucket.binding}`),
    ...(of.kv_namespaces ?? []).map((namespace) => `kv ${namespace.binding}`),
    ...(of.d1_databases ?? []).map((database) => `d1 ${database.binding}`),
    ...(of.ratelimits ?? []).map((limit) => `rate limit ${limit.name}`),
    ...(of.send_email ?? []).map((email) => `send email ${email.name}`),
    ...(of.services ?? []).map((service) => `service ${service.binding}`),
    ...(of.queues?.producers ?? []).map((queue) => `queue ${queue.binding}`),
    ...(of.version_metadata ? [`version metadata ${of.version_metadata.binding}`] : []),
  ].sort()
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
    }
  })

  it('sends email only to a test inbox on phon.chat', () => {
    for (const email of previews(config()).send_email ?? []) {
      const allowed =
        email.destination_address !== undefined
          ? [email.destination_address]
          : (email.allowed_destination_addresses ?? [])
      assert.notEqual(allowed.length, 0, `${email.name} may send to anyone`)
      for (const address of allowed) {
        assert.match(address, /^[^@\s]+@phon\.chat$/, `${email.name} may send to ${address}`)
      }
    }
  })

  it('keeps GIF search off, so a Preview never spends the KLIPY quota', () => {
    const { variable } = FLAGS.ops_gif_search
    // readFlag reads a flag as on only when its var is the JSON boolean `true`.
    assert.notEqual(previews(config()).vars?.[variable], true)
  })
})
