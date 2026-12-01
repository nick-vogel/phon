// The keyboard controller's own Jest mock, set up as its Jest testing guide says (read
// 2026-11-30); the installed 1.22.7 ships the same `jest` entry. Without it the library's import
// throws that the native package is not linked. Gesture Handler, Reanimated and Worklets need no
// line here: `expo-router/testing-library` mocks them itself.
jest.mock('react-native-keyboard-controller', () =>
  require('react-native-keyboard-controller/jest'),
)
