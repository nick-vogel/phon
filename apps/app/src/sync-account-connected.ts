import { useSyncExternalStore } from 'react'

/**
 * Whether the sign-in screen says the sync account is connected. The sync account screen sets it
 * on a connect that succeeds, then returns to the sign-in screen, which shows the line. It lives in
 * memory only: a new launch has no line.
 */

let connected = false
const listeners = new Set<() => void>()

function set(next: boolean): void {
  connected = next
  for (const listener of listeners) listener()
}

/** Has the sign-in screen say the sync account is connected. */
export function showSyncAccountConnected(): void {
  set(true)
}

/** Whether the sign-in screen shows the line. */
export function useSyncAccountConnected(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => connected,
  )
}
