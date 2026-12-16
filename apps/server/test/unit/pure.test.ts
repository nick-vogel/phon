import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inQuietHours, isQuietHours } from '../../src/alerts.ts'
import {
  APP_VERSION_HEADER,
  compareAppVersions,
  parseAppVersion,
  refuseOutdatedApp,
} from '../../src/app-version.ts'
import { callerKey } from '../../src/caller-limits.ts'
import { readFlag } from '../../src/flags.ts'

// Pure server logic tested in-process via `node --test` without booting Miniflare/Durable Objects.

describe('callerKey', () => {
  it('normalizes IPv4 and IPv4-mapped IPv6 addresses to the same key', () => {
    assert.notEqual(callerKey('203.0.113.7'), callerKey('203.0.113.8'))
    assert.equal(callerKey('::ffff:203.0.113.7'), callerKey('203.0.113.7'))
    assert.equal(callerKey('::FFFF:203.0.113.7'), callerKey('203.0.113.7'))
    assert.equal(callerKey('0:0:0:0:0:ffff:203.0.113.7'), callerKey('203.0.113.7'))
  })

  it('groups IPv6 addresses by /64 regardless of notation', () => {
    const key = callerKey('2001:db8:0:1:2:3:4:5')
    assert.equal(callerKey('2001:DB8::1:0:0:0:9'), key)
    assert.equal(callerKey('2001:0db8:0000:0001::'), key)
    assert.notEqual(callerKey('2001:db8:0:2::5'), key)
    assert.notEqual(callerKey('2001:db8::5'), key)
  })

  it('gives each unreadable address its own key and shares one key for missing addresses', () => {
    const malformed = [
      '2001:db8::1::2',
      '2001:db8:0:1:2:3:4:5:6',
      '2001:db8:0:1:12345::',
      'bad:203.0.113.7',
    ]
    const keys = malformed.map(callerKey)
    assert.equal(new Set(keys).size, malformed.length)
    for (const key of keys) {
      for (const readable of [null, '203.0.113.7', '192.0.2.1', '2001:db8:0:1::']) {
        assert.notEqual(key, callerKey(readable))
      }
    }
    assert.equal(callerKey(null), callerKey(''))
    assert.notEqual(callerKey(null), callerKey('203.0.113.7'))
  })
})

describe('readFlag', () => {
  it('accepts only JSON booleans and falls back to the registry default otherwise', () => {
    assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: true }, 'ops_gif_search'), true)
    assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: false }, 'ops_gif_search'), false)
    for (const nonBoolean of [undefined, 'true', 1, null]) {
      assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: nonBoolean }, 'ops_gif_search'), false)
    }
  })
})

describe('app version parsing and refusal', () => {
  it('parses semver versions and orders pre-releases before releases', () => {
    const v199 = parseAppVersion('1.9.9')
    const v200Beta = parseAppVersion('2.0.0-beta.1')
    const v200 = parseAppVersion('2.0.0')
    const v210 = parseAppVersion('2.10.0')
    assert.ok(v199 && v200Beta && v200 && v210)
    assert.ok(compareAppVersions(v199, v200) < 0)
    assert.ok(compareAppVersions(v200Beta, v200) < 0)
    assert.equal(compareAppVersions(v200, v200), 0)
    assert.ok(compareAppVersions(v210, v200) > 0)
    assert.equal(parseAppVersion('2.0'), null)
  })

  it('refuses only requests carrying a parseable version below minimum', () => {
    const min = parseAppVersion('2.0.0')
    const req = (version?: string) =>
      new Request('https://phon.test/me', {
        headers: version === undefined ? {} : { [APP_VERSION_HEADER]: version },
      })
    assert.equal(refuseOutdatedApp(req('1.9.9'), min)?.status, 426)
    assert.equal(refuseOutdatedApp(req('2.0.0-beta.1'), min)?.status, 426)
    assert.equal(refuseOutdatedApp(req('2.0.0'), min), null)
    assert.equal(refuseOutdatedApp(req('2.10.0'), min), null)
    assert.equal(refuseOutdatedApp(req(undefined), min), null)
    assert.equal(refuseOutdatedApp(req('2.0'), min), null)
    assert.equal(refuseOutdatedApp(req('0.0.1'), null), null)
  })
})

describe('quiet hours window math', () => {
  it('validates HH:MM boundaries, non-equal start/end, and IANA time zones', () => {
    assert.equal(isQuietHours({ start: '22:00', end: '07:00', timeZone: 'America/Chicago' }), true)
    assert.equal(isQuietHours({ start: '22:00', end: '22:00', timeZone: 'UTC' }), false)
    assert.equal(isQuietHours({ start: '24:00', end: '07:00', timeZone: 'UTC' }), false)
    assert.equal(isQuietHours({ start: '22:00', end: '07:00', timeZone: 'Mars/Olympus' }), false)
  })

  it('evaluates overnight, daytime, boundary, and DST windows in the member time zone', () => {
    const overnight = { start: '22:00', end: '07:00', timeZone: 'America/New_York' }
    // 2026-07-01 is EDT (UTC-4): 02:00 UTC = 22:00 EDT (inclusive), 10:59 UTC = 06:59 EDT (quiet), 11:00 UTC = 07:00 EDT (exclusive)
    assert.equal(inQuietHours(overnight, new Date('2026-07-01T01:59:00Z')), false)
    assert.equal(inQuietHours(overnight, new Date('2026-07-01T02:00:00Z')), true)
    assert.equal(inQuietHours(overnight, new Date('2026-07-01T10:59:00Z')), true)
    assert.equal(inQuietHours(overnight, new Date('2026-07-01T11:00:00Z')), false)

    // 2026-01-15 is EST (UTC-5): 03:00 UTC = 22:00 EST
    assert.equal(inQuietHours(overnight, new Date('2026-01-15T02:59:00Z')), false)
    assert.equal(inQuietHours(overnight, new Date('2026-01-15T03:00:00Z')), true)

    const daytime = { start: '09:00', end: '17:00', timeZone: 'UTC' }
    assert.equal(inQuietHours(daytime, new Date('2026-07-01T08:59:00Z')), false)
    assert.equal(inQuietHours(daytime, new Date('2026-07-01T09:00:00Z')), true)
    assert.equal(inQuietHours(daytime, new Date('2026-07-01T17:00:00Z')), false)

    // Broken stored zone fails open (not quiet)
    assert.equal(
      inQuietHours({ start: '00:00', end: '23:59', timeZone: 'Not/A_Zone' }, new Date()),
      false,
    )
  })
})
