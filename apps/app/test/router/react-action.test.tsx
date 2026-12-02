import { screen } from 'expo-router/testing-library'
import {
  elementsOfferingTheAction,
  longPressTheBubble,
  openChannelShowing,
  performTheAction,
  textFromGrace,
  theMessageForScreenReaders,
} from './bubble-gestures'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp` for the
// app as a whole. Jest reads the props React Native hands the platform, so it cannot observe
// VoiceOver or TalkBack themselves: that VoiceOver offers "React" in its actions rotor and TalkBack
// in its actions menu, that each reads the message as one stop, that focus moves into the reaction
// bar when it opens, and that the screen reader's own double tap and hold still reaches the
// long-press menu. The walk covers them on a development build: on Android with TalkBack on, in the
// Emulator; on iOS with Accessibility Inspector in the Simulator, since VoiceOver does not run in
// the iOS Simulator itself (React Native's accessibility docs), and with VoiceOver on a device.
// It does the same in a channel read by oversight, where the message offers no "React".

// Gesture Handler's test environment check, as `double-tap.test.tsx` explains.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// VoiceOver and TalkBack keep the double tap for themselves, so a screen reader user reacts
// through a custom action on the message instead. It opens the same bar a long press opens.

test('a message offers a screen reader a React action, which opens the reaction bar', async () => {
  await openChannelShowing(textFromGrace('Practice is at six'))
  const message = await theMessageForScreenReaders('Practice is at six')

  expect(message.props.accessibilityActions).toEqual([{ name: 'react', label: 'React' }])
  expect(elementsOfferingTheAction('react')).toEqual([message])
  await performTheAction(message, 'react')

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
})

// The long-press menu stays reachable as now: the screen reader's own double tap and hold lands a
// held touch on the message, which the bubble's long press hears. The message offers only "React",
// so activating it and holding it behave as the screen reader's defaults do.
test('with the React action on, a long press on the message still opens the bar and the menu', async () => {
  await openChannelShowing(textFromGrace('Choir robes are in the closet'))
  await theMessageForScreenReaders('Choir robes are in the closet')

  await longPressTheBubble()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
})
