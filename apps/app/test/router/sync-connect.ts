import { fireEvent, screen } from 'expo-router/testing-library'

/**
 * The line the sign-in screen shows after a sync account connect. A pattern, not the whole line: a
 * test finds the line by it to see which outcome showed, and the copy itself is held by Nick's
 * approval in phon#7, not by a test.
 */
export const SYNC_CONNECTED_LINE = /Your volunteers can sign in after the next roster sync/

/**
 * From the sign-in screen, taps the link to the sync account screen and its connect button, as an
 * administrator does. The test says beforehand how Planning Center and `POST /connect` answer.
 */
export async function connectSyncAccountFromSignIn(): Promise<void> {
  await fireEvent.press(
    await screen.findByRole('button', { name: "Connect your church's sync account" }),
  )
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect the sync account' }))
}
