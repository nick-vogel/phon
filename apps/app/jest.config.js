/**
 * The router tests, under `test/router`. The app's other tests run under `node --test` from
 * `test/*.test.ts`, so this collects nothing else.
 *
 * @type {import('jest').Config}
 */
const preset = require('jest-expo/jest-preset')
const [nodeModules, ...presetIgnores] = preset.transformIgnorePatterns

/**
 * The preset's transforms, with a store of compiled packages that the checkouts on one machine
 * share (`test/router/shared-transforms.js`). CI has one checkout and a cache of its own.
 */
function transforms() {
  if (process.env.CI) return preset.transform
  return Object.fromEntries(
    Object.entries(preset.transform).map(([files, transform]) => {
      if (!Array.isArray(transform)) return [files, transform]
      const [babelJest, options] = transform
      return [files, ['<rootDir>/test/router/shared-transforms.js', { babelJest, options }]]
    }),
  )
}

module.exports = {
  preset: 'jest-expo',
  transform: transforms(),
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
  // CI's runner has 4 cores and nothing else on them. Two locally leave the laptop to the other
  // worktrees.
  maxWorkers: process.env.CI ? 4 : 2,
  moduleNameMapper: {
    // lucide-react-native 1.77's `exports` sends the `react-native` condition to an ES module
    // build (`.mjs`), which the preset's transform (`.js`, `.jsx`, `.ts`, `.tsx`) leaves as it
    // is, and Jest cannot load it. Its CommonJS build is the same icons, one file each.
    '^lucide-react-native/icons/(.*)$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
  },
}
