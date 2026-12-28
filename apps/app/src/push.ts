import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { useMemo } from 'react'
import { Platform } from 'react-native'
import { registerDevice } from './api/client'
import { NOTIFICATION_PERMISSIONS } from './app-badge'
import { MESSAGES_CHANNEL, URGENT_CHANNEL, URGENT_CHANNEL_NAME } from './notification-channels'
import { phonePushToken } from './push-token'

// A push that arrives while the app is open shows as a banner and in the list, with no sound: the
// person is already looking at the phone. It sets the icon's badge to the total it carries, as it
// does in the background.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
})

/** This phone's Expo push token, kept on the device across launches. */
const pushToken = phonePushToken(SecureStore)

/**
 * This phone's Expo push token, from this launch or an earlier one, or null when it never had
 * one, so signing out can ask the server to stop alerting this phone even when this launch's
 * registration failed or is still under way.
 */
export function registeredPushToken(): Promise<string | null> {
  return pushToken.current()
}

/**
 * Registers this device for the signed-in person's alerts: makes the Android channels, asks for
 * permission for alerts, sounds and the icon's badge when it has not been answered, gets the Expo
 * push token for the device token and sends it to the server. The server decides who is alerted
 * for what. With no device token given it asks the phone for one. Answers the device token it
 * registered, or null when it registered none. Every failure is dropped: the next launch, or the
 * next token event, tries again.
 */
async function registerForPush(
  isRegistered: (deviceToken: Notifications.DevicePushToken) => boolean,
  isStopped: () => boolean,
  given?: Notifications.DevicePushToken,
): Promise<Notifications.DevicePushToken | null> {
  try {
    if (isStopped()) return null
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(MESSAGES_CHANNEL, {
        name: 'Messages',
        importance: Notifications.AndroidImportance.HIGH,
      })
      if (isStopped()) return null
      await Notifications.setNotificationChannelAsync(URGENT_CHANNEL, {
        name: URGENT_CHANNEL_NAME,
        importance: Notifications.AndroidImportance.MAX,
        bypassDnd: true,
      })
      if (isStopped()) return null
    }
    let permission = await Notifications.getPermissionsAsync()
    if (isStopped()) return null
    if (!permission.granted && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync(NOTIFICATION_PERMISSIONS)
      if (isStopped()) return null
    }
    if (!permission.granted) return null

    // Asking the phone for its token makes it send the token event too, so the event's own token
    // is passed on rather than asked for again (the library's `PushTokenListener` warns of the
    // loop).
    const devicePushToken = given ?? (await Notifications.getDevicePushTokenAsync())
    if (isStopped() || isRegistered(devicePushToken)) return null
    const token = await Notifications.getExpoPushTokenAsync({ devicePushToken })
    if (isStopped()) return null
    await pushToken.remember(token.data)
    if (isStopped()) return null
    await registerDevice(token.data)
    return isStopped() ? null : devicePushToken
  } catch {
    // Expo's servers or Phon's could not be reached; the next launch, or token event, tries again.
    return null
  }
}

/**
 * Registers this device now and again whenever its push token changes, for as long as the
 * session lasts. Answers the stop, for when the session ends. The stop keeps the token: it is the
 * phone's, and the next session's sign-out needs it.
 *
 * One registration runs at a time, in the order they were asked for, so the token kept and sent
 * last is the newest. A device token this session has already registered is not sent again: the
 * phone sends the token event after every time it is asked for the token, the library's own
 * auto-registration included. A failed registration registers nothing, so the next token event
 * tries again.
 */
export function keepRegisteredForPush(): () => void {
  let stopped = false
  const isStopped = () => stopped
  let registered: Notifications.DevicePushToken | null = null
  // The library builds the event's token and the phone's answer as objects with their keys in
  // different orders, so they are compared field by field.
  const isRegistered = (deviceToken: Notifications.DevicePushToken) =>
    registered !== null &&
    deviceToken.type === registered.type &&
    deviceToken.data === registered.data
  let queue: Promise<void> = Promise.resolve()
  const register = (given?: Notifications.DevicePushToken) => {
    if (stopped) return
    queue = queue.then(async () => {
      if (stopped) return
      const done = await registerForPush(isRegistered, isStopped, given)
      if (!stopped && done !== null) registered = done
    })
  }
  register()
  const subscription = Notifications.addPushTokenListener((deviceToken) => {
    register(deviceToken)
  })
  return () => {
    stopped = true
    subscription.remove()
  }
}

/**
 * Calls the listener whenever a push arrives while the app is open, so a screen can reload what
 * the push says changed. Answers the stop.
 */
export function subscribePushReceived(listener: () => void): () => void {
  const subscription = Notifications.addNotificationReceivedListener(() => {
    listener()
  })
  return () => {
    subscription.remove()
  }
}

/**
 * The notification the person last tapped, with the data it carries, or null with none left to open. A tap that
 * started the app is here too, soon after the first render. It stays until
 * `forgetTappedPush`, so the same tap is not opened twice.
 */
export function useTappedPush(): { id: string; data: unknown } | null {
  const request = Notifications.useLastNotificationResponse()?.notification.request
  // The same answer until the tap changes, for the effect that waits on it.
  return useMemo(
    () => (request ? { id: request.identifier, data: request.content.data } : null),
    [request],
  )
}

/** Drops the tap, once it was opened or there is nothing to open. */
export function forgetTappedPush(): void {
  Notifications.clearLastNotificationResponse()
}

/**
 * Sets the app icon's badge to the count, 0 clearing it. Answers false when the phone has no
 * badge to set: iOS without the badge permission, or an Android launcher with no badges. On
 * Android a count of 0 also dismisses every notification in the shade, so `showMentionBadge`
 * never calls it there.
 */
export function setAppBadgeCount(count: number): Promise<boolean> {
  return Notifications.setBadgeCountAsync(count)
}
