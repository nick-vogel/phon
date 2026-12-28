import type { ChannelHistory } from '@phon/api-types'
import { router } from 'expo-router'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { clearSession } from '../../src/api/session'
import { member, message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { answerServer, holdServer, pushWaits, tapPush } from './fakes'
import { CHANNELS, signIn } from './signed-in'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// Where a tap on a notification leads, on a fake of `src/push.ts`. What these tests cannot observe:
// the phone handing the app the tap, and the list scrolling to the message. An iPhone and an
// Android phone show both.

const ME = member({ canModerate: true, flags: { release_push_taps: true } })
const HISTORY: ChannelHistory = { messages: [message()], authors: [] }
const MESSAGE_PUSH = { channelId: 'channel-1', messageId: 'message-1' }
const REPORT_PUSH = { type: 'report', reportId: 'r1', channelId: 'channel-1', messageId: 'm1' }

type App = Awaited<ReturnType<typeof startApp>>
const shows = (app: App, path: string) => waitFor(() => expect(app.getPathname()).toBe(path))
const settle = () => act(async () => {})

beforeEach(async () => {
  installChannelSocket()
  await signIn({ me: ME, history: HISTORY })
  answerServer('GET', '/reports', { status: 200, body: { reports: [] } })
})

test('a tap that starts the app opens its channel once, with the channel list under it', async () => {
  await tapPush(MESSAGE_PUSH)
  const app = await startApp()

  await shows(app, '/channels/channel-1')
  expect(app.getSearchParams()).toMatchObject({ name: 'Welcome', messageId: 'message-1' })
  expect(pushWaits()).toBe(false)

  await act(async () => router.back())
  await shows(app, '/')
})

test('a tap while the app runs opens what it is about from any screen', async () => {
  const app = await startApp({ initialUrl: '/settings' })
  await settle()

  await tapPush(REPORT_PUSH)
  await shows(app, '/reports')

  await tapPush(MESSAGE_PUSH)
  await shows(app, '/channels/channel-1')
})

test('a channel the person no longer has leads to the channel list', async () => {
  const app = await startApp({ initialUrl: '/settings' })
  await settle()

  await tapPush({ channelId: 'channel-9', messageId: 'message-1' })

  await shows(app, '/')
})

test.each([
  ['the flag is off', { ...ME, flags: { release_push_taps: false } }, MESSAGE_PUSH],
  ['an older server sends no flags', { ...ME, flags: undefined }, MESSAGE_PUSH],
  ['the push is not understood', ME, { type: 'poll' }],
])('the app stays as it was when %s', async (_why, me, data) => {
  answerServer('GET', '/me', { status: 200, body: me })
  const app = await startApp({ initialUrl: '/settings' })
  await settle()

  await tapPush(data)
  await settle()

  expect(app.getPathname()).toBe('/settings')
  expect(pushWaits()).toBe(false)
})

test('an answer that comes too late moves no one', async () => {
  const app = await startApp({ initialUrl: '/settings' })
  await settle()
  const channels = holdServer('GET', '/channels')
  await tapPush(MESSAGE_PUSH)
  await act(async () => {
    jest.advanceTimersByTime(5_000)
  })

  await channels.answer(0, { status: 200, body: CHANNELS })

  expect(app.getPathname()).toBe('/settings')
  expect(pushWaits()).toBe(false)
})

test('a tap waits behind the oversight notice', async () => {
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: false } })
  answerServer('PUT', '/me/oversight-notice', { status: 204 })
  await tapPush(MESSAGE_PUSH)
  const app = await startApp()
  await shows(app, '/oversight-notice')
  await settle()
  expect(app.getPathname()).toBe('/oversight-notice')

  await fireEvent.press(screen.getByRole('button'))

  await shows(app, '/channels/channel-1')
})

test('a tap while signed out is dropped, so the next sign-in opens the channel list', async () => {
  await clearSession()
  await tapPush(MESSAGE_PUSH)
  await startApp()

  await findSignInButton()

  expect(pushWaits()).toBe(false)
})
