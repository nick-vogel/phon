import type { ReactionPillRefs } from '@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry'
import { act, screen, waitFor } from 'expo-router/testing-library'
import type { ReactNode } from 'react'
import { Linking } from 'react-native'
import {
  doubleTapTheBubble,
  elementsOfferingTheAction,
  holdTheUiThread,
  liftFromTheBubble,
  longPressTheBubble,
  openChannelShowing,
  performTheAction,
  photoFromGrace,
  pressThePhoto,
  releaseThePhoto,
  startScrollingFromTheBubble,
  tapTheLink,
  tapThePhoto,
  textFromGrace,
  theMessageForScreenReaders,
  thePhotoButton,
  touchDownOnTheBubble,
} from './bubble-gestures'

/** Lets `ms` pass, as the time between two things a finger does. */
function wait(ms: number): Promise<void> {
  return act(async () => {
    jest.advanceTimersByTime(ms)
  })
}

/** A finger that taps the photo for `heldFor`, on an iPhone, which tells its button 300 ms late. */
async function tapThePhotoOnAnIPhone(heldFor: number): Promise<void> {
  await touchDownOnTheBubble()
  await pressThePhoto()
  await wait(heldFor)
  await liftFromTheBubble()
  await wait(300)
  await releaseThePhoto()
}

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// Real gesture timing, haptics, VoiceOver/TalkBack rotors, and reaction-flight animations are
// covered in the Simulator walk on a development build.

// The haptic the reaction bar plays as it opens, once per open. Phon installs no `expo-haptics`,
// so the chat library plays none on a phone; this stands in for it so a test can count the opens.
const mockHaptics = {
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Medium: 'medium' },
}
jest.mock('expo-haptics', () => mockHaptics, { virtual: true })

// Records every ReactionPillRefsContext value provided while passing through to the real context.
const mockProvided: ReactionPillRefs[] = []
jest.mock('@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry', () => {
  const actual = jest.requireActual<
    typeof import('@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry')
  >('@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry')
  const { createElement } = jest.requireActual<typeof import('react')>('react')
  const context = actual.ReactionPillRefsContext
  function RecordingProvider({
    value,
    children,
  }: {
    value: ReactionPillRefs | null
    children?: ReactNode
  }) {
    if (value) mockProvided.push(value)
    return createElement(context, { value }, children)
  }
  context.Provider = RecordingProvider as unknown as typeof context.Provider
  return actual
})

beforeEach(() => {
  mockHaptics.impactAsync.mockClear()
  mockProvided.length = 0
})

function registries(): ReactionPillRefs[] {
  return [...new Set(mockProvided)]
}

const REACTED = {
  ...textFromGrace('Who is bringing the coffee?'),
  reactions: [
    { emoji: '👍', personIds: ['person-2', 'person-1'] },
    { emoji: '❤️', personIds: ['person-3'] },
  ],
}

