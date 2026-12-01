import { fireEvent, screen } from 'expo-router/testing-library'
import { answerServer, storeSession } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can
// it measure layout, so whether the field stays centred as the person types, and whether a tap
// on the disabled circle reaches nothing on a phone, are for the Simulator walk too. It sees the
// button's state as the accessibility tree reports it to VoiceOver and TalkBack.

/** The channel's WebSocket, which this test never opens: the button's state does not wait on it. */
class SocketThatNeverOpens {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  readonly readyState = SocketThatNeverOpens.CONNECTING
  onopen = null
  onmessage = null
  onclose = null
  onerror = null
  addEventListener() {}
  removeEventListener() {}
  send() {}
  close() {}
}

beforeEach(() => {
  globalThis.WebSocket = SocketThatNeverOpens as unknown as typeof WebSocket
})

// phon#5, decided 2026-11-30: always visible, disabled with nothing to send, enabled with text.
test('the Send button stays on the screen, disabled until the field holds text to send', async () => {
  storeSession('test-session')
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', {
    status: 200,
    body: {
      personId: 'p1',
      name: 'Ada Example',
      role: 'member',
      canCreate: [],
      canAssignRoles: false,
      canReadOversight: false,
      canMarkUrgent: false,
    },
  })
  answerServer('GET', '/channels', {
    status: 200,
    body: { channels: [{ id: 'c1', name: 'Welcome', kind: 'general', canPost: true }] },
  })
  answerServer('GET', '/channels/c1/messages', { status: 200, body: { messages: [], authors: [] } })
  answerServer('GET', '/channels/c1/people', { status: 200, body: { people: [] } })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByText('Welcome'))

  const send = await screen.findByRole('button', { name: 'Send' })
  expect(send).toBeDisabled()

  const field = screen.getByPlaceholderText('Type a message...')
  await fireEvent.changeText(field, 'Hello')
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()

  await fireEvent.changeText(field, '   ')
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
})
