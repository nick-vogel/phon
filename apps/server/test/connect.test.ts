import { env } from 'cloudflare:workers'
import type { ChurchList, Member, SignInSession } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { REGISTRY_NAME } from '../src/registry-name.ts'
import { enterBirthdate, readBirthdate, registerDevice, seedChurch } from './support/church.ts'
import { fetchDeployed, runScheduled } from './support/deployed.ts'
import { EXPO_PUSH_ENDPOINT, fakeExpoPush, tokenOf } from './support/expo-push.ts'
import {
  asSession,
  connectChurch,
  connectSyncAccount,
  pcoChurchId,
  seenByApp,
  signIn,
} from './support/flows.ts'
import { network } from './support/network.ts'
import { birthdateFor, fakePeople } from './support/people.ts'
import {
  fakePlanningCenter,
  newOrganizationId,
  PLANNING_CENTER,
  pkce,
  randomPart,
  TEST_CLIENT,
} from './support/planning-center.ts'
import { fakeServices } from './support/services.ts'

describe('starting to connect the sync account', () => {
  it("sends the browser to Planning Center's authorize page for the sync account's scopes", async () => {
    const { challenge } = await pkce()
    const state = randomPart()
    const nonce = randomPart()

    const response = await fetchDeployed(
      `/connect/start?code_challenge=${challenge}&state=${state}&nonce=${nonce}`,
    )

    expect(response.status).toBe(302)
    const location = new URL(response.headers.get('location') ?? '')
    expect(`${location.origin}${location.pathname}`).toBe(`${PLANNING_CENTER}/oauth/authorize`)
    expect(Object.fromEntries(location.searchParams)).toEqual({
      client_id: TEST_CLIENT.id,
      redirect_uri: 'https://phon.test/connect/callback',
      response_type: 'code',
      scope: 'openid people services groups',
      prompt: 'select_account',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    })
  })

  it('refuses a start with no PKCE challenge', async () => {
    const response = await fetchDeployed(
      `/connect/start?state=${randomPart()}&nonce=${randomPart()}`,
    )

    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
  })

  it('sends the code and the state back to the app at phon://connect, and nothing else', async () => {
    const response = await fetchDeployed(
      '/connect/callback?code=the-code&state=the-state&scope=openid&extra=dropped',
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('phon://connect?code=the-code&state=the-state')
  })
})

/** One Services team, so a sync that reads Services has something to read. */
const ONE_TEAM = [
  {
    id: '11',
    name: 'Worship',
    members: [{ id: 'ana', name: 'Ana Ortiz' }],
    leaders: [{ id: 'ana', name: 'Ana Ortiz' }],
  },
]

/** The Services calls the sync made, with the bearer token each carried. */
function servicesCalls(): Array<{ url: string; authorization: string | undefined }> {
  return network
    .calls()
    .filter((call) => call.url.startsWith(`${PLANNING_CENTER}/services/`))
    .map((call) => ({ url: call.url, authorization: call.headers.authorization }))
}

describe('connecting the sync account', () => {
  it('stores the connection for an organization administrator, and the next sync reads with it', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    fakeServices(planningCenter, { syncPersonId: 'sync', teams: ONE_TEAM })

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await runScheduled()

    expect(run.session.status).toBe(204)
    expect(run.session.headers.get('cache-control')).toBe('no-store')
    expect(run.sessionBody).toBe('')
    const calls = servicesCalls()
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.authorization).toBe(`Bearer ${planningCenter.accessTokenOf('sync')}`)
    }
  })

  it('never shows the app a Planning Center token', async () => {
    const planningCenter = fakePlanningCenter()

    const run = await connectSyncAccount(planningCenter, {
      organizationId: newOrganizationId(),
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect(planningCenter.issuedTokens()).toHaveLength(3)
    const seen = seenByApp(run)
    for (const issued of planningCenter.issuedTokens()) expect(seen).not.toContain(issued)
  })

  it('refuses a person who is not an organization administrator, and stores nothing', async () => {
    const planningCenter = fakePlanningCenter()
    fakeServices(planningCenter, { syncPersonId: 'volunteer', teams: ONE_TEAM })

    const run = await connectSyncAccount(planningCenter, {
      organizationId: newOrganizationId(),
      personId: 'volunteer',
      administrator: false,
    })
    await runScheduled()

    expect(run.session.status).toBe(403)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'not-administrator' })
    const seen = seenByApp(run)
    for (const issued of planningCenter.issuedTokens()) expect(seen).not.toContain(issued)
    expect(servicesCalls()).toEqual([])
  })

  it('refuses a refused exchange, and stores nothing', async () => {
    const planningCenter = fakePlanningCenter()
    fakeServices(planningCenter, { syncPersonId: 'sync', teams: ONE_TEAM })

    const run = await connectSyncAccount(
      planningCenter,
      { organizationId: newOrganizationId(), personId: 'sync', administrator: true },
      (request) => ({ ...request, codeVerifier: 'x'.repeat(43) }),
    )
    await runScheduled()

    expect(run.session.status).toBe(400)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'connect-failed' })
    expect(servicesCalls()).toEqual([])
  })

  it('refuses an ID token for another application', async () => {
    const planningCenter = fakePlanningCenter()

    const run = await connectSyncAccount(planningCenter, {
      organizationId: newOrganizationId(),
      personId: 'sync',
      administrator: true,
      claims: { aud: 'someone-elses-client' },
    })

    expect(run.session.status).toBe(400)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'connect-failed' })
  })

  it('keeps the earlier connection when someone who is not an administrator tries to replace it', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    fakeServices(planningCenter, { syncPersonId: 'sync', teams: ONE_TEAM })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    const replace = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'volunteer',
      administrator: false,
    })
    await runScheduled()

    expect(replace.session.status).toBe(403)
    const calls = servicesCalls()
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.authorization).toBe(`Bearer ${planningCenter.accessTokenOf('sync')}`)
    }
  })

  it('replaces the connection when another administrator connects', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'first',
      administrator: true,
    })
    fakeServices(planningCenter, { syncPersonId: 'second', teams: ONE_TEAM })

    const replace = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'second',
      administrator: true,
    })
    await runScheduled()

    expect(replace.session.status).toBe(204)
    const calls = servicesCalls()
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.authorization).toBe(`Bearer ${planningCenter.accessTokenOf('second')}`)
    }
  })
})

