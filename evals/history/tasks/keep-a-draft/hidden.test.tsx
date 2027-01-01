import { router } from 'expo-router'
import { act, fireEvent, screen } from 'expo-router/testing-library'
import { clearSession } from '../../src/api/session'
import { member } from '../fixtures'
import { tapSend } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { MEMBER, signIn } from './signed-in'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

const field = () => screen.getByPlaceholderText('Type a message...')
const open = async () => {
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
}
const start = async (me = MEMBER) => {
  installChannelSocket()
  await signIn({ me })
  await startApp({ initialUrl: '/' })
  await open()
}
const leave = async () => {
  await act(async () => router.back())
  await screen.findByText('Welcome')
}

test('eval: the text is there on coming back', async () => {
  await start()
  await fireEvent.changeText(field(), 'Half a thought')
  await leave()
  await open()

  expect(field().props.value).toBe('Half a thought')
})

test('eval: text that was sent is gone on coming back', async () => {
  await start()
  await fireEvent.changeText(field(), 'A whole thought')
  await tapSend()
  await leave()
  await open()

  expect(field().props.value ?? '').toBe('')
})

test('eval: the next person on the phone does not see it', async () => {
  await start()
  await fireEvent.changeText(field(), 'Half a private thought')
  await leave()
  await act(async () => clearSession())
  await findSignInButton()
  await screen.unmount()
  await start(member({ personId: 'person-2', name: 'Bea Example' }))

  expect(field().props.value ?? '').toBe('')
})
