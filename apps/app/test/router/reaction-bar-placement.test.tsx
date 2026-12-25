import { act, screen } from 'expo-router/testing-library'
import { useState } from 'react'
import { DeviceEventEmitter, Dimensions, StyleSheet } from 'react-native'
import type * as Reanimated from 'react-native-reanimated'
import type { HostElement } from './bubble-gestures'
import { longPressTheBubble, openChannelShowing, textFromGrace } from './bubble-gestures'

// What these tests cannot observe, and the Simulator walk that covers it: Jest reads the positions
// the overlay hands its views, in window points, from a bubble frame the test makes up, so it
// cannot see the bar drawn, its tail, or how it looks against a real header and real rows. The
// walk long presses a one-line bubble in a channel and sees the bar sit just above it.

/** The reaction bar's pill, 48 points tall (the chat library's `BAR_HEIGHT`, 7.2.0). */
const BAR_HEIGHT = 48

/** One action in the menu card, 48 points tall (the chat library's `ROW_HEIGHT`, 7.2.0). */
const CARD_ROW_HEIGHT = 48

/** How long the lifted bubble waits before it measures the message again (`LiftedBubble`, 7.2.0). */
const KEYBOARD_SETTLE_MS = 350

/** How far from the bubble the bar may sit and still read as next to it, in points. */
const NEXT_TO = 32

/** A one-line bubble's frame in the window, as the library measures it on the UI thread. */
type Frame = { pageX: number; pageY: number; width: number; height: number }

// Reanimated's mock measures every view as an empty frame at the window's corner. The bubble the
// long press measures answers with `frame` instead, as a phone's UI thread answers.
const reanimated = jest.requireMock<typeof Reanimated>('react-native-reanimated')
const measure = reanimated.measure
function measureTheBubbleAs(frame: Frame): void {
  ;(reanimated as { measure: unknown }).measure = () => ({ x: 0, y: 0, ...frame })
}

/**
 * The same, for a message that goes on under its bubble: the bubble's own view answers with
 * `bubble`, and the view around the whole message with `message`.
 */
function measureTheMessageAs({ bubble, message }: { bubble: Frame; message: Frame }): void {
  const isTheBubble = (view: { props?: { accessibilityActions?: { name: string }[] } } | null) =>
    view?.props?.accessibilityActions?.some(({ name }) => name === 'react') === true
  ;(reanimated as { measure: unknown }).measure = (ref: { current: never }) => {
    return { x: 0, y: 0, ...(isTheBubble(ref.current) ? bubble : message) }
  }
}
afterEach(() => {
  ;(reanimated as { measure: unknown }).measure = measure
})

// Reanimated's mock ends every timed animation the moment it starts. Until the test ends, this
// stops each new one part of the way there instead, so a test sees what a phone draws then: 0 is
// its first frame, where the value has not left its start yet. The mock's `set` calls a function
// with the value it holds.
const withTiming = reanimated.withTiming
function stopGlidesAt(part: number): void {
  ;(reanimated as { withTiming: unknown }).withTiming = (to: number) => (from: number) =>
    from + (to - from) * part
}
afterEach(() => {
  ;(reanimated as { withTiming: unknown }).withTiming = withTiming
})

// Reanimated's mock (4.7.1) works an animated style out once, at render, so a shared value set
// after the render never reaches the view; a phone's UI thread applies it at once. This style works
// itself out each time it is read, so a test sees the popup's glide after the message.
type StyleUpdater = () => Record<string, unknown>
;(reanimated as { useAnimatedStyle: unknown }).useAnimatedStyle = (updater: StyleUpdater) =>
  new Proxy(
    {},
    {
      get: (_, key) => updater()[key as string],
      has: (_, key) => key in updater(),
      ownKeys: () => Reflect.ownKeys(updater()),
      getOwnPropertyDescriptor: (_, key) => ({
        value: updater()[key as string],
        enumerable: true,
        configurable: true,
      }),
    },
  )