/** The connected-church list, as anyone sees it before they sign in. */
async function listChurches(): Promise<ChurchList> {
  const response = await fetchDeployed('/churches')
  expect(response.status).toBe(200)
  return (await response.json()) as ChurchList
}

describe("connecting the sync account, and the church's name", () => {
  it("stores the church's Planning Center name, read with the sync account's token and the User-Agent", async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    planningCenter.renameOrganization(organizationId, 'Riverside Chapel')

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect((await listChurches()).churches).toEqual([
      { churchId: pcoChurchId(organizationId), name: 'Riverside Chapel' },
    ])
    const reads = network
      .calls()
      .filter((call) => new URL(call.url).pathname === '/people/v2')
      .map((call) => ({
        authorization: call.headers.authorization,
        userAgent: call.headers['user-agent'],
      }))
    expect(reads).toEqual([
      {
        authorization: `Bearer ${planningCenter.accessTokenOf('sync')}`,
        userAgent: 'Phon (https://phon.chat)',
      },
    ])
  })

  it('still connects when the name read fails, and leaves the church out of the list', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    planningCenter.failOrganizationReads(1)

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect((await listChurches()).churches).toEqual([])
  })

  it('lists the church in the registry before it reads the name, so a connect dropped during the read leaves it listed', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const listedWhenRead: boolean[] = []
    network.stubPath('GET', `${PLANNING_CENTER}/people/v2`, async () => {
      listedWhenRead.push((await registered(churchId)) !== undefined)
      return Response.json({
        data: {
          type: 'Organization',
          id: String(organizationId),
          attributes: { name: 'Riverside Chapel' },
        },
      })
    })

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect(listedWhenRead).toEqual([true])
    expect(await registered(churchId)).toEqual({ churchId, name: 'Riverside Chapel' })
  })

  it('answers at once when the name read is rate limited, with the church listed and its name left to the next tick', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    planningCenter.throttleOrganizationReads(['20'])
    const before = Date.now()

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect(Date.now() - before).toBeLessThan(5000)
    expect(organizationReads()).toBe(1)
    expect(await registered(churchId)).toEqual({ churchId, name: null })
  })

  it('answers at once when the name read reports the rate limit reached, rather than waiting out the period', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    planningCenter.renameOrganization(organizationId, 'Riverside Chapel')
    planningCenter.reachRateLimitOnOrganizationReads(1)
    const before = Date.now()

    const run = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })

    expect(run.session.status).toBe(204)
    expect(Date.now() - before).toBeLessThan(5000)
    expect(await registered(churchId)).toEqual({ churchId, name: 'Riverside Chapel' })
  })
})

