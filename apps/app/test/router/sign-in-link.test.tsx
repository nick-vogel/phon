import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

/*
 * What this harness cannot observe: a real ASWebAuthenticationSession, the Expo development
 * client, and a release build. The Simulator walk on a development build pointed at the
 * production Worker covers them: connect the sync account, cold start, sign out, connect the
 * church (phon#7).
 */

// The layout guards `sign-in` with `!signedIn`, so with no stored session its path is open.
test('a signed-out person who opens the sign-in path sees the sign-in screen', async () => {
  await startApp({ initialUrl: '/sign-in' })

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
