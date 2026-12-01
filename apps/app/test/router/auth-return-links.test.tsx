import { fireEvent, screen } from 'expo-router/testing-library'
import { answerServer, openLink } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Whether a
// real auth session's return reaches the router as a link at all is one of those.

// Both Planning Center auth sessions return to the app on a link: `phon://sign-in` for a sign-in
// or a church connect, `phon://connect` for the sync account connect. The auth session reads the
// return itself, so the router never acts on either link, on any screen.
const AUTH_RETURNS = [
  'phon://connect?code=test-code&state=test-state',
  'phon://sign-in?code=test-code&state=test-state',
]

test('the auth session return links leave the sign-in screen in place', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await findSignInButton()

  for (const link of AUTH_RETURNS) {
    await openLink(link)
    expect(await findSignInButton()).toBeOnTheScreen()
    expect(screen.queryByRole('button', { name: 'Connect the sync account' })).toBeNull()
  }
})

test('the auth session return links leave the email code sign-in screen in place', async () => {
  answerServer('GET', '/churches', { status: 200, body: { churches: [] } })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await screen.findByRole('header', { name: 'Pick your church' })

  for (const link of AUTH_RETURNS) {
    await openLink(link)
    expect(await screen.findByRole('header', { name: 'Pick your church' })).toBeOnTheScreen()
  }
})
