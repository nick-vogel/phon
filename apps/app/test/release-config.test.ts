import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

/** One of the app package's JSON files, parsed as EAS and the Expo CLI read it. */
function appFile(name: string) {
  return JSON.parse(readFileSync(join(import.meta.dirname, '..', name), 'utf8'))
}

/** Android's Application ID rule: two or more dot-separated segments, each starting a-z. */
const APPLICATION_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/

describe('the release configuration for the store builds', () => {
  it('names the iOS bundle ID and the Android package name', () => {
    const { expo } = appFile('app.json')
    assert.equal(expo.ios.bundleIdentifier, 'chat.phon.app')
    assert.equal(expo.android.package, 'chat.phon.app')
    assert.match(expo.ios.bundleIdentifier, APPLICATION_ID)
    assert.match(expo.android.package, APPLICATION_ID)
  })

  it('configures the iOS capability for Time Sensitive notifications', () => {
    const { expo } = appFile('app.json')
    assert.equal(
      expo.ios.entitlements['com.apple.developer.usernotifications.time-sensitive'],
      true,
    )
  })

  it('has EAS build profiles for development, preview and production', () => {
    const eas = appFile('eas.json')
    assert.equal(eas.cli.appVersionSource, 'remote')
    assert.deepEqual(eas.build.development, { developmentClient: true, distribution: 'internal' })
    assert.equal(eas.build.preview.distribution, 'internal')
    assert.equal(eas.build.production.autoIncrement, true)
    assert.notEqual(eas.build.production.distribution, 'internal')
    // A development build depends on the development client.
    assert.ok(appFile('package.json').dependencies['expo-dev-client'])
  })

  // The pilot builds (phon-archive#240) are preview builds, and the store builds are production
  // builds. The app stops at start without the address, so each one names the production Worker,
  // as does the Simulator build of the preview that runs the crash drill.
  it('points the preview and production builds at the production Worker', () => {
    const eas = appFile('eas.json')
    for (const profile of ['preview', 'preview-simulator', 'production']) {
      assert.equal(
        eas.build[profile].env?.EXPO_PUBLIC_PHON_API_URL,
        'https://api.phon.chat',
        profile,
      )
    }
  })

  // `eas build --auto-submit` looks up the submit profile named after the build profile, and stops
  // when there is none (`@expo/eas-json` 27.11, `submit/resolver.js`; phon#65).
  it('gives every store build a submit profile of the same name', () => {
    const eas = appFile('eas.json')
    const storeBuilds = Object.entries<{ distribution?: string; developmentClient?: boolean }>(
      eas.build,
    )
      .filter(([, config]) => config.distribution !== 'internal' && !config.developmentClient)
      .map(([profile]) => profile)
    assert.deepEqual(storeBuilds, ['production'])
    for (const profile of storeBuilds) assert.ok(eas.submit?.[profile], profile)
  })

  // Without the declaration the build asks the question again, and App Store Connect can hold the
  // build at "Missing Compliance" (phon#65). The app encrypts nothing itself: its traffic is
  // HTTPS from iOS, and sign-in only hashes.
  it('declares that the iOS app uses no non-exempt encryption', () => {
    const { expo } = appFile('app.json')
    assert.equal(expo.ios.infoPlist?.ITSAppUsesNonExemptEncryption, false)
  })

  // A member's app ignores `phon://crash-drill`, so no one can crash it with a link (phon#47).
  it('turns the crash drill on in the Simulator build of the preview only', () => {
    const eas = appFile('eas.json')
    const drilling = Object.entries<{ env?: Record<string, string> }>(eas.build)
      .filter(([, config]) => config.env?.EXPO_PUBLIC_CRASH_DRILL === 'on')
      .map(([profile]) => profile)
    assert.deepEqual(drilling, ['preview-simulator'])
    assert.equal(eas.build['preview-simulator'].ios?.simulator, true)
  })

  // The source map upload reads GlitchTip's address from SENTRY_URL in EAS, because the address
  // names the maintainer's own host and the repository is public (phon#47).
  it('names no crash reporting server in the Sentry config plugin', () => {
    const { expo } = appFile('app.json')
    const sentry = expo.plugins.filter((plugin: string | [string, unknown]) =>
      (Array.isArray(plugin) ? plugin[0] : plugin).startsWith('@sentry/react-native'),
    )
    assert.deepEqual(sentry, ['@sentry/react-native'])
  })
})
