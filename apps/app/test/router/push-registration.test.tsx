import { waitFor } from '@testing-library/react-native'
import type { NotificationPermissionsRequest } from 'expo-notifications'
import type * as Session from '../../src/api/session'
import { bearerToken, clearSession, saveSession, subscribeSession } from '../../src/api/session'
import type * as Push from '../../src/push'

/**
 * Push registration on the real `src/push`, the real `src/api/client` and the real
 * expo-notifications 58.1.9 JavaScript (`getExpoPushTokenAsync`, `getDevicePushTokenAsync`,
 * `addPushTokenListener` and its own auto-registration). Only the native module is a stand-in,
 * and it does what the installed native source does: every token request resolves, then sends
 * the token event with the same token (`didRegister` in `ios/.../PushTokenModule.swift`, and
 * `getDevicePushTokenAsync` calling `onNewToken` in `android/.../PushTokenModule.kt`). A token
 * the push service rotates arrives as the event alone.
 */

/**
 * The stand-in refuses every request past this one, so a loop ends within its test instead of
 * running on into the next.
 */
const mockMostNativeCalls = 25
const mockNative = {
  token: 'device-1',
  calls: 0,
  /** The token events sent for the requests, and not for a rotation. */
  answersAnnounced: 0,
  listeners: new Set<(event: { devicePushToken: string }) => void>(),
  /** Sends the token event, as the native module does after a request or a rotation. */
  emit(token: string) {
    for (const listener of mockNative.listeners) listener({ devicePushToken: token })
  },
}
/** The library's persisted auto-registration state, kept by its native module. */
const mockRegistration = { info: null as string | null }

jest.mock('expo-notifications/build/PushTokenManager', () => ({
  __esModule: true,
  default: {
    addListener: (_name: string, listener: (event: { devicePushToken: string }) => void) => {
      mockNative.listeners.add(listener)
      return { remove: () => mockNative.listeners.delete(listener) }
    },
    getDevicePushTokenAsync: () => {
      mockNative.calls += 1
      if (mockNative.calls > mockMostNativeCalls) {
        return Promise.reject(new Error('The stand-in stopped answering'))
      }
      const token = mockNative.token
      return new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve(token)
          // A later task on the JavaScript thread, as a native event is.
          setTimeout(() => {
            mockNative.emit(token)
            mockNative.answersAnnounced += 1
          }, 0)
        }, 1)
      })
    },
  },
}))

jest.mock('expo-notifications/build/ServerRegistrationModule', () => ({
  __esModule: true,
  default: {
    getInstallationIdAsync: async () => 'installation-1',
    getRegistrationInfoAsync: async () => mockRegistration.info,
    setRegistrationInfoAsync: async (next: string | null) => {
      mockRegistration.info = next
    },
  },
}))

const mockPermission = {
  granted: true,
  asked: null as NotificationPermissionsRequest | null,
  answer: null as Promise<{ granted: boolean; canAskAgain: boolean }> | null,
}

jest.mock('expo-notifications/build/NotificationPermissions', () => ({
  getPermissionsAsync: async () => ({ granted: mockPermission.granted, canAskAgain: true }),
  requestPermissionsAsync: async (request: NotificationPermissionsRequest) => {
    mockPermission.asked = request
    return mockPermission.answer ?? { granted: true, canAskAgain: true }
  },
}))

jest.mock('expo-notifications/build/NotificationsHandler', () => ({
  setNotificationHandler: () => {},
}))

// A build embeds app.json, which carries the EAS project ID; Jest embeds nothing.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual<typeof import('expo-constants')>('expo-constants')
  return {
    ...actual,
    __esModule: true,
    default: Object.create(actual.default, {
      expoConfig: { value: jest.requireActual('../../app.json').expo },
    }),
  }
})

jest.mock('expo-application', () => ({
  nativeApplicationVersion: '1.4.2',
  applicationId: 'chat.phon.app',
  getIosPushNotificationServiceEnvironmentAsync: async () => 'production',
}))

/**
 * What the app asked for, in order: an Expo push token for a device token, and each
 * `POST /devices` with the Expo token it sent and the session it sent it as.
 */
const requests: string[] = []
/** `POST /devices` answers 503 this many more times, then 204. */
let failingRegistrations = 0
let unauthorizedRegistrations = 0
/** Device tokens whose Expo push token comes back only after a while. */
const slowExpoAnswers = new Set<string>()
const heldExpoAnswers = new Map<string, Promise<void>>()

