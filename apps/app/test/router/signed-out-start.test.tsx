import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// Fails today, so it is marked `failing` and the suite stays green: a signed-out start at `/`
// opens the sync account screen. `/` is the channel list, which the layout guards, and
// expo-router 58.0.31 then sends the start to the first unguarded screen in file order
// (`findDefaultRedirectRouteInNavigator` in `expo-router/build/layouts/GuardContext.js`), and
// `connect` sorts before `sign-in`. phon#3 fixes it, and Jest fails a `failing` test that passes,
// so the fix has to turn this back into a plain `test`. `signed-out-start-today.test.tsx` pins
// the cause, so this test cannot pass for another reason.
test.failing('a signed-out start opens the sign-in screen', async () => {
  await startApp()

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
