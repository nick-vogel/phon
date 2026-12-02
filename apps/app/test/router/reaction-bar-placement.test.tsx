import { screen } from 'expo-router/testing-library'
import { StyleSheet } from 'react-native'
import type * as Reanimated from 'react-native-reanimated'
import { longPressTheBubble, openChannelShowing, textFromGrace } from './bubble-gestures'
import type { HostElement } from './reading-order'

// What these tests cannot observe, and the Simulator walk that covers it: Jest reads the positions
// the overlay hands its views, in window points, from a bubble frame the test makes up, so it
// cannot see the bar drawn, its tail, or how it looks against a real header and real rows. The
// walk long presses a one-line bubble in a channel and sees the bar sit just above it.

// Gesture Handler's test environment check, as `double-tap.test.tsx` explains.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

/** The reaction bar's pill, 48 points tall (the chat library's `BAR_HEIGHT`, 7.2.0). */
const BAR_HEIGHT = 48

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
afterEach(() => {
  ;(reanimated as { measure: unknown }).measure = measure
})

/**
 * The `top` of the nearest element around `element` that the overlay places by its top-left
 * corner, in window points: the bar's pill around a reaction, the card around an action. The views
 * inside them pin to their parent's far side, and the layers around them fill the window.
 */
function placedTop(element: HostElement): number {
  let current: HostElement | null = element
  while (current !== null) {
    const style = StyleSheet.flatten(current.props.style)
    const isPlaced = typeof style?.left === 'number' && style.right === undefined
    if (isPlaced && typeof style.top === 'number') {
      return style.top
    }
    current = current.parent
  }
  throw new Error('Nothing around the element is placed')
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