// Reanimated's mock (4.7.1) makes a new shared value on every render, so the next render forgets a
// value a press set; a phone keeps each one for the component's life.
const makeSharedValue = reanimated.useSharedValue
;(reanimated as { useSharedValue: unknown }).useSharedValue = (init: unknown) =>
  useState(() => makeSharedValue(init))[0]

/**
 * Presses a button in the popup. On a phone the popup's `Modal` is its own window, but Jest draws
 * it inside the lifted message's hidden row, whose `pointerEvents` of `none` stops
 * `fireEvent.press`, so this calls the button's click handler itself.
 */
function pressInThePopup(button: HostElement): Promise<void> {
  return act(async () => {
    button.props.onClick({ nativeEvent: {} })
  })
}

/**
 * The `top` of the nearest element around `element` that the overlay places by its top-left
 * corner, in window points, plus the `translateY` of each layer around it: the bar's pill around a
 * reaction, the card around an action. The views inside them pin to their parent's far side, and
 * the layers around them fill the window and glide the popup after the message.
 */
function placedTop(element: HostElement): number {
  return placedFrame(element).top
}

function placedFrame(element: HostElement): { top: number; height: number } {
  let current: HostElement | null = element
  while (current !== null) {
    const style = StyleSheet.flatten(current.props.style)
    const isPlaced = typeof style?.left === 'number' && style.right === undefined
    if (isPlaced && typeof style.top === 'number') {
      const height = typeof style.height === 'number' ? style.height : 0
      return { top: style.top + movedBy(current), height }
    }
    current = current.parent
  }
  throw new Error('Nothing around the element is placed')
}

function movedBy(layer: HostElement | null): number {
  return layer === null ? 0 : ownGlide(layer) + movedBy(layer.parent)
}

/** The `translateY` of one layer. */
function ownGlide(layer: HostElement): number {
  const { transform } = StyleSheet.flatten(layer.props.style) ?? {}
  const steps: object[] = Array.isArray(transform) ? transform : []
  return steps.reduce<number>(
    (sum, step) =>
      'translateY' in step && typeof step.translateY === 'number' ? sum + step.translateY : sum,
    0,
  )
}

/**
 * Where the overlay draws `element`, in window points: the `left` and `top` of each view it places
 * around the element, added up, with any glide of those views, and the innermost one's width. Null
 * for an element in the list.
 */
function whereTheOverlayDraws(
  element: HostElement,
): { left: number; top: number; width: unknown } | null {
  let [left, top] = [0, 0]
  let width: unknown
  for (let view = element.parent; view !== null; view = view.parent) {
    if (view.type === 'Modal') return { left, top, width }
    const style = StyleSheet.flatten(view.props.style)
    if (typeof style?.left !== 'number' || typeof style.top !== 'number') continue
    left += style.left
    top += style.top + ownGlide(view)
    width ??= style.width
  }
  return null
}

/** Where the overlay draws the lifted copy of the message that reads `text`, in window points. */
function liftedMessageTop(text: string): number | undefined {
  return screen
    .getAllByText(text, { includeHiddenElements: true })
    .map((copy) => whereTheOverlayDraws(copy))
    .find((frame) => frame !== null)?.top
}

// The overlay used to put its top at the finger and the bar 54 points under that, so on a
// one-line bubble the bar opened 40 points below the message, over the next ones. The bar sits
// just above the bubble, and the menu below it, so neither covers the message.
test('a long press on a one-line bubble opens the bar just above it and the menu below it', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const bubble = { pageX: 205, pageY: 286, width: 188, height: 30 }
  measureTheBubbleAs(bubble)

  await longPressTheBubble({ absoluteX: 299, absoluteY: 301 })

  const barTop = placedTop(await screen.findByRole('button', { name: '👍' }))
  const barBottom = barTop + BAR_HEIGHT
  expect(barBottom).toBeLessThanOrEqual(bubble.pageY)
  expect(barBottom).toBeGreaterThanOrEqual(bubble.pageY - NEXT_TO)
  const menuTop = placedTop(screen.getByRole('button', { name: 'Report' }))
  expect(menuTop).toBeGreaterThanOrEqual(bubble.pageY + bubble.height)
})

