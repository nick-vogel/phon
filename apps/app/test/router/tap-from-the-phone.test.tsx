import { act, renderHook } from '@testing-library/react-native'
import type * as Push from '../../src/push'

// The tap as the phone hands it over, on the real `src/push` and the real expo-notifications
// JavaScript. Only the native module is a stand-in: it keeps the last tap until it is told to clear
// it, and sends an event for one that comes while the app runs.

type Listener = (response?: object) => void
const mockNative = {
  last: null as object | null,
  listeners: new Map<string, Set<Listener>>(),
  emit(name: string, response?: object) {
    for (const listener of mockNative.listeners.get(name) ?? []) listener(response)
  },
}

jest.mock('expo-notifications/build/NotificationsEmitterModule', () => ({
  __esModule: true,
  default: {
    addListener: (name: string, listener: Listener) => {
      const heard = mockNative.listeners.get(name) ?? new Set()
      mockNative.listeners.set(name, heard.add(listener))
      return { remove: () => heard.delete(listener) }
    },
    emit: (name: string) => mockNative.emit(name),
    getLastNotificationResponse: () => mockNative.last,
    clearLastNotificationResponse: () => {
      mockNative.last = null
    },
  },
}))
jest.mock('expo-notifications/build/NotificationsHandler', () => ({
  setNotificationHandler: () => {},
}))

const { useTappedPush, forgetTappedPush } = jest.requireActual<typeof Push>('../../src/push')

const tapOf = (identifier: string, data: object) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { request: { identifier, content: { data } } },
})

test('the tap that started the app, then one while it runs, each until it is forgotten', async () => {
  mockNative.last = tapOf('first', { messageId: 'message-1' })
  const { result } = await renderHook(() => useTappedPush())
  expect(result.current).toEqual({ id: 'first', data: { messageId: 'message-1' } })

  await act(async () => forgetTappedPush())
  expect(result.current).toBeNull()
  expect(mockNative.last).toBeNull()

  await act(async () =>
    mockNative.emit('onDidReceiveNotificationResponse', tapOf('second', { type: 'report' })),
  )
  expect(result.current).toEqual({ id: 'second', data: { type: 'report' } })
})
