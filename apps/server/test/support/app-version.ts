/**
 * The minimum app version for one test. The suite runs with `MIN_APP_VERSION` as wrangler.jsonc
 * sets it, which is unset; a test that needs a minimum sets it here, and setup.ts clears it after
 * each test. The test entry, test-worker.ts, and `fetchDeployed` read it.
 */

let minimum: { value: unknown } | null = null

/** Sets `MIN_APP_VERSION` to any value, as a wrangler.jsonc could, for this test. */
export function setMinimumAppVersion(value: unknown): void {
  minimum = { value }
}

export function clearMinimumAppVersion(): void {
  minimum = null
}

/** The Worker's env with this test's `MIN_APP_VERSION`, when it set one. */
export function withMinimumAppVersion(env: Env): Env {
  if (minimum === null) return env
  return { ...env, MIN_APP_VERSION: minimum.value } as unknown as Env
}
