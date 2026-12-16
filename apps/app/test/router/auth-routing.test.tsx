import { router } from 'expo-router'
import { fireEvent, screen } from 'expo-router/testing-library'
import { act } from 'react'
import { alertAnswers, answerServer, openLink, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton, openSyncAccountScreen } from './steps'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// Full `phon://` cold-start URLs are covered by `test/native-intent.test.ts`.
// `reset.ts` calls `clearSession()` between tests, which leaves `session.loaded` true; a true
// unread cold-start SecureStore read is covered in `signed-out-start.test.tsx`.

const AUTH_RETURNS = [
  'phon://connect?code=test-code&state=test-state',
  'phon://sign-in?code=test-code&state=test-state',
]

test('a signed-out launch on a link to a signed-in screen opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/settings' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('a signed-out launch on the sync account return link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/connect' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('a signed-out launch on a link the app has no screen for opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/no-such-screen' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

// The email code sign-in screen only ever opens on top of the sign-in screen, so its Back leads
// there; opening directly on it would make it the stack's root, with no way back.
test('a signed-out launch on the email code sign-in link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/email-sign-in' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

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

// Seen on a phone (phon#3): a member who opened the sync account screen before signing in must land
// on the sign-in screen after signing out, not back on `/connect`.
test('a member who opened the sync account screen before signing in lands on the sign-in screen after signing out', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await openSyncAccountScreen()
  await act(async () => router.back())

  planningCenterAnswers('approve')
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  await fireEvent.press(await findSignInButton())
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

  alertAnswers('Sign out')
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))

  expect(await findSignInButton()).toBeOnTheScreen()
})
