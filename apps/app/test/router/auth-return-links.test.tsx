import { fireEvent, screen } from 'expo-router/testing-library'
import { openLink } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Whether a
// real auth session's return reaches the router as a link at all is one of those.

// Both Planning Center auth sessions return to the app on a link: `phon://sign-in` for a sign-in
// or a church connect, `phon://connect` for the sync account connect. The auth session reads the
// return itself, so the router never acts on either link.
test('the auth session return links leave the open screen in place', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(
    await screen.findByRole('button', { name: "Connect your church's sync account" }),
  )
  await screen.findByRole('button', { name: 'Connect the sync account' })

  await openLink('phon://connect?code=test-code&state=test-state')
  await openLink('phon://sign-in?code=test-code&state=test-state')

  expect(screen.getByRole('button', { name: 'Connect the sync account' })).toBeOnTheScreen()
})
