import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

/** One of the app package's JSON files, parsed as EAS and the Expo CLI read it. */
function appFile(name: string) {
  return JSON.parse(readFileSync(join(import.meta.dirname, '..', name), 'utf8'))
}

describe('the release configuration for the store builds', () => {
  it('configures the iOS capability for Time Sensitive notifications', () => {
    const { expo } = appFile('app.json')
    assert.equal(
      expo.ios.entitlements['com.apple.developer.usernotifications.time-sensitive'],
      true,
    )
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