test('with no room above the bubble, the bar opens just below it', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const bubble = { pageX: 205, pageY: 60, width: 188, height: 30 }
  measureTheBubbleAs(bubble)

  await longPressTheBubble({ absoluteX: 299, absoluteY: 75 })

  const barTop = placedTop(await screen.findByRole('button', { name: '👍' }))
  const bubbleBottom = bubble.pageY + bubble.height
  expect(barTop).toBeGreaterThanOrEqual(bubbleBottom)
  expect(barTop).toBeLessThanOrEqual(bubbleBottom + NEXT_TO)
})

// Opened with no room above the message, the bar and card stack below it. Once the keyboard leaves
// and the message drops, there is room above, so the card's distance from the bar has to change.
test('when the message moves while the menu is open, the bar and card take the new placement', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const opened = { pageX: 205, pageY: 60, width: 188, height: 30 }
  measureTheBubbleAs(opened)
  await longPressTheBubble({ absoluteX: 299, absoluteY: 75 })
  await screen.findByRole('button', { name: '👍' })

  const moved = { ...opened, pageY: opened.pageY + 300 }
  measureTheBubbleAs(moved)
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  await act(async () => {
    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
  })

  const movedBottom = moved.pageY + moved.height
  const barTop = placedTop(screen.getByRole('button', { name: '👍' }))
  expect(barTop + BAR_HEIGHT).toBeLessThanOrEqual(moved.pageY)
  const menuTop = placedTop(screen.getByRole('button', { name: 'Report' }))
  expect(menuTop).toBeGreaterThanOrEqual(movedBottom)
  expect(menuTop).toBeLessThanOrEqual(movedBottom + NEXT_TO)
})

// Opened above the middle of the screen, the bar sits above the message. Once the keyboard leaves
// and the message drops near the bottom, the expanded emoji panel must still fit on the screen.
test('when the message moves while the menu is open, the expanded emoji panel stays on screen', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const opened = { pageX: 205, pageY: 900, width: 188, height: 30 }
  measureTheBubbleAs(opened)
  await longPressTheBubble({ absoluteX: 299, absoluteY: 915 })
  await screen.findByRole('button', { name: '👍' })

  measureTheBubbleAs({ ...opened, pageY: opened.pageY + 300 })
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  await act(async () => {
    jest.advanceTimersByTime(KEYBOARD_SETTLE_MS)
  })
  const more = screen.getByRole('button', { name: 'more reactions' })
  await pressInThePopup(more)

  const panel = placedFrame(more)
  expect(panel.height).toBeGreaterThan(BAR_HEIGHT)
  expect(panel.top).toBeGreaterThanOrEqual(0)
  expect(panel.top + panel.height).toBeLessThanOrEqual(Dimensions.get('window').height)
})

// phon#35: the pills sit under the bubble, not in it, so the lifted copy was drawn without them.
test('the lifted message shows its reaction pills under it, and the menu opens clear of them', async () => {
  await openChannelShowing({
    ...textFromGrace('This is a short message'),
    reactions: [{ emoji: '🙏', personIds: ['person-2'] }],
  })
  await screen.findByText('This is a short message')
  const bubble = { pageX: 53, pageY: 286, width: 188, height: 30 }
  const message = { pageX: 53, pageY: 286, width: 340, height: 62 }
  measureTheMessageAs({ bubble, message })

  await longPressTheBubble({ absoluteX: 120, absoluteY: 301 })

  const menuTop = placedTop(await screen.findByRole('button', { name: 'Report' }))
  const lifted = screen
    .getAllByLabelText('🙏, 1 person', { includeHiddenElements: true })
    .map(whereTheOverlayDraws)
    .filter((frame) => frame !== null)
  expect(lifted).toEqual([{ left: bubble.pageX, top: bubble.pageY + bubble.height, width: 340 }])
  expect(menuTop).toBeGreaterThanOrEqual(message.pageY + message.height)
})

