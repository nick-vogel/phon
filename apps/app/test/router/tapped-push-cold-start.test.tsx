import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { member, message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { pushWaits, storeSession, tapPush } from './fakes'
import { answerSignedIn } from './signed-in'
import { startApp } from './start-app'

// A tap that starts a closed app, on a phone that has not seen the urgent setup. In its own file,
// since the stored session and the setup answer are each read once per launch (`fakes.ts`).
test('a tap that starts a closed app waits for the stored session and behind urgent setup', async () => {
  installChannelSocket()
  storeSession('stored-session')
  answerSignedIn({
    me: member({ flags: { release_push_taps: true } }),
    history: { messages: [message()], authors: [] },
  })
  await tapPush({ channelId: 'channel-1', messageId: 'message-1' })

  const app = await startApp()
  const done = await screen.findByRole('button', { name: 'Done' })
  await act(async () => {})
  expect(app.getPathname()).toBe('/urgent-setup')
  expect(pushWaits()).toBe(true)

  await fireEvent.press(done)

  await waitFor(() => expect(app.getPathname()).toBe('/channels/channel-1'))
})
