import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { unstable_convertConfigBindingsToStartWorkerBindings, unstable_readConfig } from 'wrangler'
import { readFlag } from '../../src/flags.ts'

/** What these tests read of one half of the configuration. */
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

const serverRoot = join(import.meta.dirname, '..', '..')

let cachedConfig: Config | undefined

/**
 * The Worker's configuration as wrangler reads it to deploy. A Preview takes no setting from the top
 * level: `wrangler preview` deploys the `previews` block alone, so each test below reads the two
 * halves side by side. The return type is this file's own: wrangler declares its own with a type
 * from a package it bundles and does not install, so TypeScript reads that one as `any`.
 */
function config(): Config {
  if (cachedConfig === undefined) {
    cachedConfig = unstable_readConfig({ config: join(serverRoot, 'wrangler.jsonc') }) as Config
  }
  return cachedConfig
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
    const worker = config()
    assert.deepEqual(bindingNames(previews(worker)), bindingNames(worker))
  })

  it('binds a test bucket, never one of production', () => {
    const worker = config()
    const productionBuckets = new Set(
      (worker.r2_buckets ?? []).flatMap((bucket) => [
        bucket.bucket_name,
        bucket.preview_bucket_name,
      ]),
    )
    assert.ok(productionBuckets.has('phon-images'))
    for (const bucket of previews(worker).r2_buckets ?? []) {
      for (const name of [bucket.bucket_name, bucket.preview_bucket_name]) {
        if (name === undefined) continue
        assert.ok(
          !productionBuckets.has(name),
          `${bucket.binding} names ${name}, a production bucket`,
        )
      }
    }
  })

  it("holds each rate limit to production's limit", () => {
    const worker = config()
    const productionLimits = new Map((worker.ratelimits ?? []).map((limit) => [limit.name, limit]))
    for (const limit of previews(worker).ratelimits ?? []) {
      const productionLimit = productionLimits.get(limit.name)
      assert.ok(productionLimit, `${limit.name} has no production limit`)
      assert.deepEqual(limit.simple, productionLimit.simple, limit.name)
    }
  })

  it('counts each rate limit in a namespace no other limit uses', () => {
    const worker = config()
    const counted = new Map(
      (worker.ratelimits ?? []).map((limit) => [limit.namespace_id, `production's ${limit.name}`]),
    )
    for (const limit of previews(worker).ratelimits ?? []) {
      const sharer = counted.get(limit.namespace_id)
      assert.equal(sharer, undefined, `${limit.name} counts in ${sharer}'s namespace`)
      counted.set(limit.namespace_id, `the Preview's ${limit.name}`)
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
    assert.equal(readFlag(vars, 'ops_gif_search'), false)
  })
})

describe('the Preview deploy script', () => {
  /**
   * In wrangler 4.161 a new Preview starts from the account's Preview base config, set in the
   * dashboard, unless the deploy that creates it passes --ignore-base-config. A binding set there
   * would never pass through the tests above. This test reads the script only: it cannot see the
   * base config itself, a Preview deployed with `exec wrangler preview` in place of the script, or a
   * Preview created before the flag. `wrangler preview base-config secret list` and the dashboard's
   * Previews Base settings show what the base config holds.
   */
  it('creates a new Preview from wrangler.jsonc alone, never from the dashboard base config', async () => {
    const manifest = JSON.parse(await readFile(join(serverRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    const script = manifest.scripts?.preview ?? ''
    assert.match(script, /^wrangler preview\b/, 'package.json has no preview script')
    assert.ok(
      script.split(/\s+/).includes('--ignore-base-config'),
      `the preview script drops --ignore-base-config: ${script}`,
    )
  })
})
