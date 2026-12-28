// Imported first, so its Reanimated mock is registered before this file patches it.
import 'expo-router/testing-library'
import type * as Reanimated from 'react-native-reanimated'

// Reanimated's mock (4.7.1) gives a shared value no `modify`, which the chat library's floating
// day header calls once the message list is laid out. This adds it, as the real one behaves: the
// modifier gets the value and returns the new one.
const reanimated = jest.requireMock<typeof Reanimated>('react-native-reanimated')
const useSharedValue = reanimated.useSharedValue
;(reanimated as { useSharedValue: unknown }).useSharedValue = <Value>(init: Value) =>
  new Proxy(useSharedValue(init), {
    get(target, property, receiver) {
      if (property === 'modify') {
        return (modifier: (value: Value) => Value) => target.set(modifier(target.get()))
      }
      return Reflect.get(target, property, receiver)
    },
  })
