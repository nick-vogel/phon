import { fireEvent, screen } from 'expo-router/testing-library'
import { installChannelSocket } from './channel-socket'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. The refused
// upgrade's reason is SocketRocket's on iOS (`src/update-required.ts` names both platforms'); the
// Simulator demo of phon#46 shows the real one against a local Worker that refuses the app. Kept in
// its own file so `update-required.ts` keeps its production one-way latch with no reset hook.

test('a 426 refusing the channel socket shows the update screen in place of the channel', async () => {
  const socket = installChannelSocket()
  await signIn()
  await startApp({ initialUrl: '/' })

  socket.refuseUpgrades('Received bad response code from server: 426.')
  await fireEvent.press(await screen.findByText('Welcome'))

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeOnTheScreen()
})
