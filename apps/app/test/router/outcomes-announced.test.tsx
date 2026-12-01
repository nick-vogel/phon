import { fireEvent, screen } from 'expo-router/testing-library'
import { AccessibilityInfo } from 'react-native'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton, openSyncAccountScreen } from './steps'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can
// they hear VoiceOver: React Native's Jest preset replaces `AccessibilityInfo` with mocks, so they
// see what the app hands the screen reader. The Simulator walk with VoiceOver on covers the rest.

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

beforeEach(() => {
  announce.mockClear()
})

test('the screen reader is handed the sign-in screen outcome when it appears', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/auth/connect', { status: 403, body: { problem: 'not-administrator' } })
  await startApp({ initialUrl: '/sign-in' })
  await findSignInButton()

  await fireEvent.press(screen.getByRole('button', { name: 'Connect your church' }))

  const line = await screen.findByText(/Only a Planning Center administrator/)
  expect(announce).toHaveBeenCalledWith(line.props.children)
})

test('the screen reader is handed the sync account screen outcome when it appears', async () => {
  planningCenterAnswers('cancel')
  await startApp({ initialUrl: '/sign-in' })
  await openSyncAccountScreen()

  await fireEvent.press(screen.getByRole('button', { name: 'Connect the sync account' }))

  const line = await screen.findByText('Connecting was cancelled.')
  expect(announce).toHaveBeenCalledWith(line.props.children)
})