/** Expo's token service and Phon's server. */
function installFetch(): void {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = JSON.parse(String(init?.body ?? '{}')) as { deviceToken: string; token: string }
    if (url.host === 'exp.host') {
      // The library's own device token updates for Expo's service: not the app's requests.
      if (!url.pathname.endsWith('/getExpoPushToken')) return Response.json({})
      requests.push(`Expo token for ${body.deviceToken}`)
      if (slowExpoAnswers.has(body.deviceToken)) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      await heldExpoAnswers.get(body.deviceToken)
      return Response.json({ data: { expoPushToken: `ExponentPushToken[${body.deviceToken}]` } })
    }
    const session = new Headers(init?.headers).get('Authorization')
    requests.push(`${init?.method} ${url.pathname} ${body.token} as ${session}`)
    if (unauthorizedRegistrations > 0) {
      unauthorizedRegistrations -= 1
      return new Response(null, { status: 401 })
    }
    if (failingRegistrations > 0) {
      failingRegistrations -= 1
      return new Response(null, { status: 503 })
    }
    return new Response(null, { status: 204 })
  }) as unknown as typeof fetch
}

beforeEach(() => {
  requests.length = 0
  failingRegistrations = 0
  unauthorizedRegistrations = 0
  slowExpoAnswers.clear()
  heldExpoAnswers.clear()
  mockPermission.granted = true
  mockPermission.asked = null
  mockPermission.answer = null
  mockNative.token = 'device-1'
  mockNative.calls = 0
  mockNative.answersAnnounced = 0
  installFetch()
})

function realPush(): typeof Push {
  return jest.requireActual<typeof Push>('../../src/push')
}

/** The stops of the sessions a test started, so a failed test leaves no listener behind. */
const running: Array<() => void> = []

/** Starts a session's registration, as the root layout does on sign-in. Answers the stop. */
function startSession(push: typeof Push): () => void {
  const stop = push.keepRegisteredForPush()
  running.push(stop)
  return stop
}

afterEach(() => {
  for (const stop of running.splice(0)) stop()
})

/**
 * Waits for the phone's own event for its first token. One that came after a test's rotation would
 * be a rotation back, which the app rightly registers.
 */
async function firstTokenAnnounced(): Promise<void> {
  await waitFor(() => expect(mockNative.answersAnnounced).toBe(1))
}

/**
 * Waits for the requests to reach `count`, then a while longer, so a loop shows as more. A lap of
 * the loop on the stand-in takes a few milliseconds.
 */
async function settle(count: number): Promise<void> {
  await waitFor(() => expect(requests.length).toBeGreaterThanOrEqual(count), { timeout: 3000 })
  await new Promise((resolve) => setTimeout(resolve, 200))
}

test('a phone whose push token never changes asks the phone once and is registered once', async () => {
  await saveSession('session-a')
  startSession(realPush())
  await settle(2)

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({
    nativeCalls: 1,
    requests: [
      'Expo token for device-1',
      'POST /devices ExponentPushToken[device-1] as Bearer session-a',
    ],
  })
})

test('a failed registration is tried again when the token event comes, without asking the phone again', async () => {
  failingRegistrations = 1
  await saveSession('session-a')
  startSession(realPush())
  await settle(4)

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({
    nativeCalls: 1,
    requests: [
      'Expo token for device-1',
      'POST /devices ExponentPushToken[device-1] as Bearer session-a',
      'Expo token for device-1',
      'POST /devices ExponentPushToken[device-1] as Bearer session-a',
    ],
  })
})

test('a device token the push service rotates is registered', async () => {
  await saveSession('session-a')
  const push = realPush()
  startSession(push)
  await settle(2)
  mockNative.emit('device-2')
  await settle(4)

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({
    nativeCalls: 1,
    requests: [
      'Expo token for device-1',
      'POST /devices ExponentPushToken[device-1] as Bearer session-a',
      'Expo token for device-2',
      'POST /devices ExponentPushToken[device-2] as Bearer session-a',
    ],
  })
  await expect(push.registeredPushToken()).resolves.toBe('ExponentPushToken[device-2]')
})

