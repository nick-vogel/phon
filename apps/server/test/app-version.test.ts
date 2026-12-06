import { env } from 'cloudflare:workers'
import type { UpdateRequiredRefusal } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import { APP_VERSION_HEADER, parseAppVersion } from '../src/app-version.ts'
import { setMinimumAppVersion } from './support/app-version.ts'
import { acceptSocket, asMember, seedChurch } from './support/church.ts'
import { fetchDeployed } from './support/deployed.ts'

const ben = { personId: 'ben', name: 'Ben Okafor' }
const sundayTeam = { channelId: 'sunday-team', name: 'Sunday team', kind: 'open' as const }

async function church() {
  return (await seedChurch({ people: [ben], channels: [sundayTeam] })).churchId
}

/** The app's version header, or none for `null`. */
function versionHeader(version: string | null): Record<string, string> {
  return version === null ? {} : { [APP_VERSION_HEADER]: version }
}

/** `GET /me`, a route that needs a session, as Ben on an app of the given version. */
async function readMe(version: string | null): Promise<Response> {
  return asMember(await church(), 'ben', '/me', { headers: versionHeader(version) })
}

/** `GET /churches`, a route open before sign-in, from an app of the given version. */
function listChurches(version: string | null): Promise<Response> {
  return fetchDeployed('/churches', { headers: versionHeader(version) })
}

/** The upgrade of Ben's socket on a channel, from an app of the given version. */
async function upgradeSocket(version: string | null): Promise<Response> {
  return asMember(await church(), 'ben', '/channels/sunday-team/socket', {
    headers: { upgrade: 'websocket', ...versionHeader(version) },
  })
}

const UPDATE_REQUIRED: UpdateRequiredRefusal = { problem: 'update-required' }

describe('refusing an app below the minimum version', () => {
  it.each([
    ['a route that needs a session', readMe],
    ['a route open before sign-in', listChurches],
    ['the channel socket upgrade', upgradeSocket],
  ])('answers 426 update-required on %s', async (_route, send) => {
    setMinimumAppVersion('2.0.0')

    const response = await send('1.9.9')

    expect(response.status).toBe(426)
    expect(await response.json()).toEqual(UPDATE_REQUIRED)
  })

  it('answers 426 to a pre-release of the minimum version', async () => {
    setMinimumAppVersion('2.0.0')

    expect((await readMe('2.0.0-beta.1')).status).toBe(426)
  })
})

describe('letting every other request through', () => {
  it.each([
    ['the minimum version itself', '2.0.0'],
    ['a version above the minimum', '2.10.0'],
    ['no version header, as curl and the OAuth redirects send', null],
    ['a version that does not parse as semver', '2.0'],
  ])('passes %s', async (_label, version) => {
    setMinimumAppVersion('2.0.0')

    expect((await readMe(version)).status).toBe(200)
    expect((await listChurches(version)).status).toBe(200)
    const socket = await acceptSocket(await upgradeSocket(version), 'sunday-team')
    socket.close()
  })

  // A minimum that is not a semver string reads as none, so a typo never locks every app out.
  it.each([
    ['no minimum is set', undefined],
    ['the minimum is not semver', '2.0'],
    ['the minimum is not a string', 2],
  ])('passes an old version while %s', async (_label, minimum) => {
    setMinimumAppVersion(minimum)

    expect((await readMe('0.0.1')).status).toBe(200)
    expect((await listChurches('0.0.1')).status).toBe(200)
    const socket = await acceptSocket(await upgradeSocket('0.0.1'), 'sunday-team')
    socket.close()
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