/** A church's entry in the church registry, read straight from it, or undefined when it is not listed. */
async function registered(
  churchId: string,
): Promise<{ churchId: string; name: string | null } | undefined> {
  const churches = await env.CHURCH_REGISTRY.getByName(REGISTRY_NAME).churches()
  return churches.find((church) => church.churchId === churchId)
}

/** How many organization reads (`GET /people/v2`) went out. */
function organizationReads(): number {
  return network.calls().filter((call) => new URL(call.url).pathname === '/people/v2').length
}

describe('starting to connect a church', () => {
  it("sends the browser to Planning Center's authorize page for the person's own account and People", async () => {
    const { challenge } = await pkce()
    const state = randomPart()
    const nonce = randomPart()

    const response = await fetchDeployed(
      `/auth/connect/start?code_challenge=${challenge}&state=${state}&nonce=${nonce}`,
    )

    expect(response.status).toBe(302)
    const location = new URL(response.headers.get('location') ?? '')
    expect(`${location.origin}${location.pathname}`).toBe(`${PLANNING_CENTER}/oauth/authorize`)
    expect(Object.fromEntries(location.searchParams)).toEqual({
      client_id: TEST_CLIENT.id,
      redirect_uri: 'https://phon.test/auth/callback',
      response_type: 'code',
      scope: 'openid people',
      prompt: 'select_account',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    })
  })

  it('refuses a start with no PKCE challenge', async () => {
    const response = await fetchDeployed(
      `/auth/connect/start?state=${randomPart()}&nonce=${randomPart()}`,
    )

    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
  })
})

/** The church's view of a person through a Phon session: who `/me` says they are. */
async function meWith(token: string): Promise<Member> {
  const response = await asSession(token, '/me')
  expect(response.status).toBe(200)
  return (await response.json()) as Member
}

