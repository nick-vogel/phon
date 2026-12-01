import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

/*
 * What this harness cannot observe: a real ASWebAuthenticationSession, the Expo development
 * client (which can replay the link it was opened with on a cold start), and a release build.
 * The Simulator walk on a development build pointed at the production Worker covers them:
 * connect the sync account, cold start, sign out, connect the church (phon#7).
 */

// Fails today, so it is marked `failing` and the suite stays green: a signed-out start at `/`
// opens the sync account screen. `/` is the channel list, which the layout guards, and
// expo-router 58.0.31 then sends the start to the first unguarded screen in file order
// (`findDefaultRedirectRouteInNavigator` in `expo-router/build/layouts/GuardContext.js`), and
// `connect` sorts before `sign-in`. phon#3 fixes it, and Jest fails a `failing` test that passes,
// so the fix has to turn this back into a plain `test`.
test.failing('a signed-out start opens the sign-in screen', async () => {
  await startApp()

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
