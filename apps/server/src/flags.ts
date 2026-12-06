import type { FlagName, Flags } from '@phon/api-types'

/**
 * The one registry of Phon's flags (phon#49). Each flag's value comes from a wrangler var in
 * wrangler.jsonc, so a flip is a commit and a deploy. The app holds no value of its own: the
 * Worker sends it each flag on `GET /me`.
 *
 * An `ops` flag is a kill switch for a feature that spends something outside Phon, such as a
 * third party's quota.
 */
interface FlagDefinition {
  kind: 'ops'
  /** The value while the var is missing or holds anything but a JSON boolean. */
  default: boolean
  /** The wrangler var that holds the value. */
  variable: keyof Env
}

export const FLAGS = {
  /** GIF search, which spends the KLIPY quota (phon#15). */
  ops_gif_search: { kind: 'ops', default: false, variable: 'FLAG_OPS_GIF_SEARCH' },
} as const satisfies Record<FlagName, FlagDefinition>

/** The flag vars readFlag reads: the Worker's `env`, or a test's copy of a configuration's vars. */
type FlagVars = Partial<Record<(typeof FLAGS)[FlagName]['variable'], unknown>>

export function readFlag(env: FlagVars, name: FlagName): boolean {
  const { default: fallback, variable } = FLAGS[name]
  const value: unknown = env[variable]
  return typeof value === 'boolean' ? value : fallback
}

/** Every flag's value, as `GET /me` sends them. */
export function readFlags(env: Env): Flags {
  return Object.fromEntries(
    (Object.keys(FLAGS) as FlagName[]).map((name) => [name, readFlag(env, name)]),
  )
}