describe('connecting a church, which names its first admin', () => {
  it('makes a Planning Center administrator the first admin of a church Phon has never seen, and an adult once the church has synced', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    fakeServices(planningCenter, { syncPersonId: 'sync', teams: [] })

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
      claims: { name: 'Ana Ortiz' },
    })

    expect(run.session.status).toBe(200)
    expect(run.session.headers.get('cache-control')).toBe('no-store')
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    const sync = await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    expect(sync.session.status).toBe(204)
    await runScheduled()

    expect(await meWith(token)).toEqual({
      personId: 'ana',
      name: 'Ana Ortiz',
      role: 'admin',
      canCreate: ['open', 'private'],
      canAssignRoles: true,
      canReadOversight: true,
      canMarkUrgent: true,
      canManageBirthdates: true,
      canModerate: true,
      avatar: null,
      flags: { ops_gif_search: false },
    })
  })

  it('makes a person the sync already knows the first admin, keeping their name', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    await seedChurch({
      churchId: pcoChurchId(organizationId),
      people: [{ personId: 'ana', name: 'Ana Ortiz' }],
      channels: [],
    })

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
      claims: { name: 'A. Ortiz' },
    })

    expect(run.session.status).toBe(200)
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    expect(await meWith(token)).toMatchObject({ name: 'Ana Ortiz', role: 'admin' })
  })

  it('lets the first admin make another person a chat admin and then an admin', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    await seedChurch({
      churchId: pcoChurchId(organizationId),
      people: [{ personId: 'ben', name: 'Ben Okafor' }],
      channels: [],
    })
    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
    })
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    const benSession = JSON.parse(
      (await signIn(planningCenter, { organizationId, personId: 'ben' })).sessionBody,
    ) as SignInSession

    for (const role of ['chat-admin', 'admin'] as const) {
      const set = await asSession(token, '/people/ben/role', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      expect(set.status).toBe(204)
      expect((await meWith(benSession.token)).role).toBe(role)
    }
  })

  it('refuses a person who is not a Planning Center administrator, and grants nothing', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    await seedChurch({
      churchId: pcoChurchId(organizationId),
      people: [{ personId: 'cy', name: 'Cy Park' }],
      channels: [],
    })

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'cy',
      administrator: false,
    })

    expect(run.session.status).toBe(403)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'not-administrator' })
    const later = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token } = JSON.parse(later.sessionBody) as SignInSession
    expect(await meWith(token)).toMatchObject({ role: 'member', canAssignRoles: false })
  })

  it('leaves a stranger refused by a non-administrator connect still unknown', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'cy',
      administrator: false,
    })
    const later = await signIn(planningCenter, { organizationId, personId: 'cy' })

    expect(run.session.status).toBe(403)
    expect(later.session.status).toBe(403)
    expect(JSON.parse(later.sessionBody)).toEqual({ problem: 'not-known' })
  })

  it('never makes anyone an admin of another church', async () => {
    const planningCenter = fakePlanningCenter()
    const a = newOrganizationId()
    const b = newOrganizationId()
    await seedChurch({
      churchId: pcoChurchId(b),
      people: [{ personId: 'ana', name: 'Ana in church B' }],
      channels: [],
    })

    await connectChurch(planningCenter, { organizationId: a, personId: 'ana', administrator: true })

    const inB = await signIn(planningCenter, { organizationId: b, personId: 'ana' })
    const { token } = JSON.parse(inB.sessionBody) as SignInSession
    expect(await meWith(token)).toMatchObject({ name: 'Ana in church B', role: 'member' })
    const bAdmin = await connectChurch(planningCenter, {
      organizationId: b,
      personId: 'bea',
      administrator: true,
    })
    expect(bAdmin.session.status).toBe(200)
  })

  it('never shows the app a Planning Center token, and sends the User-Agent on every call', async () => {
    const planningCenter = fakePlanningCenter()

    const run = await connectChurch(planningCenter, {
      organizationId: newOrganizationId(),
      personId: 'ana',
      administrator: true,
    })

    expect(run.session.status).toBe(200)
    expect(planningCenter.issuedTokens()).toHaveLength(3)
    const seen = seenByApp(run)
    for (const issued of planningCenter.issuedTokens()) expect(seen).not.toContain(issued)
    const calls = network.calls().filter((call) => call.url.startsWith(PLANNING_CENTER))
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/oauth/token',
      '/people/v2/me',
    ])
    for (const call of calls) expect(call.headers['user-agent']).toBe('Phon (https://phon.chat)')
  })

  it('refuses a refused exchange with sign-in-failed, and grants nothing', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()

    const run = await connectChurch(
      planningCenter,
      { organizationId, personId: 'ana', administrator: true },
      (request) => ({ ...request, codeVerifier: 'x'.repeat(43) }),
    )
    const later = await connectChurch(planningCenter, {
      organizationId,
      personId: 'bea',
      administrator: true,
    })

    expect(run.session.status).toBe(400)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'sign-in-failed' })
    expect(later.session.status).toBe(200)
  })

  it('answers 405 for a method other than POST', async () => {
    expect((await fetchDeployed('/auth/connect')).status).toBe(405)
  })
})

/**
 * A church whose first admin is Ana, connected through "Connect your church", with Ben and Cy known
 * to it as members and everyone's device registered: Ana's, Ben's and Cy's.
 */
async function churchWithAdmin() {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  const churchId = pcoChurchId(organizationId)
  await seedChurch({
    churchId,
    people: [
      { personId: 'ben', name: 'Ben Okafor' },
      { personId: 'cy', name: 'Cy Park' },
    ],
    channels: [],
  })
  const ana = await connectChurch(planningCenter, {
    organizationId,
    personId: 'ana',
    administrator: true,
    claims: { name: 'Ana Ortiz' },
  })
  expect(ana.session.status).toBe(200)
  const anaToken = (JSON.parse(ana.sessionBody) as SignInSession).token
  for (const personId of ['ana', 'ben', 'cy']) {
    expect((await registerDevice(churchId, personId, tokenOf(personId))).status).toBe(204)
  }
  return { planningCenter, organizationId, churchId, anaToken }
}

