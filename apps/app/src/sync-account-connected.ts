import { store, useStore } from './store'

/**
 * Whether the sign-in screen says the sync account is connected. The sync account screen sets it
 * on a connect that succeeds, then returns to the sign-in screen, which shows the line until the
 * person starts another sign-in or connect there, or one already under way ends. It lives in memory
 * only: a new launch has no line.
 */

const connected = store(false)

/** Has the sign-in screen say the sync account is connected. */
export function showSyncAccountConnected(): void {
  connected.set(true)
}

/** Takes the line away, once a sign-in or connect that follows it starts or ends. */
export function clearSyncAccountConnected(): void {
  if (connected.get()) connected.set(false)
}

/** Whether the sign-in screen shows the line. */
export function useSyncAccountConnected(): boolean {
  return useStore(connected)
}
