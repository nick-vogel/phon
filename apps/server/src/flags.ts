import type { FlagName, Flags } from '@phon/api-types'
import { type AppVersion, parseAppVersion } from './app-version.ts'

/**
 * The one registry of Phon's flags (phon#49), and beside it the minimum app version (phon#46). Each
 * value comes from a wrangler var in wrangler.jsonc, so a flip or a new minimum is a commit and a
 * deploy. The app holds no flag value of its own: the Worker sends it each flag on `GET /me`.
 *
 * An `ops` flag is a kill switch for a feature that spends something outside Phon, such as a
 * third party's quota. A `release` flag holds back a feature that is on `main` and not released yet,
 * and goes once the feature is on for everyone.
 */
interface FlagDefinition {
  kind: 'ops' | 'release'
  /** The value while the var is missing or holds anything but a JSON boolean. */
  default: boolean
  /** The wrangler var that holds the value. */
  variable: keyof Env
}

export const FLAGS = {
  /** GIF search, which spends the KLIPY quota (phon#15). */
  ops_gif_search: { kind: 'ops', default: false, variable: 'FLAG_OPS_GIF_SEARCH' },
  /** A tap on a notification opens what it is about (phon#182). */
  release_push_taps: { kind: 'release', default: false, variable: 'FLAG_RELEASE_PUSH_TAPS' },
} as const satisfies Record<FlagName, FlagDefinition>

type FlagVars = Partial<Record<(typeof FLAGS)[FlagName]['variable'], unknown>>

export function readFlag(vars: FlagVars, name: FlagName): boolean {
  const { default: fallback, variable } = FLAGS[name]
  const value: unknown = vars[variable]
  return typeof value === 'boolean' ? value : fallback
}

/** Every flag's value, as `GET /me` sends them. */
export function readFlags(env: Env): Flags {
  return Object.fromEntries(
    (Object.keys(FLAGS) as FlagName[]).map((name) => [name, readFlag(env, name)]),
  )
}

/**
 * The minimum app version (phon#46), from the `MIN_APP_VERSION` wrangler var, so raising it is a
 * commit and a deploy, as a flag flip is. Unset, or anything but a semver string, reads as no
 * minimum, so a typo never locks every app out; `test/app-version.test.ts` fails on a committed
 * value that does not parse.
 */
export function readMinimumAppVersion(env: Env): AppVersion | null {
  const value: unknown = (env as unknown as Record<string, unknown>).MIN_APP_VERSION
  return typeof value === 'string' ? parseAppVersion(value) : null
}
