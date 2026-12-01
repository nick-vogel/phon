import { router } from 'expo-router'
import { fireEvent, screen } from 'expo-router/testing-library'
import { act } from 'react'
import { alertAnswers, answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// Seen on a phone (phon#3): a member whose session began after a start on the sync account screen
// signed out from Settings and landed on that screen. The sync account screen now opens only from
// the sign-in screen, so this member opened it there and came back before signing in.
test('a member who opened the sync account screen before signing in lands on the sign-in screen after signing out', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(
    await screen.findByRole('button', { name: "Connect your church's sync account" }),
  )
  await screen.findByRole('button', { name: 'Connect the sync account' })
  await act(async () => router.back())

  planningCenterAnswers('approve')
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with Planning Center' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

  alertAnswers('Sign out')
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
