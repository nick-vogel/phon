import { env } from 'cloudflare:workers'
import type { UpdateRequiredRefusal } from '@phon/api-types'
import { beforeAll, describe, expect, it } from 'vitest'
import { APP_VERSION_HEADER, parseAppVersion } from '../src/app-version.ts'
import { setMinimumAppVersion } from './support/app-version.ts'
import { acceptSocket, asMember, seedChurch } from './support/church.ts'
import { fetchDeployed } from './support/deployed.ts'

// Pure semver parsing & refusal rules live in `test/unit/pure.test.ts`. These tests verify the
// Worker's HTTP & WebSocket middleware wiring and the committed `MIN_APP_VERSION` var.

const ben = { personId: 'ben', name: 'Ben Okafor' }
const sundayTeam = { channelId: 'sunday-team', name: 'Sunday team', kind: 'open' as const }

let sharedChurchId: string
beforeAll(async () => {
  sharedChurchId = (await seedChurch({ people: [ben], channels: [sundayTeam] })).churchId
})

function versionHeader(version: string | null): Record<string, string> {
  return version === null ? {} : { [APP_VERSION_HEADER]: version }
}

function readMe(version: string | null): Promise<Response> {
  return asMember(sharedChurchId, 'ben', '/me', { headers: versionHeader(version) })
}

function listChurches(version: string | null): Promise<Response> {
  return fetchDeployed('/churches', { headers: versionHeader(version) })
}

function upgradeSocket(version: string | null): Promise<Response> {
  return asMember(sharedChurchId, 'ben', '/channels/sunday-team/socket', {
    headers: { upgrade: 'websocket', ...versionHeader(version) },
  })
}

const UPDATE_REQUIRED: UpdateRequiredRefusal = { problem: 'update-required' }

describe('minimum app version enforcement in the Worker', () => {
  it('answers 426 update-required to an outdated app on authenticated, anonymous, and socket routes', async () => {
    setMinimumAppVersion('2.0.0')

    for (const response of [
      await readMe('1.9.9'),
      await readMe('2.0.0-beta.1'),
      await listChurches('1.9.9'),
      await upgradeSocket('1.9.9'),
    ]) {
      expect(response.status).toBe(426)
      expect(await response.json()).toEqual(UPDATE_REQUIRED)
    }
  })

  it('passes versions at or above minimum and missing or unparseable headers on HTTP and sockets', async () => {
    setMinimumAppVersion('2.0.0')
    for (const version of ['2.0.0', '2.10.0', null, '2.0']) {
      expect((await readMe(version)).status, String(version)).toBe(200)
      expect((await listChurches(version)).status, String(version)).toBe(200)
      const socket = await acceptSocket(await upgradeSocket(version), 'sunday-team')
      socket.close()
    }
  })

  // A minimum that is not a semver string reads as none, so a typo never locks every app out.
  it('passes an old version when MIN_APP_VERSION is unset or not a semver string', async () => {
    for (const minimum of [undefined, '2.0', 2]) {
      setMinimumAppVersion(minimum)
      expect((await readMe('0.0.1')).status, String(minimum)).toBe(200)
      expect((await listChurches('0.0.1')).status, String(minimum)).toBe(200)
      const socket = await acceptSocket(await upgradeSocket('0.0.1'), 'sunday-team')
      socket.close()
    }
  })
})

describe('the committed minimum app version', () => {
  // The Vitest integration loads `vars` from wrangler.jsonc into `env`, and vitest.config.ts
  // overrides no MIN_APP_VERSION, so this reads the value a deploy would send. An invalid one would
  // read as no minimum at all, so a typo never locks every app out, and this test stops it landing.
  it('is unset or a semver version', () => {
    const committed: unknown = (env as unknown as Record<string, unknown>).MIN_APP_VERSION
    if (committed === undefined) return
    expect(typeof committed === 'string' ? parseAppVersion(committed) : null).not.toBeNull()
  })
})
