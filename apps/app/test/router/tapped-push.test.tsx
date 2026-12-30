import type { ChannelHistory } from '@phon/api-types'
import { router } from 'expo-router'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { channelsChanged } from '../../src/api/client'
import { clearSession, saveSession } from '../../src/api/session'
import type * as Push from '../../src/push'
import { member, message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, holdServer, pushWaits, receivePush, storeOpenedPush, tapPush } from './fakes'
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

test('a tap for the channel already on screen opens no second one', async () => {
  const app = await startApp()
  await settle()
  await tapPush(MESSAGE_PUSH)
  await shows(app, '/channels/channel-1')

  await tapPush({ channelId: 'channel-1', messageId: 'message-2' })
  await waitFor(() => expect(app.getSearchParams()).toMatchObject({ messageId: 'message-2' }))

  await act(async () => router.back())
  await shows(app, '/')
})

// Android hands an app it ended in the background its first tap again when the person reopens it
// from the recent apps.
test('a tap opened before the last one is not opened again either', async () => {
  const app = await startApp()
  await tapPush(MESSAGE_PUSH, 'first')
  await shows(app, '/channels/channel-1')
  await tapPush(REPORT_PUSH, 'second')
  await shows(app, '/reports')
  await act(async () => router.dismissTo('/'))
  await shows(app, '/')

  await tapPush(MESSAGE_PUSH, 'first')
  await waitFor(() => expect(pushWaits()).toBe(false))
  expect(app.getPathname()).toBe('/')
})

test('a tap that was opened is not opened again when the phone hands it over again', async () => {
  storeOpenedPush('opened-last-launch')
  await tapPush(MESSAGE_PUSH, 'opened-last-launch')
  const app = await startApp()
  await waitFor(() => expect(pushWaits()).toBe(false))
  expect(app.getPathname()).toBe('/')

  await tapPush(MESSAGE_PUSH, 'opened-now')
  await shows(app, '/channels/channel-1')
  await act(async () => router.back())
  await shows(app, '/')
  await tapPush(MESSAGE_PUSH, 'opened-now')
  await waitFor(() => expect(pushWaits()).toBe(false))
  expect(app.getPathname()).toBe('/')
})

// A sheet is a window of its own, which on an iPhone stays over whatever opens behind it.
test.each([
  ['the reports', REPORT_PUSH, '/reports'],
  [
    'another message of the channel',
    { channelId: 'channel-1', messageId: 'message-2' },
    '/channels/channel-1',
  ],
])('a tap that opens %s closes the sheets of the channel on screen', async (_what, push, path) => {
  answerServer('GET', '/me', {
    status: 200,
    body: { ...ME, flags: { release_push_taps: true, ops_gif_search: true } },
  })
  const messages = [message({ reactions: [{ emoji: '👍', personIds: ['person-2'] }] })]
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages, authors: [] },
  })
  const app = await startApp()
  await settle()
  await tapPush(MESSAGE_PUSH)
  await shows(app, '/channels/channel-1')
  await layOutChat()
  await fireEvent(screen.getByRole('button', { name: '👍, 1 person' }), 'longPress')
  await screen.findByLabelText('Who reacted')
  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await screen.findByPlaceholderText('Search KLIPY')

  await tapPush(push)
  await waitFor(() => expect(pushWaits()).toBe(false))
  await shows(app, path)

  // A plain query finds nothing on a screen another one covers.
  const covered = { includeHiddenElements: true }
  expect(screen.queryByLabelText('Who reacted', covered)).toBeNull()
  expect(screen.queryByPlaceholderText('Search KLIPY', covered)).toBeNull()
})

test('someone made a moderator while the app runs opens the reports', async () => {
  answerServer('GET', '/me', { status: 200, body: { ...ME, canModerate: false } })
  const app = await startApp()
  await settle()
  answerServer('GET', '/me', { status: 200, body: ME })

  await tapPush(REPORT_PUSH)

  await shows(app, '/reports')
})

test('a channel the person no longer has leads to the channel list', async () => {
  const app = await startApp()
  await settle()
  await act(async () => router.push('/settings'))
  await shows(app, '/settings')

  await tapPush({ channelId: 'channel-9', messageId: 'message-1' })

  await shows(app, '/')
  expect(router.canGoBack()).toBe(false)
})

