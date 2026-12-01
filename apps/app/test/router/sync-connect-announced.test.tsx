import { screen } from 'expo-router/testing-library'
import { AccessibilityInfo } from 'react-native'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can it
// hear VoiceOver: React Native's Jest preset replaces `AccessibilityInfo` with mocks, so the test
// sees what the app hands the screen reader, not whether VoiceOver speaks it over the screen change.
// The Simulator walk with VoiceOver on covers that, and the line at the largest text size.

test('the screen reader is handed the sync account success line when it appears', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/connect', { status: 204 })
  await startApp({ initialUrl: '/sign-in' })
  await screen.findByRole('button', { name: 'Sign in with Planning Center' })
  expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled()

  await connectSyncAccountFromSignIn()

  const line = await screen.findByText(SYNC_CONNECTED_LINE)
  expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(line.props.children)
})
