/**
 * The router tests, under `test/router`. The app's other tests run under `node --test` from
 * `test/*.test.ts`, so this collects nothing else.
 *
 * @type {import('jest').Config}
 */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/test/router/**/*.test.tsx'],
  setupFiles: ['<rootDir>/test/router/native-modules.ts', '<rootDir>/test/router/fakes.ts'],
  moduleNameMapper: {
    // lucide-react-native 1.77's `exports` sends the `react-native` condition to an ES module
    // build (`.mjs`), which the preset's transform (`.js`, `.jsx`, `.ts`, `.tsx`) leaves as it
    // is, and Jest cannot load it. Its CommonJS build is the same icons.
    '^lucide-react-native$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
}
