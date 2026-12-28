import { useSyncExternalStore } from 'react'
import { signOut } from './api/client'
import { bearerToken } from './api/session'
import { registeredPushToken } from './push'

/**
 * The sign-out under way on this phone, kept outside the screen that started it: Settings opened
 * again meanwhile still shows it, and starts no second one.
 */

/** The session being signed out, or null. A newer session is never shown as signing out. */
let signingOut: string | null = null
const listeners = new Set<() => void>()

function set(next: string | null): void {
  signingOut = next
  for (const listener of listeners) listener()
}

/** Signs out on this phone, within `SIGN_OUT_LIMIT_MS`. Does nothing while that already runs. */
export async function signOutOnThisPhone(): Promise<void> {
  const token = bearerToken()
  if (token === null || token === signingOut) return
  set(token)
  try {
    await signOut(registeredPushToken)
  } finally {
    if (signingOut === token) set(null)
  }
}

/** Whether the current session is being signed out, for the row that starts it. */
export function useSigningOut(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => signingOut !== null && signingOut === bearerToken(),
  )
}
