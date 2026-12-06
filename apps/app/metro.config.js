/**
 * Expo's Metro config, with Sentry's serializer, which writes a debug ID into the bundle and its
 * source map. GlitchTip matches a crash's stack trace to the uploaded source map by that ID
 * (GlitchTip 4.2's artifact bundles), so a release build without it reports unreadable traces.
 */
const { getSentryExpoConfig } = require('@sentry/react-native/metro')

module.exports = getSentryExpoConfig(__dirname)
