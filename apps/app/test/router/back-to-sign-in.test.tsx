import { router } from 'expo-router'
import { act, fireEvent, screen } from 'expo-router/testing-library'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. The
// native stack draws its header and its Back button natively, outside what Jest renders, so this
// test goes back as that button does, with `router.back()`, and the walk covers the button itself.

const SIGN_IN = { role: 'button', name: 'Sign in with Planning Center' } as const

async function goBack(): Promise<void> {
  await act(async () => router.back())
}

test('the email code and sync account screens opened from the sign-in screen go back to it', async () => {
  answerServer('GET', '/churches', { status: 200, body: { churches: [] } })
  await startApp()

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await screen.findByRole('header', { name: 'Pick your church' })
  await goBack()
  expect(await screen.findByRole(SIGN_IN.role, { name: SIGN_IN.name })).toBeOnTheScreen()

  await fireEvent.press(screen.getByRole('button', { name: "Connect your church's sync account" }))
  await screen.findByRole('button', { name: 'Connect the sync account' })
  await goBack()
  expect(await screen.findByRole(SIGN_IN.role, { name: SIGN_IN.name })).toBeOnTheScreen()
})
