#!/bin/sh
# Run from the repo root: sh docs/reviews/phon-73/repro/stop-cancels-queued-registration.sh
#
# Proves that calling stop() on keepRegisteredForPush() while the initial registration is awaiting
# Expo's token endpoint still lets both the in-flight call send an unauthenticated POST /devices
# and the already-queued follow-up token event start a fresh Expo request and POST /devices after
# sign-out. Exits 1 on current HEAD and 0 once stop() cancels in-flight and queued work.
# Optional: PUSH_MODULE=/abs/path/to/push.ts tests a candidate patched copy without editing the tree.
set -eu

ROOT=$(git rev-parse --show-toplevel)
SCRATCH=$(mktemp -d)
cleanup() {
  rm -rf "$SCRATCH"
}
trap cleanup EXIT

PUSH_PATH="${PUSH_MODULE:-$ROOT/apps/app/src/push}"

cat > "$SCRATCH/stop-cancels.test.tsx" <<EOF
import { waitFor } from '@testing-library/react-native'
import { clearSession, saveSession } from '$ROOT/apps/app/src/api/session'
import type * as Push from '$ROOT/apps/app/src/push'

const mockNative = {
  token: 'device-1',
  calls: 0,
  listeners: new Set<(event: { devicePushToken: string }) => void>(),
  emit(token: string) {
    for (const listener of mockNative.listeners) listener({ devicePushToken: token })
  },
}

jest.mock('expo-notifications/build/PushTokenManager', () => ({
  __esModule: true,
  default: {
    addListener: (_name: string, listener: (event: { devicePushToken: string }) => void) => {
      mockNative.listeners.add(listener)
      return { remove: () => mockNative.listeners.delete(listener) }
    },
    getDevicePushTokenAsync: () => {
      mockNative.calls += 1
      const token = mockNative.token
      return new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve(token)
          setTimeout(() => mockNative.emit(token), 0)
        }, 1)
      })
    },
  },
}))

jest.mock('expo-notifications/build/ServerRegistrationModule', () => ({
  __esModule: true,
  default: {
    getInstallationIdAsync: async () => 'installation-1',
    getRegistrationInfoAsync: async () => null,
    setRegistrationInfoAsync: async () => {},
  },
}))

jest.mock('expo-notifications/build/NotificationPermissions', () => ({
  getPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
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
      expoConfig: { value: jest.requireActual('$ROOT/apps/app/app.json').expo },
    }),
  }
})

jest.mock('expo-application', () => ({
  nativeApplicationVersion: '1.4.2',
  applicationId: 'chat.phon.app',
  getIosPushNotificationServiceEnvironmentAsync: async () => 'production',
}))

test('stop() prevents in-flight and queued registrations from sending after sign-out', async () => {
  const requests: string[] = []
  let releaseExpo!: () => void
  let firstExpo = true

  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = JSON.parse(String(init?.body ?? '{}')) as { deviceToken: string; token: string }
    if (url.host === 'exp.host') {
      if (!url.pathname.endsWith('/getExpoPushToken')) return Response.json({})
      requests.push('Expo token for ' + body.deviceToken)
      if (firstExpo) {
        firstExpo = false
        await new Promise<void>((resolve) => {
          releaseExpo = resolve
        })
      }
      return Response.json({ data: { expoPushToken: 'ExponentPushToken[' + body.deviceToken + ']' } })
    }
    const auth = new Headers(init?.headers).get('Authorization')
    requests.push(init?.method + ' ' + url.pathname + ' ' + body.token + ' as ' + auth)
    return new Response(null, { status: auth ? 204 : 401 })
  }) as unknown as typeof fetch

  await saveSession('session-a')
  const push = jest.requireActual<typeof Push>('$PUSH_PATH')
  const stop = push.keepRegisteredForPush()

  await waitFor(() => expect(requests).toEqual(['Expo token for device-1']))
  await new Promise((resolve) => setTimeout(resolve, 20))

  await clearSession('session-a')
  stop()

  releaseExpo()
  await new Promise((resolve) => setTimeout(resolve, 100))

  expect(requests).toEqual(['Expo token for device-1'])
})
EOF

cat > "$SCRATCH/jest.config.js" <<EOF
const base = require('$ROOT/apps/app/jest.config.js')
module.exports = {
  ...base,
  rootDir: '$ROOT/apps/app',
  roots: ['$ROOT/apps/app', '$SCRATCH'],
  testMatch: ['$SCRATCH/stop-cancels.test.tsx'],
}
EOF

pnpm --filter @phon/app exec jest --config "$SCRATCH/jest.config.js" --verbose