/** A person's role, through a fresh Planning Center sign-in, or the sign-in's status when refused. */
async function roleOf(
  planningCenter: ReturnType<typeof fakePlanningCenter>,
  organizationId: number,
  personId: string,
): Promise<Member['role'] | number> {
  const run = await signIn(planningCenter, { organizationId, personId })
  if (run.session.status !== 200) return run.session.status
  return (await meWith((JSON.parse(run.sessionBody) as SignInSession).token)).role
}

describe('connecting a church that already has an admin', () => {
  it('adds a Planning Center administrator as another admin, keeps the admin there, and alerts her by name', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, organizationId, anaToken } = await churchWithAdmin()

    const ben = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ben',
      administrator: true,
      claims: { name: 'B. Okafor' },
    })

    expect(ben.session.status).toBe(200)
    const benToken = (JSON.parse(ben.sessionBody) as SignInSession).token
    expect(await meWith(benToken)).toMatchObject({ name: 'Ben Okafor', role: 'admin' })
    expect(await meWith(anaToken)).toMatchObject({ role: 'admin' })
    const pushes = expo.pushes()
    expect(pushes.map((push) => push.to)).toEqual([tokenOf('ana')])
    expect(pushes[0]?.body).toContain('Ben Okafor')
    expect(pushes[0]).toMatchObject({
      data: { type: 'new-admin', personId: 'ben' },
      interruptionLevel: 'active',
      channelId: 'messages',
    })
  })

  it('alerts every admin from before the connect, and no one else, when there are several', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, organizationId, anaToken } = await churchWithAdmin()
    const made = await asSession(anaToken, '/people/cy/role', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    })
    expect(made.status).toBe(204)

    const eve = await connectChurch(planningCenter, {
      organizationId,
      personId: 'eve',
      administrator: true,
      claims: { name: 'Eve Lindqvist' },
      birthdate: birthdateFor(30),
    })

    expect(eve.session.status).toBe(200)
    expect(await roleOf(planningCenter, organizationId, 'eve')).toBe('admin')
    expect(await roleOf(planningCenter, organizationId, 'ana')).toBe('admin')
    expect(await roleOf(planningCenter, organizationId, 'cy')).toBe('admin')
    expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('member')
    const pushes = expo.pushes()
    expect(pushes.map((push) => push.to).sort()).toEqual([tokenOf('ana'), tokenOf('cy')])
    for (const push of pushes) expect(push.body).toContain('Eve Lindqvist')
  })

  it('refuses a person who is not a Planning Center administrator: no role, no session, no alert', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, organizationId } = await churchWithAdmin()

    const ben = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ben',
      administrator: false,
    })

    expect(ben.session.status).toBe(403)
    expect(JSON.parse(ben.sessionBody)).toEqual({ problem: 'not-administrator' })
    expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('member')
    expect(expo.pushes()).toEqual([])
  })

  it('signs a current admin who connects again in, and changes and alerts nothing', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, organizationId, anaToken } = await churchWithAdmin()
    await asSession(anaToken, '/people/cy/role', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    })

    const again = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
      claims: { name: 'Someone Else' },
    })

    expect(again.session.status).toBe(200)
    const token = (JSON.parse(again.sessionBody) as SignInSession).token
    expect(await meWith(token)).toMatchObject({ name: 'Ana Ortiz', role: 'admin' })
    expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('member')
    expect(expo.pushes()).toEqual([])
  })

  it('keeps the new admin when the alert fails, and logs no name or person ID', async () => {
    network.stub('POST', EXPO_PUSH_ENDPOINT, () => {
      throw new TypeError('Network connection lost')
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { planningCenter, organizationId } = await churchWithAdmin()

      const ben = await connectChurch(planningCenter, {
        organizationId,
        personId: 'ben',
        administrator: true,
      })

      expect(ben.session.status).toBe(200)
      expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('admin')
      const lines = logged.mock.calls.map((call) => call.map(String).join(' '))
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        expect(line).not.toMatch(/ben|Ben Okafor|ana|Ana Ortiz/)
      }
    } finally {
      logged.mockRestore()
    }
  })
})

