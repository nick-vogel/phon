/**
 * Flag vars for one test. The suite runs every flag's var at its registry default
 * (vitest.config.ts); a test that needs another value turns the flag or sets its var here, and
 * setup.ts clears them after each test. The test entry, test-worker.ts, and `fetchDeployed` read
 * them.
 */

import type { FlagName, Flags } from '@phon/api-types'
import { FLAGS } from '../../src/flags.ts'

/** What `GET /me` sends as `flags` while no test turns one. */
export const DEFAULT_FLAGS: Flags = Object.fromEntries(
  Object.entries(FLAGS).map(([name, flag]) => [name, flag.default]),
)

/** Each flag's var for this test, `undefined` for a var removed from the env. */
const turned = new Map<FlagName, unknown>()

export function turnFlag(name: FlagName, on: boolean): void {
  turned.set(name, on)
}

/**
 * Sets a flag's var to any value, as a wrangler.jsonc could, or removes it with `undefined`, as
 * one that does not set it.
 */
export function setFlagVar(name: FlagName, value: unknown): void {
  turned.set(name, value)
}

export function clearTurnedFlags(): void {
  turned.clear()
}

/** The Worker's env with each turned flag's var set, or removed, for this test. */
export function withTurnedFlags(env: Env): Env {
  if (turned.size === 0) return env
  const vars: Record<string, unknown> = { ...env }
  for (const [name, value] of turned) {
    if (value === undefined) delete vars[FLAGS[name].variable]
    else vars[FLAGS[name].variable] = value
  }
  return vars as unknown as Env
}