describe('double tap and long press', () => {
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

  test('a tap whose lift the iPhone held back for the double-tap window opens the photo viewer at once', async () => {
    await openChannelShowing(photoFromGrace())
    await screen.findByTestId('message-image')

    await tapThePhotoOnAnIPhone(60)
    await wait(20)

    expect(screen.getByTestId('media-viewer-pager')).toBeOnTheScreen()
  })

  test('a slow tap on a photo opens the photo viewer on an iPhone, and one held as long as a long press does not', async () => {
    await openChannelShowing(photoFromGrace())
    await screen.findByTestId('message-image')

    await tapThePhotoOnAnIPhone(450)
    await wait(1000)
    expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()

    await tapThePhotoOnAnIPhone(250)
    await wait(20)
    expect(screen.getByTestId('media-viewer-pager')).toBeOnTheScreen()
  })

  test('a tap on a photo and then a scroll that starts on the bubble does not open the photo viewer, and the next tap does', async () => {
    await openChannelShowing(photoFromGrace())
    await screen.findByTestId('message-image')

    await tapThePhoto()
    await wait(220)
    await touchDownOnTheBubble()
    await wait(50)
    await startScrollingFromTheBubble()
    await wait(1000)
    expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()

    await tapThePhotoOnAnIPhone(60)
    await wait(20)
    expect(screen.getByTestId('media-viewer-pager')).toBeOnTheScreen()
  })

  test('a tap whose lift the iPhone held back until a scroll began does not open the photo viewer, and the next tap does', async () => {
    await openChannelShowing(photoFromGrace())
    await screen.findByTestId('message-image')

    await touchDownOnTheBubble()
    await pressThePhoto()
    await wait(60)
    await liftFromTheBubble()
    await wait(220)
    await touchDownOnTheBubble()
    await wait(50)
    await startScrollingFromTheBubble()
    await releaseThePhoto()
    await wait(1000)
    expect(screen.queryByTestId('media-viewer-pager')).not.toBeOnTheScreen()

    await tapThePhotoOnAnIPhone(60)
    await wait(20)
    expect(screen.getByTestId('media-viewer-pager')).toBeOnTheScreen()
  })

  test('a single tap on a link opens it once the double-tap window has passed', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    try {
      await openChannelShowing(textFromGrace('Sign up at https://example.org/signup'))

      await tapTheLink(/example\.org\/signup/)

      expect(openURL).not.toHaveBeenCalled()
      await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://example.org/signup'))
    } finally {
      openURL.mockRestore()
    }
  })
})

describe('double tap under oversight', () => {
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
})

describe('screen-reader React action', () => {
  test('a message offers a screen reader a React action, which opens the reaction bar', async () => {
    await openChannelShowing(textFromGrace('Practice is at six'))
    const message = await theMessageForScreenReaders('Practice is at six')

    expect(message.props.accessibilityActions).toEqual([{ name: 'react', label: 'React' }])
    expect(elementsOfferingTheAction('react')).toEqual([message])
    await performTheAction(message, 'react')

    expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
  })

  test('the React action opens the reaction bar once the message has been measured', async () => {
    await openChannelShowing(textFromGrace('Bring a dish to share'))
    const message = await theMessageForScreenReaders('Bring a dish to share')
    const uiThread = holdTheUiThread()

    await performTheAction(message, 'react')
    expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()
    await uiThread.release()

    expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
  })

  test('with the React action on, a long press on the message still opens the bar and the menu', async () => {
    await openChannelShowing(textFromGrace('Choir robes are in the closet'))
    await theMessageForScreenReaders('Choir robes are in the closet')

    await longPressTheBubble()

    expect(await screen.findByRole('button', { name: '👍' })).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: 'Report' })).toBeOnTheScreen()
  })

  test('under oversight no message offers a screen reader a React action', async () => {
    await openChannelShowing(textFromGrace('Practice is at six'), { overseeing: true })
    await screen.findByText('Practice is at six')

    expect(elementsOfferingTheAction('react')).toEqual([])
    expect(screen.queryByRole('button', { name: '👍' })).not.toBeOnTheScreen()
  })
})

describe('reaction pill registry', () => {
  test("each of a message's pills registers its emoji with the bubble's pill registry", async () => {
    await openChannelShowing(REACTED)
    await screen.findByRole('button', { name: '❤️, 1 person' })

    const [registry, ...others] = registries()
    expect(others).toEqual([])
    expect([...(registry?.keys() ?? [])].sort()).toEqual(['❤️', '👍'].sort())
  })

  test("with the reaction bar open, the bubble's pill registry still holds the pills in the list", async () => {
    await openChannelShowing(REACTED)
    await screen.findByRole('button', { name: '❤️, 1 person' })

    await longPressTheBubble()
    await screen.findByRole('button', { name: 'Report' })

    const [registry, ...others] = registries()
    expect(others).toEqual([])
    expect([...(registry?.keys() ?? [])].sort()).toEqual(['❤️', '👍'].sort())
  })
})
