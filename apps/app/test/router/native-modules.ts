// The keyboard controller's own Jest mock, set up as its Jest testing guide says (read
// 2026-11-30); the installed 1.22.7 ships the same `jest` entry. Without it the library's import
// throws that the native package is not linked. Gesture Handler, Reanimated and Worklets need no
// line here: `expo-router/testing-library` mocks them itself.
jest.mock('react-native-keyboard-controller', () =>
  require('react-native-keyboard-controller/jest'),
)

// Gesture Handler registers a gesture under its test ID only when it sees it runs under Jest,
// which it reads as `globalThis` owning a `process` property (3.3.0, `lib/module/utils.js`, the
// build the chat library loads). Under Node 26 the test environment's global answers no to every
// own-property check, so it never sees it and a test could find no gesture.
jest.mock('react-native-gesture-handler/lib/module/utils', () => ({
  ...jest.requireActual('react-native-gesture-handler/lib/module/utils'),
  isTestEnv: () => true,
}))

// expo-crypto's own Jest mock answers `randomUUID` with undefined. The channel screen makes each
// message's client ID with it, so the tests get a real one.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID(),
}))
