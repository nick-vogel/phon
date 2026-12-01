import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// A signed-out start at `/`, the channel list, which the layout guards (phon#3).
test('a signed-out start opens the sign-in screen', async () => {
  await startApp()

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
