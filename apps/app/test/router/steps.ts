import { fireEvent, screen } from 'expo-router/testing-library'

/** The sign-in screen's first button, which shows only on the sign-in screen. */
export const SIGN_IN_BUTTON = { name: 'Sign in with Planning Center' } as const

/** Waits for the sign-in screen and answers its first button. */
export function findSignInButton() {
  return screen.findByRole('button', SIGN_IN_BUTTON)
}

/** From the sign-in screen, opens the sync account screen and waits for it. */
export async function openSyncAccountScreen(): Promise<void> {
  await fireEvent.press(
    await screen.findByRole('button', { name: "Connect your church's sync account" }),
  )
  await screen.findByRole('button', { name: 'Connect the sync account' })
}
