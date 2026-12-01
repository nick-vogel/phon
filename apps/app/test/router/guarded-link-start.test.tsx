import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. It links
// to Settings, not to a channel as a push notification does: the channel screen's chat library
// ships ES modules that Jest does not load here.

test('a signed-out cold start on a link to a signed-in screen opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/settings' })

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
