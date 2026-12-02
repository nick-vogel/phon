import { screen } from 'expo-router/testing-library'
import {
  doubleTapTheBubble,
  openChannelShowing,
  photoFromGrace,
  tapThePhoto,
  textFromGrace,
} from './bubble-gestures'

// What these tests cannot observe (real gesture timing, the wait a person feels, the haptic) and
// the Simulator walk that covers it, in a channel read by oversight too: see `double-tap.test.tsx`.

// Gesture Handler's test environment check, as `double-tap.test.tsx` explains.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// An admin reading a channel by oversight cannot react, so the double tap, which is the reaction
// gesture, opens nothing there: no reaction bar, and not the message menu either, which the long
// press still opens. Nor does a tap on a photo wait for a second one. A fresh launch as that
// admin, so in its own file.

test('under oversight a double tap on a text bubble opens no reaction bar', async () => {
  await openChannelShowing(textFromGrace('Practice is at six'), { overseeing: true })
  await screen.findByText('Practice is at six')

  await doubleTapTheBubble()

  expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Report' })).not.toBeOnTheScreen()
})

test('under oversight a tap on a photo opens the viewer at once, and a second opens no reaction bar', async () => {
  await openChannelShowing(photoFromGrace(), { overseeing: true })
  await screen.findByTestId('message-image')

  await tapThePhoto()
  expect(screen.getByTestId('media-viewer-pager')).toBeOnTheScreen()

  await tapThePhoto()
  expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()
})
