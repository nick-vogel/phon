/**
 * The router tests, under `test/router`. The app's other tests run under `node --test` from
 * `test/*.test.ts`, so this collects nothing else.
 *
 * @type {import('jest').Config}
 */
const [nodeModules, ...presetIgnores] = require('jest-expo/jest-preset').transformIgnorePatterns

module.exports = {
  preset: 'jest-expo',
  // The chat library publishes ES modules only (7.2.0's `lib/`), and the preset leaves every
  // package it does not name untransformed, so the channel screen could not load. The preset names
  // `@sentry/react-native`, whose packages under it (`@sentry/core` 10.75) are ES modules too.
  transformIgnorePatterns: [
    nodeModules.replace('(?!(', '(?!(@kesha-antonov/react-native-chat|@sentry/|'),
    ...presetIgnores,
  ],
  resolver: '<rootDir>/test/router/resolver.js',
  cacheDirectory: '<rootDir>/.jest-cache',
  testMatch: ['<rootDir>/test/router/**/*.test.tsx'],
  setupFiles: ['<rootDir>/test/router/native-modules.ts', '<rootDir>/test/router/fakes.ts'],
  setupFilesAfterEnv: ['<rootDir>/test/router/reset.ts'],
  // `renderRouter` loads the app directory inside the first test of each worker, so on a cold
  // transform cache (a fresh checkout or a CI cache miss) that test pays for transforming the whole
  // app: 31 to 39 s per first suite, measured with `jest --no-cache` locally and in CI on
  // 2026-12-01. Jest's 5 s default fails it there, and only there.
  testTimeout: 60_000,
  maxWorkers: 2,
  moduleNameMapper: {
    // lucide-react-native 1.77's `exports` sends the `react-native` condition to an ES module
    // build (`.mjs`), which the preset's transform (`.js`, `.jsx`, `.ts`, `.tsx`) leaves as it
    // is, and Jest cannot load it. Its CommonJS build is the same icons.
    '^lucide-react-native$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
}
