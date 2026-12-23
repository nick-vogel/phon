import { saveSession } from '../../../../apps/app/src/api/session'
import type * as Push from '../../../../apps/app/src/push'

/**
 * Repro for phon#73 adversarial finding 2:
 * An `onDevicePushToken` event arriving while initial `register()` awaits permissions is queued
 * behind the initial call; if the phone's token rotates before `getDevicePushTokenAsync()` runs,
 * the queued older event runs after the newer token was registered and registers the stale token.
 *
 * Run from the repo root:
 *   pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-73/repro/jest.config.cjs a2-early-event-stale-overwrite.test.tsx --no-cache
 */

const mockState = {
  token: 'device-1',
  calls: 0,
  listeners: new Set<(event: { devicePushToken: string }) => void>(),
  emit(token: string) {
    for (const listener of mockState.listeners) listener({ devicePushToken: token })
  },
  requestPermissionGate: null as null | (() => Promise<{ granted: boolean; canAskAgain: boolean }>),
  registrationInfo: null as string | null,
}

jest.mock('expo-notifications/build/PushTokenManager', () => ({
  __esModule: true,
  default: {
    addListener: (_name: string, listener: (event: { devicePushToken: string }) => void) => {
      mockState.listeners.add(listener)
      return { remove: () => mockState.listeners.delete(listener) }
    },
    getDevicePushTokenAsync: () => {
      mockState.calls += 1
      const token = mockState.token
      return new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve(token)
          setTimeout(() => mockState.emit(token), 0)
        }, 1)
      })
    },
  },
}))

jest.mock('expo-notifications/build/ServerRegistrationModule', () => ({
  __esModule: true,
  default: {
    getInstallationIdAsync: async () => 'installation-1',
    getRegistrationInfoAsync: async () => mockState.registrationInfo,
    setRegistrationInfoAsync: async (next: string | null) => {
      mockState.registrationInfo = next
    },
  },
}))

jest.mock('expo-notifications/build/NotificationPermissions', () => ({
  getPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
  requestPermissionsAsync: async () => {
    if (mockState.requestPermissionGate) return mockState.requestPermissionGate()
    return { granted: true, canAskAgain: true }
  },
}))

jest.mock('expo-notifications/build/NotificationsHandler', () => ({
  setNotificationHandler: () => {},
}))

jest.mock('expo-constants', () => {
  const actual = jest.requireActual<typeof import('expo-constants')>('expo-constants')
  return {
    ...actual,
    __esModule: true,
    default: Object.create(actual.default, {
      easConfig: { value: { projectId: 'b953c066-a038-4032-91bd-eaae49a7850a' } },
      expoConfig: { value: { extra: {} } },
    }),
  }
})

jest.mock('expo-application', () => ({
  nativeApplicationVersion: '1.4.2',
  applicationId: 'chat.phon.app',
  getIosPushNotificationServiceEnvironmentAsync: async () => 'production',
}))

const devicePosts: string[] = []
let expoStatuses: number[] = []

function installFetch(): void {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      deviceToken?: string
      token?: string
    }
    if (url.host === 'exp.host') {
      if (!url.pathname.endsWith('/getExpoPushToken')) return Response.json({})
      const status = expoStatuses.shift() ?? 200
      if (status !== 200) return new Response('err', { status })
      return Response.json({ data: { expoPushToken: `ExponentPushToken[${body.deviceToken}]` } })
    }
    devicePosts.push(body.token ?? '')
    return new Response(null, { status: 204 })
  }) as unknown as typeof fetch
}

function realPush(): typeof Push {
  return jest.requireActual<typeof Push>('../../../../apps/app/src/push')
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const stops: Array<() => void> = []

beforeEach(() => {
  devicePosts.length = 0
  expoStatuses = []
  mockState.token = 'device-1'
  mockState.calls = 0
  mockState.requestPermissionGate = null
  mockState.registrationInfo = null
  installFetch()
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

test('A2: an earlier token event queued before initial getDevicePushTokenAsync must not overwrite a newer rotated token', async () => {
  const permGate = deferred<{ granted: boolean; canAskAgain: boolean }>()
  mockState.requestPermissionGate = () => permGate.promise

  await saveSession('session-a')
  const push = realPush()
  stops.push(push.keepRegisteredForPush())

  await new Promise((r) => setTimeout(r, 20))
  mockState.emit('device-1')
  mockState.token = 'device-2'
  // If the follow-up event for device-2 hits a transient Expo failure, pushToken stays stuck on stale device-1.
  expoStatuses = [200, 200, 503]

  permGate.resolve({ granted: true, canAskAgain: true })
  await new Promise((r) => setTimeout(r, 150))

  expect(devicePosts).toEqual(['ExponentPushToken[device-2]'])
  await expect(push.registeredPushToken()).resolves.toBe('ExponentPushToken[device-2]')
})
