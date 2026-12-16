import { useSyncExternalStore } from 'react'

/**
 * The app-wide update-required state (phon#46). The Worker answers 426 to an app below the minimum
 * supported version, on any call and on the channel socket's upgrade. The first 426 sets this
 * state, and the root layout then shows the update screen in place of every other screen. Nothing
 * clears it while the app runs: only an update, which starts a new app, ends it.
 */

let required = false
const listeners = new Set<() => void>()

export function requireUpdate(): void {
  if (required) return
  required = true
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether the app must be updated, for the layout that shows the update screen by it. */
export function useUpdateRequired(): boolean {
  return useSyncExternalStore(subscribe, () => required)
}

/** Whether the app must be updated, read once. */
export function isUpdateRequired(): boolean {
  return required
}

/** Resets the update-required latch to false, for tests. */
export function resetUpdateRequiredForTests(): void {
  if (!required) return
  required = false
  for (const listener of listeners) listener()
}

/**
 * Whether a native failure's message reports a 426, for the two server paths that hand the app
 * no status, only a message:
 *
 * - the channel socket, whose failed upgrade React Native 0.88 reports as a close with the native
 *   client's message as its reason: SocketRocket's "Received bad response code from server: 426."
 *   on iOS, and OkHttp's "Expected HTTP 101 response but was '426 Upgrade Required'" on Android;
 * - an image download, which expo-file-system 58 rejects with "Unable to download a file: response
 *   has status 426" on iOS, and "response has status: 426" on Android.
 *
 * Checked in each library's source on 2026-12-05.
 */
export function reportsUpdateRequired(message: string): boolean {
  return /\b426\b/.test(message)
}

/** Sets the update-required state when a native failure's message reports a 426. */
export function noteUpdateRequiredMessage(message: string): void {
  if (reportsUpdateRequired(message)) requireUpdate()
}

/**
 * Answers a native request's result as it is, its failure included, once a failure whose message
 * reports a 426 has set the update-required state.
 */
export async function watchForUpdateRequired<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    noteUpdateRequiredMessage(String(error))
    throw error
  }
}
