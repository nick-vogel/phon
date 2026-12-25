import type { ChannelHistory, ChannelList, Member, Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import type { SharedValue } from 'react-native-reanimated'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { answerServer } from './fakes'
import { startApp } from './start-app'

export type HostElement = NonNullable<typeof screen.root>

/**
 * A channel showing one message from someone else, and the gestures on its bubble, for the router
 * tests of the bubble's double tap and long press.
 *
 * Gesture Handler's `isTestEnv` is mocked once in `native-modules.ts` before any test imports
 * load the gesture modules.
 */

// The chat library loads Gesture Handler's compiled build (`lib/module`), and the package's
// `jest-utils` entry loads its sources (`src`), so each would keep its own registry of gestures
// and a test could find none of the library's. These are the compiled build's test helpers.
const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')
const { State } = jest.requireActual<typeof import('react-native-gesture-handler')>(
  'react-native-gesture-handler/lib/module/State',
)
/** Gesture Handler's touch event types (3.3.0, `TouchEventType`). */
const TOUCHES_DOWN = 1
const TOUCHES_UP = 3
const TOUCHES_CANCEL = 4

// Reanimated's mock (4.7.1) gives a shared value no `modify`, which the chat library's floating
// day header calls once the message list is laid out. This adds it, as the real one behaves.
type UseSharedValue = <Value>(initial: Value) => SharedValue<Value>
const reanimated = jest.requireMock<{ useSharedValue: UseSharedValue }>('react-native-reanimated')
const mockedUseSharedValue = reanimated.useSharedValue
reanimated.useSharedValue = <Value>(initial: Value) => {
  const shared = mockedUseSharedValue(initial)
  return new Proxy(shared, {
    get(target, property) {
      if (property === 'modify') {
        return (modifier: (value: Value) => Value) => target.set(modifier(target.get()))
      }
      return Reflect.get(target, property)
    },
  })
}

// The device's file system, where the app downloads a posted image before the chat shows it
// (`src/api/images.ts`). The download lands at once, and the chat shows the file's URI.
jest.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`
    }
    create() {}
  }
  class File {
    readonly uri: string
    readonly exists = false
    constructor(directory: { uri: string }, name: string) {
      this.uri = `${directory.uri}/${name}`
    }
    static async downloadFileAsync(_url: string, destination: File) {
      return destination
    }
    async move() {}
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } }
})

// The photo viewer reads the photo's size from React Native's image loader, whose React Native
// 0.88 module answers with a promise. jest-expo's mock of it (58.0.16) still answers through a
// callback, so the viewer would throw on opening. This answers as the real one does.
const imageLoader = jest.requireActual<{ default: { getSize: jest.Mock } }>(
  'react-native/Libraries/Image/NativeImageLoaderIOS',
).default
imageLoader.getSize.mockImplementation(async () => [320, 240])

/** The channel's ID, and the person who posted the message the channel shows. */
const CHANNEL_ID = 'channel-1'
const GRACE = { personId: 'person-2', name: 'Grace Example' }

/** A text message from Grace, who is not the reader, so its menu offers Report. */
export function textFromGrace(body: string): Message {
  return {
    id: 'message-1',
    churchId: 'church-1',
    channelId: CHANNEL_ID,
    authorId: GRACE.personId,
    body,
    sentAt: '2026-12-01T09:00:00.000Z',
    mentions: [],
    image: null,
    reactions: [],
  }
}

/** A photo from Grace, with no caption. */
export function photoFromGrace(): Message {
  return { ...textFromGrace(''), image: { id: 'image-1', contentType: 'image/jpeg' } }
}

/**
 * Starts the app and opens the Welcome channel on a history of one message, as a member, or as
 * an admin reading it by oversight. Gesture test IDs find the last bubble that registered them,
 * so the channel shows one message.
 */
export async function openChannelShowing(
  message: Message,
  { overseeing = false }: { overseeing?: boolean } = {},
): Promise<void> {
  installChannelSocket()
  const me: Member = {
    personId: 'person-1',
    name: 'Ada Example',
    role: overseeing ? 'admin' : 'member',
    canCreate: [],
    canAssignRoles: false,
    canReadOversight: overseeing,
    canMarkUrgent: false,
    canManageBirthdates: false,
    canModerate: false,
  }
  const channels: ChannelList = {
    channels: [
      {
        id: CHANNEL_ID,
        name: 'Welcome',
        kind: 'open',
        canPost: !overseeing,
        ...(overseeing ? { oversight: true as const } : {}),
      },
    ],
  }
  const history: ChannelHistory = { messages: [message], authors: [GRACE] }
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: me })
  answerServer('GET', '/channels', { status: 200, body: channels })
  answerServer('GET', `/channels/${CHANNEL_ID}/messages`, { status: 200, body: history })
  answerServer('GET', `/channels/${CHANNEL_ID}/people`, { status: 200, body: { people: [] } })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await layOutTheMessageList()
}

/**
 * Gives the message list a size, as a phone's first layout does. The list draws only the rows
 * that fit its size, and Jest lays nothing out, so without this it draws none.
 */
async function layOutTheMessageList(): Promise<void> {
  const list = await waitFor(() => {
    const [found] = screen
      .getByTestId('GC_CONTENT')
      .queryAll((element) => element.type === 'RCTScrollView')
    if (found === undefined) throw new Error('The message list is not drawn yet')
    return found
  })
  await fireEvent(list, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } },
  })
}

/** Where a finger lands on the screen, in window points. */
export type WindowPoint = { absoluteX: number; absoluteY: number }

/** Where a test's finger lands unless the test names a point. */
const FINGER: WindowPoint = { absoluteX: 100, absoluteY: 200 }

/** Fires one of the shown bubble's gestures by its test ID, from touch down to the end. */
async function fireBubbleGesture(testID: string, at: WindowPoint = FINGER): Promise<void> {
  await act(async () => {
    fireGestureHandler(getByGestureTestId(testID), [at, at])
  })
}

/** A long press on the shown bubble, as the library's own gesture sees one, at `at`. */
export function longPressTheBubble(at?: WindowPoint): Promise<void> {
  return fireBubbleGesture('message-long-press', at)
}

/** A double tap on the shown bubble, as the bubble's own double-tap gesture sees one. */
export function doubleTapTheBubble(): Promise<void> {
  return fireBubbleGesture('message-double-tap')
}

/** A gesture of the shown bubble, with the handler a phone sends its native events to. */
function theGesture(testID: string) {
  return getByGestureTestId(testID) as unknown as {
    handlerTag: number
    detectorCallbacks: { jsEventHandler?: (event: object) => void }
  }
}

/** Sends the bubble's double-tap gesture one touch event about its one finger. */
function sendTouch(eventType: number, fingersLeft: number): void {
  const { handlerTag, detectorCallbacks } = theGesture('message-double-tap')
  const touch = { id: 0, x: 10, y: 10, absoluteX: 100, absoluteY: 200 }
  detectorCallbacks.jsEventHandler?.({
    handlerTag,
    state: State.BEGAN,
    eventType,
    numberOfTouches: fingersLeft,
    allTouches: fingersLeft === 0 ? [] : [touch],
    changedTouches: [touch],
    pointerType: 0,
  })
}

/**
 * A finger touching down on the shown bubble, as the bubble's double-tap gesture sees the touch
 * go down. A phone sends it the moment the finger lands, before it knows what the touch becomes.
 * Gesture Handler's test helpers fire state changes only, so this sends the touch event itself.
 */
export function touchDownOnTheBubble(): Promise<void> {
  return act(async () => sendTouch(TOUCHES_DOWN, 1))
}

/**
 * The finger on the shown bubble lifting, as the bubble's double-tap gesture sees it. A phone sends
 * it the moment the finger lifts. An iPhone holds the lift back from a button inside the bubble
 * until the double tap can no longer happen, so there the button's press comes later than this.
 */
export function liftFromTheBubble(): Promise<void> {
  return act(async () => sendTouch(TOUCHES_UP, 0))
}

/**
 * The finger on the shown bubble starting to scroll the message list: the list takes the touch
 * over, so the bubble's double-tap gesture ends as cancelled.
 */
export function startScrollingFromTheBubble(): Promise<void> {
  return act(async () => {
    const { handlerTag, detectorCallbacks } = theGesture('message-double-tap')
    detectorCallbacks.jsEventHandler?.({
      handlerTag,
      oldState: State.BEGAN,
      state: State.CANCELLED,
      handlerData: { x: 10, y: -30, absoluteX: 100, absoluteY: 160, numberOfPointers: 0 },
    })
    sendTouch(TOUCHES_CANCEL, 0)
  })
}

/** The photo's button in the shown bubble, the one a finger on the photo presses. */
export type PhotoButton = ReturnType<typeof getByGestureTestId>

/**
 * The button of the photo the screen shows last. Once the reaction bar is open, that is the
 * bar's lifted copy of the bubble, so a test that taps the bubble's own photo after the bar opens
 * takes the button before it does.
 */
export function thePhotoButton(): PhotoButton {
  return getByGestureTestId('message-image-touchable')
}

/**
 * A tap on the photo in the shown bubble: its button's touch goes down and comes up inside it.
 * A phone sends this the moment the finger lifts, and a second tap is a second one.
 */
export function tapThePhoto(button: PhotoButton = thePhotoButton()): Promise<void> {
  return act(async () => {
    fireGestureHandler(button, [{ pointerInside: true }, { pointerInside: true }])
  })
}

/** A finger landing on the photo's button in the shown bubble, as the button itself sees it. */
export function pressThePhoto(): Promise<void> {
  return sendThePhotoButton({ oldState: State.UNDETERMINED, state: State.BEGAN })
}

/** The photo's button being told that the finger lifted inside it, which presses it. */
export function releaseThePhoto(): Promise<void> {
  return sendThePhotoButton({ oldState: State.BEGAN, state: State.END })
}

function sendThePhotoButton(change: { oldState: number; state: number }): Promise<void> {
  return act(async () => {
    const { handlerTag, detectorCallbacks } = theGesture('message-image-touchable')
    const handlerData = { pointerInside: true, numberOfPointers: 1 }
    detectorCallbacks.jsEventHandler?.({ handlerTag, ...change, handlerData })
  })
}

/**
 * A tap on the link that reads `text` in the shown bubble. The message list takes touches only
 * once it has measured the rows it drew, a layout pass Jest never runs, so a test's press would
 * stop at the list. A phone's tap reaches the link's own press handler, which this calls.
 */
export async function tapTheLink(text: RegExp): Promise<void> {
  const link = await screen.findByText(text)
  await act(async () => {
    link.props.onPress()
  })
}

/**
 * The element a screen reader focuses for the message whose text reads `text`: the nearest host
 * element around the text that is `accessible`, which VoiceOver and TalkBack read as one stop.
 * Fails when no such element wraps the text.
 */
export async function theMessageForScreenReaders(text: string): Promise<HostElement> {
  let element: HostElement | null = (await screen.findByText(text)).parent
  while (element !== null) {
    if (typeof element.type === 'string' && element.props.accessible === true) return element
    element = element.parent
  }
  throw new Error(`No element a screen reader focuses wraps the message "${text}"`)
}

/** Every host element in the screen that offers a screen reader the action named `name`. */
export function elementsOfferingTheAction(name: string): HostElement[] {
  return screen.container.queryAll(
    (element) =>
      typeof element.type === 'string' &&
      Array.isArray(element.props.accessibilityActions) &&
      element.props.accessibilityActions.some((action: { name: string }) => action.name === name),
  )
}

/**
 * Holds every worklet sent to the UI thread until `release` runs them, as a phone runs them on the
 * UI thread after the JS call that sent them has returned. Reanimated's mock runs them at once, so
 * without this a test cannot see JS act before a measurement on the UI thread has come back.
 * `release` runs the held worklets, and the ones they send, and stops holding.
 */
export function holdTheUiThread(): { release: () => Promise<void> } {
  type RunOnUI = <Args extends unknown[]>(
    worklet: (...args: Args) => void,
  ) => (...args: Args) => void
  const reanimated = jest.requireMock<{ runOnUI: RunOnUI }>('react-native-reanimated')
  const runOnUI = reanimated.runOnUI
  const held: (() => void)[] = []
  reanimated.runOnUI =
    (worklet) =>
    (...args) => {
      held.push(() => worklet(...args))
    }
  return {
    release: () =>
      act(async () => {
        reanimated.runOnUI = runOnUI
        for (const worklet of held.splice(0)) worklet()
      }),
  }
}

/**
 * A screen reader's custom action on `element`, the one VoiceOver's actions rotor and TalkBack's
 * actions menu offer. The message list takes touches only once it has measured its rows, which
 * Jest never does, so this calls the element's own handler, as a screen reader's action reaches it.
 */
export async function performTheAction(element: HostElement, actionName: string): Promise<void> {
  await act(async () => {
    element.props.onAccessibilityAction({ nativeEvent: { actionName } })
  })
}
