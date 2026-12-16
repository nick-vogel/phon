import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { redirectSystemPath } from '../app/+native-intent.ts'
import { CrashDrillError } from '../src/crash-drill.ts'

// The router tests run this through `renderRouter`, which passes it only a path such as
// `/connect` (see `test/router/start-app.ts`). A phone passes the full URL, tested here.

const CONNECT_RETURN = 'phon://connect?code=test-code&state=test-state'
const SIGN_IN_RETURN = 'phon://sign-in?code=test-code&state=test-state'

describe('the link rewrite', () => {
  it('sends a cold start on the sync account return link to the sign-in screen', () => {
    assert.equal(redirectSystemPath({ path: CONNECT_RETURN, initial: true }), '/sign-in')
  })

  it('sends a cold start on the sign-in return link or email sign-in link to the sign-in screen', () => {
    assert.equal(redirectSystemPath({ path: SIGN_IN_RETURN, initial: true }), '/sign-in')
    assert.equal(redirectSystemPath({ path: 'phon://email-sign-in', initial: true }), '/sign-in')
  })

  it('leaves the router in place when an auth session return link reaches the running app', () => {
    assert.equal(redirectSystemPath({ path: CONNECT_RETURN, initial: false }), null)
    assert.equal(redirectSystemPath({ path: SIGN_IN_RETURN, initial: false }), null)
  })

  it('passes every other link through, on a cold start and while the app runs', () => {
    const channel = 'phon://channels/test-channel'
    assert.equal(redirectSystemPath({ path: channel, initial: true }), channel)
    assert.equal(redirectSystemPath({ path: channel, initial: false }), channel)
  })

  it('answers the root path for a link it cannot read, and reports why', (t) => {
    const reported = t.mock.method(console, 'error', () => {})

    // Expo Router's types promise a string, but its docs say `path` may be neither a path nor a URL.
    const answer = redirectSystemPath({ path: undefined as unknown as string, initial: true })

    assert.equal(answer, '/')
    assert.ok(reported.mock.calls[0]?.arguments.some((value) => value instanceof TypeError))
  })

  it('crashes the app on the crash drill link only in a build with the drill on', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const link = 'phon://crash-drill'
    t.after(() => delete process.env.EXPO_PUBLIC_CRASH_DRILL)

    delete process.env.EXPO_PUBLIC_CRASH_DRILL
    assert.equal(redirectSystemPath({ path: link, initial: false }), link)
    assert.doesNotThrow(() => t.mock.timers.tick(0))

    process.env.EXPO_PUBLIC_CRASH_DRILL = 'on'
    assert.equal(redirectSystemPath({ path: link, initial: false }), null)
    assert.throws(() => t.mock.timers.tick(0), CrashDrillError)
    // A cold start on the link opens the root path, since the router needs somewhere to start.
    assert.equal(redirectSystemPath({ path: link, initial: true }), '/')
    assert.throws(() => t.mock.timers.tick(0), CrashDrillError)
  })
})