test('a token that rotates while the first registration is under way is registered after it, and kept', async () => {
  let answerFirst = () => {}
  heldExpoAnswers.set(
    'device-1',
    new Promise<void>((resolve) => {
      answerFirst = resolve
    }),
  )
  await saveSession('session-a')
  const push = realPush()
  startSession(push)
  await waitFor(() => expect(requests).toEqual(['Expo token for device-1']))
  await firstTokenAnnounced()
  mockNative.emit('device-2')
  answerFirst()
  await settle(4)

  expect(requests).toEqual([
    'Expo token for device-1',
    'POST /devices ExponentPushToken[device-1] as Bearer session-a',
    'Expo token for device-2',
    'POST /devices ExponentPushToken[device-2] as Bearer session-a',
  ])
  await expect(push.registeredPushToken()).resolves.toBe('ExponentPushToken[device-2]')
})

test('signing out and in as another person on the same phone registers the phone again', async () => {
  await saveSession('session-a')
  const push = realPush()
  const stopFirst = startSession(push)
  await settle(2)
  stopFirst()
  await saveSession('session-b')
  startSession(push)
  await settle(4)

  expect(requests).toEqual([
    'Expo token for device-1',
    'POST /devices ExponentPushToken[device-1] as Bearer session-a',
    'Expo token for device-1',
    'POST /devices ExponentPushToken[device-1] as Bearer session-b',
  ])
})

test('a later launch, where the library asks the phone for the token too, registers once', async () => {
  // An earlier launch turned on the library's auto-registration, so it asks the phone for the
  // token as soon as it loads. The app's own request shares that one while it is in flight
  // (`getDevicePushTokenAsync` in the library), so the phone is asked once here.
  mockRegistration.info = JSON.stringify({ isEnabled: true })
  await jest.isolateModulesAsync(async () => {
    const push = realPush()
    // Loading `expo` again puts its own `fetch` back.
    installFetch()
    await jest.requireActual<typeof Session>('../../src/api/session').saveSession('session-a')
    startSession(push)
  })
  await settle(2)

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({
    nativeCalls: 1,
    requests: [
      'Expo token for device-1',
      'POST /devices ExponentPushToken[device-1] as Bearer session-a',
    ],
  })
})

test('a session the server refuses ends, and the token event already waiting sends nothing after it', async () => {
  slowExpoAnswers.add('device-1')
  unauthorizedRegistrations = 1
  await saveSession('session-a')
  const stop = startSession(realPush())
  const unsubscribe = subscribeSession(() => {
    if (bearerToken() === null) stop()
  })
  await settle(2)
  unsubscribe()

  expect(requests).toEqual([
    'Expo token for device-1',
    'POST /devices ExponentPushToken[device-1] as Bearer session-a',
  ])
})

test("a session that ends while its registration is under way leaves the next session's token alone", async () => {
  let answerFirst = () => {}
  heldExpoAnswers.set(
    'device-1',
    new Promise<void>((resolve) => {
      answerFirst = resolve
    }),
  )
  await saveSession('session-a')
  const push = realPush()
  const stopFirst = startSession(push)
  await waitFor(() => expect(requests).toEqual(['Expo token for device-1']))
  await firstTokenAnnounced()
  stopFirst()
  await clearSession()
  mockNative.token = 'device-2'
  await saveSession('session-b')
  startSession(push)
  await settle(3)
  answerFirst()
  await settle(3)

  expect(requests).toEqual([
    'Expo token for device-1',
    'Expo token for device-2',
    'POST /devices ExponentPushToken[device-2] as Bearer session-b',
  ])
  await expect(push.registeredPushToken()).resolves.toBe('ExponentPushToken[device-2]')
})

test('a session that ends while the permission prompt is open asks the phone for no token', async () => {
  mockPermission.granted = false
  let answerPrompt = (_answer: { granted: boolean; canAskAgain: boolean }) => {}
  mockPermission.answer = new Promise((resolve) => {
    answerPrompt = resolve
  })
  await saveSession('session-a')
  const stop = startSession(realPush())
  await waitFor(() =>
    expect(mockPermission.asked).toEqual({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    }),
  )
  stop()
  await clearSession()
  answerPrompt({ granted: true, canAskAgain: true })
  await new Promise((resolve) => setTimeout(resolve, 200))

  expect({ nativeCalls: mockNative.calls, requests }).toEqual({ nativeCalls: 0, requests: [] })
})
