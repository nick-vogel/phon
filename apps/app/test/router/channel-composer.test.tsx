import type { ChannelHistory, ChannelList, ChannelPeople, Flags, Member } from '@phon/api-types'
import { fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`. Nor
// can they measure layout, so whether the composer field stays centred as the person types and
// whether a tap on the disabled Send circle reaches nothing on a phone are for the Simulator walk
// too. They observe the button's state as the accessibility tree reports it to VoiceOver and
// TalkBack.

const MEMBER: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}

const HISTORY: ChannelHistory = { messages: [], authors: [] }

const PEOPLE: ChannelPeople = { people: [] }

/** The channel's WebSocket, which composer tests never need open. */
class SocketThatNeverOpens {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  readonly readyState = SocketThatNeverOpens.CONNECTING
  onopen = null
  onmessage = null
  onclose = null
  send() {}
  close() {}
}

beforeEach(() => {
  globalThis.WebSocket = SocketThatNeverOpens as unknown as typeof WebSocket
})

async function openChannel(flags?: Flags) {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: { ...MEMBER, flags } })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
}

// phon#5: always visible, disabled with nothing to send, enabled with text.
test('the Send button stays on the screen, disabled until the field holds text to send', async () => {
  await openChannel()

  const send = screen.getByRole('button', { name: 'Send' })
  expect(send).toBeDisabled()

  const field = screen.getByPlaceholderText('Type a message...')
  await fireEvent.changeText(field, 'Hello')
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()

  await fireEvent.changeText(field, '   ')
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
})

// phon#49: the server sends each flag on `GET /me`, and a missing flag is off.
test.each([
  ['the server sends no flags', undefined],
  ['the server sends flags without ops_gif_search', {}],
  ['the server sends ops_gif_search off', { ops_gif_search: false }],
])('the composer has no GIF control when %s', async (_label, flags) => {
  await openChannel(flags)

  expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
})

// phon#49: the flag can go off while the app holds a `GET /me` that says on.
test('a search that answers turned-off closes the GIF keyboard, removes its control, and shows no error', async () => {
  await openChannel({ ops_gif_search: true })
  answerServer('GET', '/gifs', { status: 503, body: { problem: 'turned-off' } })

  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await fireEvent.changeText(await screen.findByPlaceholderText('Search KLIPY'), 'wave')

  await waitFor(() => expect(screen.queryByPlaceholderText('Search KLIPY')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
  expect(screen.queryByText('GIFs could not be loaded. Try again.')).toBeNull()
})

test('a search that answers 503 with no turned-off problem shows the error and keeps the GIF control', async () => {
  await openChannel({ ops_gif_search: true })
  answerServer('GET', '/gifs', { status: 503 })

  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await fireEvent.changeText(await screen.findByPlaceholderText('Search KLIPY'), 'wave')

  expect(await screen.findByText('GIFs could not be loaded. Try again.')).toBeOnTheScreen()
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Add a GIF' })).toBeOnTheScreen()
})