describe('connecting a church and the age rule', () => {
  it('refuses a person Planning Center People marks as a child or holds a birthdate under 13 for, and changes nothing', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, organizationId } = await churchWithAdmin()

    const child = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ben',
      administrator: true,
      child: true,
    })
    const young = await connectChurch(planningCenter, {
      organizationId,
      personId: 'cy',
      administrator: true,
      birthdate: birthdateFor(12),
    })

    for (const run of [child, young]) {
      expect(run.session.status).toBe(403)
      expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'not-eligible' })
    }
    expect(await roleOf(planningCenter, organizationId, 'ben')).toBe('member')
    expect(await roleOf(planningCenter, organizationId, 'cy')).toBe('member')
    expect(expo.pushes()).toEqual([])
  })

  it('refuses a person the age rule took out of Phon, even once Planning Center says otherwise', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const dot = { id: 'dot', name: 'Dot Mensah', birthdate: null }
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '21', name: 'Welcome', members: [dot], leaders: [] }],
    })
    fakePeople(planningCenter, {
      syncPersonId: 'sync',
      personIds: ['dot'],
      onBirthdate: (personId, birthdate) => services.setBirthdate(personId, birthdate),
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await runScheduled()
    expect((await enterBirthdate(churchId, 'dot', birthdateFor(11))).status).toBe(200)
    expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'dot',
      administrator: true,
      birthdate: birthdateFor(30),
    })

    expect(run.session.status).toBe(403)
    expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'not-eligible' })
    expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)
  })

  it('refuses a person the age rule took out while a sync was running, which had read them before', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const dot = { id: 'dot', name: 'Dot Mensah', birthdate: null }
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '21', name: 'Welcome', members: [dot], leaders: [] }],
    })
    fakePeople(planningCenter, {
      syncPersonId: 'sync',
      personIds: ['dot'],
      onBirthdate: (personId, birthdate) => services.setBirthdate(personId, birthdate),
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await runScheduled()

    // The sync has read Services, with dot on a team, once it asks for the Group types.
    const held = network.holdNextPath('GET', `${PLANNING_CENTER}/groups/v2/group_types`)
    const sync = runScheduled()
    await held.reached
    try {
      expect((await enterBirthdate(churchId, 'dot', birthdateFor(11))).status).toBe(200)
    } finally {
      held.release()
      await sync
    }

    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'dot',
      administrator: true,
      birthdate: birthdateFor(30),
    })
    expect(run.session.status).toBe(403)
    expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)
  })

  it('takes back a person the age rule took out once a sync finds them on the roster with a corrected birthdate', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const dot = { id: 'dot', name: 'Dot Mensah', birthdate: birthdateFor(30) }
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '21', name: 'Welcome', members: [dot], leaders: [] }],
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await runScheduled()
    await env.CHURCH_DIRECTORY.getByName(churchId).recordBirthdate(
      churchId,
      'dot',
      birthdateFor(11),
    )
    expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)

    services.setBirthdate('dot', birthdateFor(30))
    await runScheduled()
    const run = await connectChurch(planningCenter, {
      organizationId,
      personId: 'dot',
      administrator: true,
      birthdate: birthdateFor(30),
    })

    expect(run.session.status).toBe(200)
    expect(await roleOf(planningCenter, organizationId, 'dot')).toBe('admin')
  })

  it.each([
    ['an adult by', 'active', { birthdate: birthdateFor(40), child: false }, 200],
    ['still under 13 by', 'active', { birthdate: birthdateFor(12), child: false }, 403],
    ['marked a child by', 'active', { birthdate: birthdateFor(40), child: true }, 403],
    ['of no birthdate in', 'active', { birthdate: null, child: false }, 403],
    ['no longer active in', 'inactive', { birthdate: birthdateFor(40), child: false }, 403],
  ] as const)(
    'answers an administrator on no team whom the age rule took out, %s the People profile a sync reads',
    async (_who, status, profile, expected) => {
      const planningCenter = fakePlanningCenter()
      const organizationId = newOrganizationId()
      const churchId = pcoChurchId(organizationId)
      fakeServices(planningCenter, {
        syncPersonId: 'sync',
        teams: [
          {
            id: '21',
            name: 'Welcome',
            members: [{ id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(30) }],
            leaders: [],
          },
        ],
      })
      await connectSyncAccount(planningCenter, {
        organizationId,
        personId: 'sync',
        administrator: true,
      })
      const connectAsDot = (birthdate: string | null) =>
        connectChurch(planningCenter, {
          organizationId,
          personId: 'dot',
          administrator: true,
          birthdate,
        })
      expect((await connectAsDot(null)).session.status).toBe(200)
      // Planning Center holds a wrong birthdate for dot, which their own entry finds.
      fakePeople(planningCenter, {
        syncPersonId: 'sync',
        personIds: ['dot'],
        held: { dot: birthdateFor(10) },
      })
      expect((await enterBirthdate(churchId, 'dot', birthdateFor(40))).status).toBe(409)

      planningCenter.holdProfile('dot', status, profile)
      await runScheduled()

      // The sync lets no one back in by itself, only by connecting the church.
      expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)
      expect((await connectAsDot(birthdateFor(40))).session.status).toBe(expected)
    },
  )

  it.each([
    ['holds a birthdate under 18 for', birthdateFor(15), undefined],
    ['holds an adult birthdate for, while Phon has one under 18', birthdateFor(30), 'on file'],
    ['holds no birthdate for, nor does Phon', null, undefined],
  ])(
    'refuses to add a person Planning Center People %s, and changes nothing',
    async (_who, birthdate, onFile) => {
      const expo = fakeExpoPush()
      const { planningCenter, organizationId } = await churchWithAdmin()
      await seedChurch({
        churchId: pcoChurchId(organizationId),
        people: [
          {
            personId: 'tia',
            name: 'Tia Brandt',
            birthdate: onFile === undefined ? null : birthdateFor(15),
          },
        ],
        channels: [],
      })

      const run = await connectChurch(planningCenter, {
        organizationId,
        personId: 'tia',
        administrator: true,
        birthdate,
      })

      expect(run.session.status).toBe(403)
      expect(JSON.parse(run.sessionBody)).toEqual({ problem: 'not-eligible' })
      expect(await roleOf(planningCenter, organizationId, 'tia')).toBe('member')
      expect(expo.pushes()).toEqual([])
    },
  )

  it('makes a person of no birthdate the first admin of a church, and refuses one of 17', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()

    const young = await connectChurch(planningCenter, {
      organizationId,
      personId: 'tia',
      administrator: true,
      birthdate: birthdateFor(17),
    })
    const first = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
      birthdate: null,
    })

    expect(young.session.status).toBe(403)
    expect(JSON.parse(young.sessionBody)).toEqual({ problem: 'not-eligible' })
    expect(first.session.status).toBe(200)
    const { token } = JSON.parse(first.sessionBody) as SignInSession
    expect(await meWith(token)).toMatchObject({ role: 'admin' })
  })

  it('refuses an administrator who comes back with no birthdate beside an admin, whatever was on file before they left', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const birthdate = birthdateFor(30)
    const ivy = { organizationId, personId: 'ivy', administrator: true, birthdate }
    fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [
        {
          id: '11',
          name: 'Worship',
          members: [
            { id: 'ana', name: 'Ana Ortiz', birthdate },
            { id: 'bo', name: 'Bo Kim', birthdate },
          ],
          leaders: [],
        },
      ],
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await connectChurch(planningCenter, { ...ivy, personId: 'ana' })
    await connectChurch(planningCenter, ivy)
    planningCenter.holdProfile('ivy', 'active', { birthdate })
    await runScheduled()
    expect((await readBirthdate(churchId, 'ivy')).birthdate).toBe(birthdate)
    planningCenter.holdProfile('ivy', 'inactive', { birthdate })
    await runScheduled()

    planningCenter.holdProfile('ivy', 'active', { birthdate: null })
    const back = await connectChurch(planningCenter, { ...ivy, birthdate: null })

    expect(back.session.status).toBe(403)
    expect(JSON.parse(back.sessionBody)).toEqual({ problem: 'not-eligible' })
  })

  it.each([
    { now: 'an adult birthdate', held: birthdateFor(40), beside: false, status: 200 },
    { now: 'an adult birthdate', held: birthdateFor(40), beside: true, status: 200 },
    { now: 'one under 18', held: birthdateFor(17), beside: false, status: 403 },
    { now: 'none', held: null, beside: false, status: 403 },
  ])(
    'answers $status to an administrator who left with a birthdate of 15 on file, once Planning Center holds $now (beside an admin: $beside)',
    async ({ held, beside, status }) => {
      const planningCenter = fakePlanningCenter()
      const organizationId = newOrganizationId()
      const churchId = pcoChurchId(organizationId)
      const ana = { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(30) }
      fakeServices(planningCenter, {
        syncPersonId: 'sync',
        teams: [{ id: '21', name: 'Welcome', members: [ana], leaders: [] }],
      })
      await connectSyncAccount(planningCenter, {
        organizationId,
        personId: 'sync',
        administrator: true,
      })
      const connect = (personId: string, birthdate: string | null) =>
        connectChurch(planningCenter, { organizationId, personId, administrator: true, birthdate })
      if (beside) expect((await connect('ana', birthdateFor(30))).session.status).toBe(200)
      expect((await connect('dot', birthdateFor(40))).session.status).toBe(200)
      // A wrong birthdate in Planning Center makes dot a member on one sync, and the next one takes
      // out a member on no team.
      planningCenter.holdProfile('dot', 'active', { birthdate: birthdateFor(15) })
      await runScheduled()
      expect((await readBirthdate(churchId, 'dot')).birthdate).toBe(birthdateFor(15))
      await runScheduled()
      expect(await roleOf(planningCenter, organizationId, 'dot')).toBe(403)

      planningCenter.holdProfile('dot', 'active', { birthdate: held })
      await runScheduled()

      expect((await connect('dot', held)).session.status).toBe(status)
    },
  )

  it.each([
    {
      returning: 'with no birthdate, once People no longer marks them a child',
      left: { status: 'active', child: true },
    },
    {
      returning: 'with no birthdate, once their People profile is active again',
      left: { status: 'inactive', child: false },
    },
  ] as const)(
    'gives an admin who comes back $returning neither the birthdate nor the photo from before they left',
    async ({ left }) => {
      const planningCenter = fakePlanningCenter()
      const organizationId = newOrganizationId()
      const churchId = pcoChurchId(organizationId)
      const avatar = 'https://avatars.planningcenteronline.com/uploads/person/ivy-1/avatar.jpg'
      const ivy = { organizationId, personId: 'ivy', administrator: true }
      const members = ['ana', 'bo', 'cy'].map((id) => ({ id, name: `Member ${id}` }))
      fakeServices(planningCenter, {
        syncPersonId: 'sync',
        teams: [{ id: '11', name: 'Worship', members, leaders: [] }],
      })
      await connectSyncAccount(planningCenter, {
        organizationId,
        personId: 'sync',
        administrator: true,
      })
      const first = await connectChurch(planningCenter, ivy)
      const before = (JSON.parse(first.sessionBody) as SignInSession).token
      planningCenter.holdProfile('ivy', 'active', { birthdate: birthdateFor(30), avatar })
      await runScheduled()
      expect(await meWith(before)).toMatchObject({ avatar, canCreate: ['open', 'private'] })
      const created = await asSession(before, '/channels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Staff', kind: 'private', memberIds: ['ana', 'bo', 'cy'] }),
      })
      const { id: staff } = (await created.json()) as { id: string }
      planningCenter.holdProfile('ivy', left.status, {
        birthdate: birthdateFor(30),
        avatar,
        child: left.child,
      })
      await runScheduled()
      expect((await asSession(before, '/me')).status).toBe(401)

      planningCenter.holdProfile('ivy', 'active', { birthdate: null, avatar })
      const back = await connectChurch(planningCenter, { ...ivy, birthdate: null })

      expect(back.session.status).toBe(200)
      const token = (JSON.parse(back.sessionBody) as SignInSession).token
      expect(await meWith(token)).toMatchObject({ role: 'admin', avatar: null, canCreate: [] })
      expect((await asSession(token, `/channels/${staff}/messages`)).status).toBe(404)
      expect(await readBirthdate(churchId, 'ivy')).toMatchObject({
        birthdate: null,
        ageGroup: 'minor',
      })
    },
  )
})
