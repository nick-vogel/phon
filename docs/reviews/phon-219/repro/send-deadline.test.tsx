import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import { tapSend } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// The clock and socket are controlled here. Real phone suspension and radio timing are outside Jest.
test.each([false, true])(
  'reconnect by six seconds and keep the send pending for fifteen (regular ping outstanding: %s)',
  async (overlap) => {
    const listening = AppState.addEventListener as jest.Mock
    listening.mockClear()
    const socket = installChannelSocket()
    await signIn()
    await startApp({ initialUrl: '/' })
    await fireEvent.press(await screen.findByText('Welcome'))
    await screen.findByRole('button', { name: 'Send' })
    await layOutChat()
    socket.goSilent()
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms)
      })
    }
    if (overlap) {
      for (let i = 0; i < 21 && socket.pings() === 0; i++) await advance(1000)
      expect(socket.pings()).toBe(1)
      await advance(12_000)
    }
    const wokeAt = Date.now()
    await act(async () => {
      for (const state of ['background', 'active']) {
        for (const [event, listener] of listening.mock.calls) {
          if (event === 'change') listener(state)
        }
      }
    })
    expect(socket.pings()).toBe(overlap ? 2 : 1)
    await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), 'I can bring it')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
    await tapSend()
    expect(socket.sent).toHaveLength(1)
    const sentAt = Date.now()
    await layOutChat()
    await advance(6000 - (Date.now() - wokeAt))
    expect(screen.getByText('I can bring it')).toBeOnTheScreen()
    expect({
      connections: socket.upgradeHeaders.length,
      sending: screen.queryByText('Sending') !== null,
      failed: screen.queryByText('Not sent') !== null,
    }).toEqual({ connections: 2, sending: true, failed: false })
    await advance(14_900 - (Date.now() - sentAt))
    expect(screen.getByText('Sending')).toBeOnTheScreen()
    await advance(200)
    expect(screen.getByText('Not sent')).toBeOnTheScreen()
  },
)
