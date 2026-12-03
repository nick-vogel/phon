import type { ChannelHistory, ChannelList, ChannelPeople, Flags, Member } from '@phon/api-types'
import { fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { forgetMe } from '../../src/api/client'
import { answerServer, storeSession } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. It sees
// the GIF control as the accessibility tree reports it to VoiceOver and TalkBack.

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

/** The channel's WebSocket, which this test never opens: the composer does not wait on it. */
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

/** The urgent setup asks once, and the fake device keeps the answer for the file's later tests. */
let urgentSetupAnswered = false

/** Opens the Welcome channel as a member whose `GET /me` carries the given flags. */
async function openChannel(flags: Flags | undefined) {
  // The app keeps the loaded member for the session, and every test here stores the same one.
  forgetMe()
  storeSession('test-session')
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: { ...MEMBER, flags } })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  if (!urgentSetupAnswered) {
    await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
    urgentSetupAnswered = true
  }
  await fireEvent.press(await screen.findByText('Welcome'))
  // The composer is on the screen once its Send button is.
  await screen.findByRole('button', { name: 'Send' })
}

// phon#49: the server sends each flag on `GET /me`, and a missing flag is off.
test.each([
  ['the server sends no flags', undefined],
  ['the server sends no ops_gif_search', {}],
  ['the server sends ops_gif_search off', { ops_gif_search: false }],
])('the composer has no GIF control when %s', async (_label, flags) => {
  await openChannel(flags)

  expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
})

// phon#49: the flag can go off while the app holds a `GET /me` that says on. The first search
// then answers 503 turned-off, and the app takes GIF search away instead of showing an error.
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
