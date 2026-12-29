import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { planningCenterBirthdate } from '../../src/age.ts'
import { inQuietHours } from '../../src/alerts.ts'
import {
  APP_VERSION_HEADER,
  compareAppVersions,
  parseAppVersion,
  refuseOutdatedApp,
} from '../../src/app-version.ts'
import { callerKey } from '../../src/caller-limits.ts'
import { pushMessages } from '../../src/expo-push.ts'
import { readFlag } from '../../src/flags.ts'

describe('callerKey', () => {
  it('distinguishes distinct IPv4 addresses and normalizes IPv4-mapped IPv6 addresses to IPv4', () => {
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

  it('gives each unreadable address its own key distinct from readable addresses', () => {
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
  })

  it('shares one key for missing or empty caller addresses', () => {
    assert.equal(callerKey(null), callerKey(''))
    assert.notEqual(callerKey(null), callerKey('203.0.113.7'))
  })
})

describe('readFlag', () => {
  it('returns the flag boolean when the var is a JSON boolean', () => {
    assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: true }, 'ops_gif_search'), true)
    assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: false }, 'ops_gif_search'), false)
  })

  // A flip is a commit (eng-pipeline#87): non-boolean vars fall back to the registry default.
  it('falls back to the registry default when the var is missing or not a boolean', () => {
    for (const nonBoolean of [undefined, 'true', 1, null]) {
      assert.equal(readFlag({ FLAG_OPS_GIF_SEARCH: nonBoolean }, 'ops_gif_search'), false)
    }
  })
})

describe('app version parsing and refusal', () => {
  it('parses semver versions, rejects non-semver strings, and orders pre-releases before releases', () => {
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

  it('refuses only requests carrying a parseable version below the minimum', () => {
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

describe('planningCenterBirthdate', () => {
  it('keeps calendar dates from 1900-01-01 onward, including future dates, and drops earlier or invalid values', () => {
    assert.equal(planningCenterBirthdate('1900-01-01'), '1900-01-01')
    assert.equal(planningCenterBirthdate('1980-05-02'), '1980-05-02')
    assert.equal(planningCenterBirthdate('2099-12-31'), '2099-12-31')
    assert.equal(planningCenterBirthdate('1899-12-31'), null)
    assert.equal(planningCenterBirthdate('1015-06-12'), null)
    assert.equal(planningCenterBirthdate('2010-02-30'), null)
    assert.equal(planningCenterBirthdate(null), null)
    assert.equal(planningCenterBirthdate(undefined), null)
    assert.equal(planningCenterBirthdate(19800502), null)
  })
})

describe("a push's text", () => {
  /** The text of the push for a message body, without its author. */
  function textFor(body: string): string | undefined {
    const message = {
      id: 'm1',
      churchId: 'riverside',
      channelId: 'general',
      authorId: 'ana',
      body,
      sentAt: '2026-12-28T10:00:00.000Z',
      mentions: [],
      reactions: [],
      image: null,
    }
    const [push] = pushMessages(message, { channelName: 'general', authorName: 'Ana' }, [
      { token: 'ExponentPushToken[ana]', badge: 0, interruptionLevel: 'active' },
    ])
    return push?.body.replace(/^Ana: /, '')
  }

  it('is cut before a character the limit falls inside, however many code points it has', () => {
    // A face of two units, a family of four people joined into one, a flag, and e with an accent.
    for (const character of [
      '\u{1F600}',
      '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}',
      '\u{1F1F3}\u{1F1F1}',
      'e\u0301',
    ]) {
      const inside = 'x'.repeat(180 - character.length + 1)
      assert.equal(textFor(`${inside}${character} and more`), `${inside}…`)
      const fits = `${'x'.repeat(180 - character.length)}${character}`
      assert.equal(textFor(`${fits} and more`), `${fits}…`)
      assert.equal(textFor(fits), fits)
    }
  })
})

describe('inQuietHours', () => {
  it('holds from the start of a window up to, not including, its end, past midnight too', () => {
    for (const [start, end, quiet, awake] of [
      ['22:00', '02:00', ['22:00', '23:30', '00:30', '01:59'], ['21:59', '02:00', '12:00']],
      ['13:00', '15:00', ['13:00', '14:59'], ['12:59', '15:00', '00:30']],
      ['07:15', '07:45', ['07:15', '07:44'], ['07:14', '07:45']],
    ] as const) {
      const holds = (time: string) =>
        inQuietHours({ start, end, timeZone: 'Etc/GMT' }, new Date(`2026-03-10T${time}:00Z`))
      for (const time of quiet) assert.equal(holds(time), true, `${start} to ${end} at ${time}`)
      for (const time of awake) assert.equal(holds(time), false, `${start} to ${end} at ${time}`)
    }
  })
})
