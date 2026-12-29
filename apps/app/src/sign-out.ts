import { finishSignOuts as finishOnServer, signOut } from './api/client'
import { bearerToken, loadSession, useSession } from './api/session'
import { registeredPushToken } from './push'
import { store, useStore } from './store'

/**
 * The sign-out under way on this phone, kept outside the screen that started it: Settings opened
 * again meanwhile still shows it, and starts no second one.
 */

/** The session being signed out, or null. A newer session is never shown as signing out. */
const signingOut = store<string | null>(null)

/** Signs out on this phone, within `SIGN_OUT_LIMIT_MS`. Does nothing while that already runs. */
export async function signOutOnThisPhone(): Promise<void> {
  const token = bearerToken()
  if (token === null || token === signingOut.get()) return
  signingOut.set(token)
  try {
    await signOut(registeredPushToken)
  } finally {
    if (signingOut.get() === token) signingOut.set(null)
  }
}

let finishing: Promise<void> | null = null

/**
 * Finishes the sign-outs that an earlier try on this phone left, once at a time. What fails stays
 * for the next call: the layout makes one at a start and one whenever the app comes to the front.
 */
export function finishSignOuts(): Promise<void> {
  finishing ??= loadSession()
    .then(() => finishOnServer(registeredPushToken))
    .catch(() => {})
    .finally(() => {
      finishing = null
    })
  return finishing
}

/** Whether the current session is being signed out, for the row that starts it. */
export function useSigningOut(): boolean {
  const { token } = useSession()
  const leaving = useStore(signingOut)
  return leaving !== null && leaving === token
}
