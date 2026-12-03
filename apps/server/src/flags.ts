import type { FlagName, Flags } from '@phon/api-types'

/**
 * The one registry of Phon's flags (phon#49). Each flag's value comes from a wrangler var, set per
 * environment in wrangler.jsonc. The app holds no value of its own: the Worker sends it each flag
 * on `GET /me`.
 *
 * An `ops` flag is a kill switch for a feature that spends something outside Phon, such as a
 * third party's quota.
 */
interface FlagDefinition {
  kind: 'ops'
  /** The value when the var is missing or holds anything but an on or an off. */
  default: boolean
  /** The wrangler var that holds the value. */
  variable: string
}

export const FLAGS = {
  /** GIF search, which spends the KLIPY quota (phon#15). */
  ops_gif_search: { kind: 'ops', default: false, variable: 'FLAG_OPS_GIF_SEARCH' },
} as const satisfies Record<FlagName, FlagDefinition>

/**
 * A flag's value from the env. A var holds a JSON boolean from wrangler.jsonc, or a string when
 * set as a plain-text variable in the Cloudflare dashboard, so `"true"` and `"false"` count too.
 */
export function readFlag(env: Env, name: FlagName): boolean {
  const { default: fallback, variable } = FLAGS[name]
  const value: unknown = (env as unknown as Record<string, unknown>)[variable]
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return fallback
}

/** Every flag's value, as `GET /me` sends them. */
export function readFlags(env: Env): Flags {
  return Object.fromEntries(
    (Object.keys(FLAGS) as FlagName[]).map((name) => [name, readFlag(env, name)]),
  )
}
