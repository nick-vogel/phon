import { waitFor } from '@testing-library/react-native'
import {
  bearerToken,
  clearSession,
  saveSession,
  subscribeSession,
} from '../../../../apps/app/src/api/session'
import type * as Push from '../../../../apps/app/src/push'

/**
 * Repro for phon#73 adversarial finding 1:
 * `stop()` returned by `keepRegisteredForPush()` only calls `subscription.remove()`.
 * Queued follow-up registrations and in-flight registrations continue after `stop()`.
 *
 * Run from the repo root:
 *   pnpm --filter @phon/app exec jest --config ../../docs/reviews/phon-73/repro/jest.config.cjs a1-stop-cancels-in-flight-and-queued.test.tsx --no-cache
 */

const mockState = {
  token: 'device-1',
  calls: 0,
  listeners: new Set<(event: { devicePushToken: string }) => void>(),
  emit(token: string) {
    for (const listener of mockState.listeners) listener({ devicePushToken: token })
  },
  permission: { granted: true, canAskAgain: true },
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
  getPermissionsAsync: async () => mockState.permission,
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

interface LoggedReq {
  kind: 'expo' | 'devices'
  token: string
  auth: string | null
}

const reqs: LoggedReq[] = []
let deviceStatuses: number[] = []
let expoDelayMs = 0
const expoGates = new Map<string, () => Promise<void>>()

function installFetch(): void {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      deviceToken?: string
      token?: string
    }
    if (url.host === 'exp.host') {
      if (!url.pathname.endsWith('/getExpoPushToken')) return Response.json({})
      const dt = body.deviceToken ?? ''
      if (expoDelayMs > 0) await new Promise((r) => setTimeout(r, expoDelayMs))
      reqs.push({ kind: 'expo', token: dt, auth: null })
      const gate = expoGates.get(dt)
      if (gate) {
        expoGates.delete(dt)
        await gate()
      }
      return Response.json({ data: { expoPushToken: `ExponentPushToken[${dt}]` } })
    }
    const auth = new Headers(init?.headers).get('Authorization')
    reqs.push({ kind: 'devices', token: body.token ?? '', auth })
    return new Response(null, { status: deviceStatuses.shift() ?? 204 })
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
  reqs.length = 0
  deviceStatuses = []
  expoDelayMs = 0
  expoGates.clear()
  mockState.token = 'device-1'
  mockState.calls = 0
  mockState.permission = { granted: true, canAskAgain: true }
  mockState.requestPermissionGate = null
  mockState.registrationInfo = null
  installFetch()
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

test('A1a: 401 clears session and calls stop(), so the queued token event must not run after stop()', async () => {
  expoDelayMs = 5
  deviceStatuses = [401, 401]
  await saveSession('session-a')
  const push = realPush()
  const stop = push.keepRegisteredForPush()
  stops.push(stop)

  const unsub = subscribeSession(() => {
    if (bearerToken() === null) stop()
  })

  await new Promise((r) => setTimeout(r, 150))
  unsub()

  expect(reqs).toEqual([
    { kind: 'expo', token: 'device-1', auth: null },
    { kind: 'devices', token: 'ExponentPushToken[device-1]', auth: 'Bearer session-a' },
  ])
})

test('A1b: stopped Session A finishing after Session B must not clobber registeredPushToken or register stale token under Session B', async () => {
  const gateA = deferred()
  expoGates.set('device-1', () => gateA.promise)

  await saveSession('session-a')
  const push = realPush()
  const stopA = push.keepRegisteredForPush()
  stops.push(stopA)

  await waitFor(() => expect(reqs.length).toBe(1))
  stopA()
  await clearSession()

  mockState.token = 'device-2'
  await saveSession('session-b')
  stops.push(push.keepRegisteredForPush())

  await waitFor(() =>
    expect(
      reqs.some((r) => r.kind === 'devices' && r.token === 'ExponentPushToken[device-2]'),
    ).toBe(true),
  )

  gateA.resolve()
  await new Promise((r) => setTimeout(r, 150))

  await expect(push.registeredPushToken()).resolves.toBe('ExponentPushToken[device-2]')
  expect(reqs.filter((r) => r.kind === 'devices')).toEqual([
    { kind: 'devices', token: 'ExponentPushToken[device-2]', auth: 'Bearer session-b' },
  ])
})

test('A1c: stop() while awaiting requestPermissionsAsync must not acquire token or register after sign-out', async () => {
  mockState.permission = { granted: false, canAskAgain: true }
  const permGate = deferred<{ granted: boolean; canAskAgain: boolean }>()
  mockState.requestPermissionGate = () => permGate.promise

  await saveSession('session-a')
  const push = realPush()
  const stop = push.keepRegisteredForPush()
  stops.push(stop)

  await new Promise((r) => setTimeout(r, 30))
  stop()
  await clearSession()

  permGate.resolve({ granted: true, canAskAgain: true })
  await new Promise((r) => setTimeout(r, 150))

  expect(mockState.calls).toBe(0)
  expect(reqs).toEqual([])
})
