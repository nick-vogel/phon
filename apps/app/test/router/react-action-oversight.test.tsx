import { screen } from 'expo-router/testing-library'
import { elementsOfferingTheAction, openChannelShowing, textFromGrace } from './bubble-gestures'

// What these tests cannot observe (VoiceOver and TalkBack themselves) and the Simulator walk that
// covers it, in a channel read by oversight too: see `react-action.test.tsx`.

// Gesture Handler's test environment check, as `double-tap.test.tsx` explains.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// An admin reading a channel by oversight cannot react, so no message offers a screen reader the
// React action there, and the message reads as it does with reactions off. A fresh launch as that
// admin, so in its own file.

test('under oversight no message offers a screen reader a React action', async () => {
  await openChannelShowing(textFromGrace('Practice is at six'), { overseeing: true })
  await screen.findByText('Practice is at six')

  expect(elementsOfferingTheAction('react')).toEqual([])
  expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()
})
