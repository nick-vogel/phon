import * as SecureStore from 'expo-secure-store'

/**
 * The tapped notifications the app was done with, newest first, kept on the phone. When Android
 * ends the app in the background and the person reopens it from the recent apps, the app starts on
 * the tap that first started it, however many came after, and only the phone's storage can tell
 * that it was opened already.
 */
export const OPENED_PUSH_STORAGE_KEY = 'phon.opened-push'

/** 50 IDs of an iPhone stay under the 2048 bytes some iOS releases took at most. */
const KEPT = 50

async function openedPushes(): Promise<string[]> {
  try {
    const kept: unknown = JSON.parse(
      (await SecureStore.getItemAsync(OPENED_PUSH_STORAGE_KEY)) ?? '',
    )
    return Array.isArray(kept) ? kept : []
  } catch {
    return []
  }
}

/** Whether the app was already done with this notification. A read that fails says no. */
export async function wasPushOpened(id: string): Promise<boolean> {
  return (await openedPushes()).includes(id)
}

let lastWrite: Promise<void> = Promise.resolve()

/**
 * Records that the app is done with this notification. A write that fails costs one more opening.
 * Each write waits for the one before it, since it adds to what that one stored.
 */
export function markPushOpened(id: string): Promise<void> {
  lastWrite = lastWrite.then(async () => {
    const others = (await openedPushes()).filter((opened) => opened !== id)
    const kept = JSON.stringify([id, ...others].slice(0, KEPT))
    await SecureStore.setItemAsync(OPENED_PUSH_STORAGE_KEY, kept).catch(() => {})
  })
  return lastWrite
}
