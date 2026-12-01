const reactNativeResolver = require(require('jest-expo/jest-preset').resolver)
const reanimatedResolver = require('react-native-reanimated/jest/resolver')

/** `node_modules/.pnpm/<store folder>/node_modules/`: the part of a pnpm path that names peers. */
const PNPM_STORE_FOLDER = /\/node_modules\/\.pnpm\/[^/]+\/node_modules\//

/**
 * Reanimated's Jest resolver, from its testing guide (read 2026-12-01):
 * https://docs.swmansion.com/react-native-reanimated/docs/guides/testing/
 *
 * Two things stop it from going in `resolver` as the guide shows. Jest takes one resolver, and the
 * jest-expo preset already sets React Native's, so every request still goes through that one.
 * And Reanimated 4.7.1 picks web files for any folder whose path contains `react-native-worklets`.
 * Under pnpm a store folder is named for its peers, so the folders of Reanimated itself and of
 * `expo-modules-core` contain it, and they then fail to load. Reanimated's resolver is shown the
 * folder without its store segment; the file is still resolved from the real folder.
 *
 * @type {import('jest-resolve').SyncResolver}
 */
module.exports = (request, options) =>
  reanimatedResolver(request, {
    ...options,
    basedir: options.basedir.replace(PNPM_STORE_FOLDER, '/node_modules/'),
    defaultResolver: (path, resolverOptions) =>
      reactNativeResolver(path, {
        ...resolverOptions,
        basedir: options.basedir,
        defaultResolver: options.defaultResolver,
      }),
  })
