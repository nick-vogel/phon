import * as SecureStore from 'expo-secure-store'

/**
 * The last tapped notification the app was done with, kept on the phone. When Android ends the app
 * in the background and the person reopens it from the recent apps, the app starts on the tap that
 * first started it, and only the phone's storage can tell that it was opened already.
 */
export const OPENED_PUSH_STORAGE_KEY = 'phon.opened-push'

/** Whether the app was already done with this notification. A read that fails says no. */
export async function wasPushOpened(id: string): Promise<boolean> {
  return (await SecureStore.getItemAsync(OPENED_PUSH_STORAGE_KEY).catch(() => null)) === id
}

/** Records that the app is done with this notification. A write that fails costs one more opening. */
export async function markPushOpened(id: string): Promise<void> {
  await SecureStore.setItemAsync(OPENED_PUSH_STORAGE_KEY, id).catch(() => {})
}
