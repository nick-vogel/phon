/**
 * Flag values for one test. The suite runs every flag at its registry default (vitest.config.ts
 * sets each one off); a test that needs a flag on turns it here, and setup.ts clears every turned
 * flag after each test. The test entry, test-worker.ts, and `fetchDeployed` read them.
 */

import type { FlagName } from '@phon/api-types'
import { FLAGS } from '../../src/flags.ts'

const turned = new Map<FlagName, boolean>()

export function turnFlag(name: FlagName, on: boolean): void {
  turned.set(name, on)
}

export function clearTurnedFlags(): void {
  turned.clear()
}

/** The Worker's env with each turned flag's wrangler var set to the test's value. */
export function withTurnedFlags(env: Env): Env {
  if (turned.size === 0) return env
  const vars = Object.fromEntries(
    [...turned].map(([name, on]) => [FLAGS[name].variable, on] as const),
  )
  return { ...env, ...vars }
}
