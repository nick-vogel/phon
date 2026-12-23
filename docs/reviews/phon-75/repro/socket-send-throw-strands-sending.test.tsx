import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer } from '../../../../apps/app/test/router/fakes'
import { startApp } from '../../../../apps/app/test/router/start-app'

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
const EMPTY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }
const BODY = 'Doors open at 8:30'

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

test('a synchronous WebSocket.send throw marks the send not sent instead of stranding it in Sending', async () => {
  installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: EMPTY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()

  const proto = (globalThis.WebSocket as unknown as { prototype: { send: (data: string) => void } })
    .prototype
  const originalSend = proto.send
  proto.send = () => {
    throw new Error('Failed to execute send on WebSocket')
  }

  let threw: unknown = null
  try {
    await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), BODY)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
    await act(async () => {
      fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
        { pointerInside: true },
        { pointerInside: true },
      ])
    })
  } catch (error) {
    threw = error
  } finally {
    proto.send = originalSend
  }
  await layOutChat()
  await act(async () => {
    jest.advanceTimersByTime(20_000)
  })
  await layOutChat()

  expect(threw).toBeNull()
  expect(screen.queryByText('Not sent')).toBeOnTheScreen()
})