// Opened with no room above the message, the card is stacked under the bar. Once the message drops
// there is room above it, so the card's distance from the bar changes while the popup glides. The
// glide has to start from where the card was drawn (phon#38).
test('when the message moves while the menu is open, the menu card does not jump before it glides', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const opened = { pageX: 205, pageY: 60, width: 188, height: 30 }
  measureTheBubbleAs(opened)
  await longPressTheBubble({ absoluteX: 299, absoluteY: 75 })
  const cardTop = placedTop(await screen.findByRole('button', { name: 'Report' }))

  stopGlidesAt(0)
  measureTheBubbleAs({ ...opened, pageY: opened.pageY + 300 })
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })

  expect(placedTop(screen.getByRole('button', { name: 'Report' }))).toBe(cardTop)
})

// The lifted message used to be at its new place at once, in the way of the card still gliding
// there. The two set off together, so the card stays clear of the message all the way (phon#38).
test('when the message moves while the menu is open, the lifted message glides with the card', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const opened = { pageX: 205, pageY: 60, width: 188, height: 30 }
  measureTheBubbleAs(opened)
  await longPressTheBubble({ absoluteX: 299, absoluteY: 75 })
  await screen.findByRole('button', { name: 'Report' })
  const moved = { ...opened, pageY: opened.pageY + 300 }
  measureTheBubbleAs(moved)

  stopGlidesAt(0)
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  expect(liftedMessageTop('This is a short message')).toBe(opened.pageY)

  ;(reanimated as { withTiming: unknown }).withTiming = withTiming
  measureTheBubbleAs({ ...moved, pageY: moved.pageY + 1 })
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })
  expect(liftedMessageTop('This is a short message')).toBe(moved.pageY + 1)
})

// Near the bottom of the screen the card opens below the message, and once the message drops there
// is only room for it above. The two would meet if they glided together, so there the message is at
// its new place at once and the card comes down to it. A tall message can land on the card itself.
test.each([
  ['short', { pageX: 205, pageY: 900, width: 188, height: 30 }],
  ['tall', { pageX: 205, pageY: 600, width: 188, height: 330 }],
])(
  'when a %s message drops to where the card fits only above it, the card does not cross it (phon#38)',
  async (_, opened) => {
    await openChannelShowing(textFromGrace('This is a short message'))
    await screen.findByText('This is a short message')
    measureTheBubbleAs(opened)
    await longPressTheBubble({ absoluteX: 299, absoluteY: opened.pageY + 15 })
    const card = await screen.findByRole('button', { name: 'Report' })
    expect(placedTop(card)).toBeGreaterThanOrEqual(opened.pageY + opened.height)

    stopGlidesAt(0.5)
    const moved = { ...opened, pageY: opened.pageY + 300 }
    measureTheBubbleAs(moved)
    await act(async () => {
      DeviceEventEmitter.emit('keyboardDidHide', null)
    })

    expect(liftedMessageTop('This is a short message')).toBe(moved.pageY)
    const cardTop = placedTop(screen.getByRole('button', { name: 'Report' }))
    expect(cardTop + CARD_ROW_HEIGHT).toBeLessThanOrEqual(moved.pageY)
  },
)

// With the emoji panel already open, a message that drops near the bottom moves the panel to a new
// place. The glide there has to start from where the panel was drawn (phon#42).
test('when the message moves while the emoji panel is open, the panel does not jump before it glides', async () => {
  await openChannelShowing(textFromGrace('This is a short message'))
  await screen.findByText('This is a short message')
  const opened = { pageX: 205, pageY: 900, width: 188, height: 30 }
  measureTheBubbleAs(opened)
  await longPressTheBubble({ absoluteX: 299, absoluteY: 915 })
  await pressInThePopup(await screen.findByRole('button', { name: 'more reactions' }))
  const panel = placedFrame(screen.getByRole('button', { name: 'more reactions' }))
  expect(panel.height).toBeGreaterThan(BAR_HEIGHT)

  stopGlidesAt(0)
  measureTheBubbleAs({ ...opened, pageY: opened.pageY + 300 })
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', null)
  })

  expect(placedTop(screen.getByRole('button', { name: 'more reactions' }))).toBe(panel.top)
})
