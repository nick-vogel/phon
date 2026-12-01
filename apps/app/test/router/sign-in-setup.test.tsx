import { fireEvent, screen } from 'expo-router/testing-library'
import { answerServer, planningCenterAnswers } from './fakes'
import { readingOrder } from './reading-order'
import { startApp } from './start-app'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp`. They
// start at the sign-in path, so they hold whichever screen a signed-out start at `/` opens (phon#3).

const SETUP_NOTE = 'Setting up Phon for your church? A Planning Center administrator starts here.'

test('before any sign-in, the sign-in screen ends with the setup note, then "Connect your church", then the sync account', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await screen.findByRole('button', { name: 'Sign in with Planning Center' })

  expect(readingOrder().slice(-4)).toEqual([
    'Sign in with an email code',
    SETUP_NOTE,
    'Connect your church',
    "Connect your church's sync account",
  ])
})

// Jest lays nothing out, so this cannot see the largest Dynamic Type size itself. It holds the
// rule the screen's styles rest on: what scrolls is never cut off, and a text with no line limit
// grows with the size. A pass at the largest size in the Simulator covers the real layout.
test('the setup note and buttons scroll with the sign-in screen and grow with the text size', async () => {
  await startApp({ initialUrl: '/sign-in' })
  const note = await screen.findByText(SETUP_NOTE)
  const setup = [
    note,
    screen.getByRole('button', { name: 'Connect your church' }),
    screen.getByRole('button', { name: "Connect your church's sync account" }),
  ]

  for (const element of setup) expect(insideScrollView(element)).toBe(true)
  expect(note.props.numberOfLines).toBeUndefined()
  expect(note.props.allowFontScaling).not.toBe(false)
})

test('a church connect by a person who is not a Planning Center administrator says only an administrator can connect it', async () => {
  answerServer('POST', '/auth/connect', { status: 403, body: { problem: 'not-administrator' } })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))

  expect(
    await screen.findByText(
      'Only a Planning Center administrator of your church can connect it to Phon.',
    ),
  ).toBeOnTheScreen()
})

test('a church connect for a church that already has an admin says to ask one of its admins', async () => {
  answerServer('POST', '/auth/connect', { status: 409, body: { problem: 'already-connected' } })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))

  expect(
    await screen.findByText(
      'Your church is already connected to Phon. Ask one of its admins to add you.',
    ),
  ).toBeOnTheScreen()
})

function insideScrollView(element: NonNullable<typeof screen.root>): boolean {
  for (let at = element.parent; at !== null; at = at.parent) {
    if (at.type === 'RCTScrollView') return true
  }
  return false
}
