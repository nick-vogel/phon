import { act, screen, waitFor } from 'expo-router/testing-library'
import { Linking } from 'react-native'
import {
  doubleTapTheBubble,
  longPressTheBubble,
  openChannelShowing,
  photoFromGrace,
  tapTheLink,
  tapThePhoto,
  textFromGrace,
  thePhotoButton,
  touchDownOnTheBubble,
} from './bubble-gestures'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp` for the
// app as a whole. Jest fires each gesture as Gesture Handler's test helpers describe it, so it
// cannot observe real gesture timing: whether two taps a person makes land inside the 0.3 s window
// and count as a double tap rather than two single taps, and, on a photo, which of the photo's own
// button and the bubble's double-tap gesture takes the touch on a phone (the patch opens the bar
// either way). Nor can it feel the wait a person feels, the 0.3 s a single tap on a photo or a link
// takes before it acts, or the haptic as the bar opens. The Simulator walk on a development build
// covers them: double tap a text bubble and a photo, tap a photo and a link once, long press a
// bubble, and do the same in a channel read by oversight.

// Gesture Handler registers a gesture under its test ID only when it sees it runs under Jest,
// which it reads as `globalThis` owning a `process` property (3.3.0, `lib/module/utils.js`, the
// build the chat library loads). Under Node 26 the test environment's global answers no to every
// own-property check, so it never sees it and a test could find no gesture. This tells it the
// truth. Jest hoists it above the imports, so it is in place before Gesture Handler loads.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// The haptic the reaction bar plays as it opens, once per open. Phon installs no `expo-haptics`,
// so the chat library plays none on a phone; this stands in for it so a test can count the opens.
const mockHaptics = {
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Medium: 'medium' },
}
jest.mock('expo-haptics', () => mockHaptics, { virtual: true })

beforeEach(() => {
  mockHaptics.impactAsync.mockClear()
})

test('a long press on a text bubble opens the reaction bar and the message menu', async () => {
  await openChannelShowing(textFromGrace('Practice is at six'))
  await screen.findByText('Practice is at six')

  await longPressTheBubble()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
})

test('a double tap on a text bubble opens the reaction bar', async () => {
  await openChannelShowing(textFromGrace('Choir robes are in the closet'))
  await screen.findByText('Choir robes are in the closet')

  await doubleTapTheBubble()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
})

test('a single tap on a photo opens the photo viewer once the double-tap window has passed', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  await tapThePhoto()

  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
  expect(await screen.findByTestId('media-viewer-pager')).toBeOnTheScreen()
})

test('a double tap on a photo opens the reaction bar, and not the photo viewer', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  await tapThePhoto()
  await tapThePhoto()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  await act(async () => {
    jest.advanceTimersByTime(1000)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
})

// A second tap counts while it lands inside the window, and it may then be held a little before
// it lifts. The tap that came first waits for it to lift, and then it is a double tap.
test('a double tap on a photo whose second tap lifts after the window opens the reaction bar, and not the photo viewer', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  await tapThePhoto()
  await act(async () => {
    jest.advanceTimersByTime(220)
  })
  await touchDownOnTheBubble()
  await act(async () => {
    jest.advanceTimersByTime(110)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
  await tapThePhoto()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  await act(async () => {
    jest.advanceTimersByTime(1000)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
})

// On a phone the photo's own button and the bubble's double-tap gesture can both see the second tap
// of a double tap on a photo, and either may report it first. The bar opens once either way, and
// the photo viewer does not open after it.
test('a double tap on a photo that the bubble reports before the photo opens the reaction bar once, and not the photo viewer', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  const photo = thePhotoButton()
  await tapThePhoto(photo)
  await doubleTapTheBubble()
  await tapThePhoto(photo)

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  await act(async () => {
    jest.advanceTimersByTime(1000)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
  expect(mockHaptics.impactAsync).toHaveBeenCalledTimes(1)
})

test('a double tap on a photo that the photo reports before the bubble opens the reaction bar once', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  await tapThePhoto()
  await tapThePhoto()
  await doubleTapTheBubble()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  await act(async () => {
    jest.advanceTimersByTime(1000)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
  expect(mockHaptics.impactAsync).toHaveBeenCalledTimes(1)
})

test('a tap on a photo and then a long press opens the reaction bar, and not the photo viewer', async () => {
  await openChannelShowing(photoFromGrace())
  await screen.findByTestId('message-image')

  await tapThePhoto()
  await act(async () => {
    jest.advanceTimersByTime(220)
  })
  await touchDownOnTheBubble()
  await act(async () => {
    jest.advanceTimersByTime(110)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
  await longPressTheBubble()

  expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
  await act(async () => {
    jest.advanceTimersByTime(1000)
  })
  expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()
})

test('a single tap on a link opens it once the double-tap window has passed', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  await openChannelShowing(textFromGrace('Sign up at https://example.org/signup'))

  await tapTheLink(/example\.org\/signup/)

  expect(openURL).not.toHaveBeenCalled()
  await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://example.org/signup'))
})