describe('phon#214: a launch by a tap for a channel the person was taken out of', () => {
  const FRESH = {
    status: 200,
    body: { channels: [{ id: 'channel-2', name: 'Fresh', kind: 'open', canPost: true }] },
  }
  const NEWEST = {
    status: 200,
    body: { channels: [{ id: 'channel-3', name: 'Newest', kind: 'open', canPost: true }] },
  }
  const OLD = { status: 200, body: CHANNELS }
  const rows = () =>
    screen
      .queryAllByRole('button', { name: / channel$/ })
      .map((row) => row.props.accessibilityLabel.split(',')[0])

  /** Starts the app by the tap. The launch's request for the list is 0, and the tap's own is 1. */
  async function startByTap(initialUrl = '/') {
    const lists = holdServer('GET', '/channels')
    await tapPush(MESSAGE_PUSH)
    const app = await startApp({ initialUrl })
    await waitFor(() => expect(lists.count).toBe(2))
    return { app, lists }
  }

  test.each([
    ['is on screen', [0, 1]],
    ['is still on its way', [1, 0]],
  ])(
    'shows the list the tap was answered with when the one from the launch %s',
    async (_when, order) => {
      const { app, lists } = await startByTap()

      for (const index of order) await lists.answer(index, index === 0 ? OLD : FRESH)

      await waitFor(() => expect(pushWaits()).toBe(false))
      expect(app.getPathname()).toBe('/')
      expect(rows()).toEqual(['Fresh'])
      expect(lists.count).toBe(2)
    },
  )

  test('keeps a list asked for after the tap was', async () => {
    const { lists } = await startByTap()
    await receivePush()
    expect(lists.count).toBe(3)
    await lists.answer(2, NEWEST)

    await lists.answer(1, FRESH)

    await waitFor(() => expect(pushWaits()).toBe(false))
    expect(rows()).toEqual(['Newest'])
  })

  test('asks for the list again when it opens for the first time after the tap', async () => {
    const { app, lists } = await startByTap('/settings')
    await lists.answer(0, OLD)

    await lists.answer(1, FRESH)

    await shows(app, '/')
    expect(lists.count).toBe(3)
    await lists.answer(2, NEWEST)
    expect(rows()).toEqual(['Newest'])
  })

  test('leaves the badge of a push that arrived over another screen', async () => {
    const app = await startApp({ initialUrl: '/' })
    await settle()
    await act(async () => router.push('/settings'))
    const lists = holdServer('GET', '/channels')
    await tapPush(MESSAGE_PUSH)
    await waitFor(() => expect(lists.count).toBe(1))
    await receivePush()
    const badge = jest.spyOn(jest.requireMock<typeof Push>('../../src/push'), 'setAppBadgeCount')

    await lists.answer(0, FRESH)

    await shows(app, '/')
    expect(badge).not.toHaveBeenCalled()
    badge.mockRestore()
  })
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

test.each(['/me', '/channels'])('the app stays as it was when %s fails', async (route) => {
  const app = await startApp({ initialUrl: '/settings' })
  await settle()
  answerServer('GET', route, { status: 500 })

  await tapPush(MESSAGE_PUSH)
  await waitFor(() => expect(pushWaits()).toBe(false))

  expect(app.getPathname()).toBe('/settings')
})

test('a tap the server does not answer keeps what the app knows of the person', async () => {
  answerServer('GET', '/me', { status: 200, body: { ...ME, canCreate: ['open'] } })
  await startApp()
  await screen.findByLabelText('New channel')
  answerServer('GET', '/me', { status: 500 })

  await tapPush(MESSAGE_PUSH)
  await waitFor(() => expect(pushWaits()).toBe(false))
  await act(async () => channelsChanged())
  await settle()

  expect(screen.getByLabelText('New channel')).toBeOnTheScreen()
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
  const app = await startApp()
  await findSignInButton()
  expect(pushWaits()).toBe(false)

  await act(async () => saveSession('next-session'))
  await settle()

  await shows(app, '/')
})

test('a tap in flight at a sign-out does not move the next person to sign in', async () => {
  const app = await startApp()
  await settle()
  const channels = holdServer('GET', '/channels')
  await tapPush(MESSAGE_PUSH)
  await settle()
  const asked = channels.count - 1

  await act(async () => clearSession())
  await act(async () => saveSession('next-session'))
  await settle()
  await channels.answer(asked, { status: 200, body: CHANNELS })
  await settle()

  expect(app.getPathname()).toBe('/')
})
