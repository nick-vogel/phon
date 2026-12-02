import type { ReactionPillRefs } from '@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry'
import { screen } from 'expo-router/testing-library'
import type { ReactNode } from 'react'
import { longPressTheBubble, openChannelShowing, textFromGrace } from './bubble-gestures'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp` for the
// app as a whole. When the member picks an emoji in the reaction bar, the chat library flies it to
// the pill it lands in, which it finds in the bubble's pill registry and measures on the UI
// thread. Jest measures nothing and runs no animation, so the flight itself is for the Simulator
// walk: pick an emoji already on a message and a new one, see each fly from the bar and land on
// its own pill, and do the same at the largest accessibility text size. What Jest can see is the
// registry the flight reads: each of Phon's pills registers its emoji's box there, under its emoji.

// Gesture Handler's `isTestEnv`: see `double-tap.test.tsx`. Jest hoists it above the imports.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// Every registry a bubble provides, in the order it provides them. The library's own import of
// the registry and Phon's both get this module, since Jest mocks a module by its resolved file.
// It keeps the real context, so the pills read what the bubble provides, and records each value.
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
  mockProvided.length = 0
})

/** The registries the bubbles provided, each once. */
function registries(): ReactionPillRefs[] {
  return [...new Set(mockProvided)]
}

/** Grace's message, with two emoji on it. */
const REACTED = {
  ...textFromGrace('Who is bringing the coffee?'),
  reactions: [
    { emoji: '👍', personIds: ['person-2', 'person-1'] },
    { emoji: '❤️', personIds: ['person-3'] },
  ],
}

// phon#17: the flight from the reaction bar finds its pill in the registry of the bubble in the list.
test("each of a message's pills registers its emoji with the bubble's pill registry", async () => {
  await openChannelShowing(REACTED)
  await screen.findByRole('button', { name: '❤️, 1 person' })

  const [registry, ...others] = registries()
  expect(others).toEqual([])
  expect([...(registry?.keys() ?? [])].sort()).toEqual(['❤️', '👍'].sort())
})

// The overlay lifts a copy of the bubble over the backdrop. The copy is not the message in the
// list, so it must not take the pills' places in the registry the flight reads.
test("with the reaction bar open, the bubble's pill registry still holds the pills in the list", async () => {
  await openChannelShowing(REACTED)
  await screen.findByRole('button', { name: '❤️, 1 person' })

  await longPressTheBubble()
  await screen.findByRole('button', { name: 'Report' })

  const [registry, ...others] = registries()
  expect(others).toEqual([])
  expect([...(registry?.keys() ?? [])].sort()).toEqual(['❤️', '👍'].sort())
})
