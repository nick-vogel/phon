// Imported first, so its Reanimated mock is registered before this file patches it.
import { act, fireEvent, screen } from 'expo-router/testing-library'
import type * as Reanimated from 'react-native-reanimated'

/**
 * What a router test needs before the chat library draws a channel's messages and takes a tap on
 * them. The library keeps the chat hidden, and untouchable (`pointerEvents="none"`), until its
 * first layout and until it has measured where it sits in the window, and its list draws no row
 * before it knows its own size, but Jest lays out and measures nothing. `layOutChat` reports a
 * phone-sized layout to each view that asks, and every view's `measureInWindow` answers with the
 * same size, so the rows draw and take taps. Once they do, the floating day header writes to a
 * Reanimated shared value with `modify`, which the Reanimated mock `expo-router/testing-library`
 * registers does not have, so this file adds it.
 *
 * What this cannot observe: the sizes are made up, so where a row or a pill sits on the screen,
 * and how the rows wrap, are for the Simulator walk.
 */

const reanimated = jest.requireMock<typeof Reanimated>('react-native-reanimated')
const useSharedValue = reanimated.useSharedValue

// `modify` as the real shared value runs it: the modifier gets the value and returns the new one.
;(reanimated as { useSharedValue: unknown }).useSharedValue = <Value>(init: Value) =>
  new Proxy(useSharedValue(init), {
    get(target, property, receiver) {
      if (property === 'modify') {
        return (modifier: (value: Value) => Value) => target.set(modifier(target.get()))
      }
      return Reflect.get(target, property, receiver)
    },
  })

/** A phone's chat area, in points. */
const PHONE = { x: 0, y: 0, width: 390, height: 800 }

// React Native's Jest preset gives every mocked `View` these shared methods, which never answer.
const { default: nativeMethods } = jest.requireActual<{
  default: { measureInWindow: jest.Mock }
}>(
  require.resolve('@react-native/jest-preset/jest/MockNativeMethods', {
    paths: [require.resolve('jest-expo')],
  }),
)
nativeMethods.measureInWindow.mockImplementation(
  (answer: (x: number, y: number, width: number, height: number) => void) =>
    answer(PHONE.x, PHONE.y, PHONE.width, PHONE.height),
)

/**
 * How long the list's frames run after each layout. `renderRouter` turns on Jest's fake timers,
 * and the list shows its rows, and lets them take taps, only once its first scroll has settled
 * over a few frames.
 */
const SETTLE_MS = 1000

/**
 * Lays out the open channel screen's chat and lets its frames run, so its messages draw and take
 * taps. A layout draws more views that ask for theirs (the list, then each row's cell), so it goes
 * again until no new view asks. Call it again after the rows change.
 */
export async function layOutChat(): Promise<void> {
  const laidOut = new Set<unknown>()
  for (;;) {
    const waiting = screen.container.queryAll(
      (node) => typeof node.props.onLayout === 'function' && !laidOut.has(node),
    )
    for (const node of waiting) {
      laidOut.add(node)
      await fireEvent.layout(node, PHONE)
    }
    await act(async () => {
      jest.advanceTimersByTime(SETTLE_MS)
    })
    if (waiting.length === 0) return
  }
}
