import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import type { ChannelList, ChannelSummary, Member, Role, SignInSession } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { channelObjectName, HOLDER_HEADERS } from '../src/channel.ts'
import type { ChurchDirectory } from '../src/church-directory.ts'
import { syncAllChurches, syncChurch } from '../src/roster-sync.ts'
import { envWithDirectory, envWithFailingEvict, passThrough } from './support/bindings.ts'
import {
  acceptSocket,
  asMember,
  enterBirthdate,
  listChannels,
  openSocket,
  postFrame,
  readBirthdate,
  readHistory,
  readMe,
  registerDevice,
  seedChurch,
} from './support/church.ts'
import { runScheduled } from './support/deployed.ts'
import { fakeExpoPush, tokenOf } from './support/expo-push.ts'
import {
  asSession,
  connectChurch,
  connectSyncAccount,
  pcoChurchId,
  signIn,
} from './support/flows.ts'
import { network } from './support/network.ts'
import { birthdateFor } from './support/people.ts'
import {
  type FakePlanningCenterOptions,
  fakePlanningCenter,
  fastForwardSecondWaits,
  newOrganizationId,
  PLANNING_CENTER,
} from './support/planning-center.ts'
import { type FakeServicesOptions, type FakeTeam, fakeServices } from './support/services.ts'

const ana = { id: 'ana', name: 'Ana Ortiz' }
const bo = { id: 'bo', name: 'Bo Lindqvist' }
const cy = { id: 'cy', name: 'Cy Park' }
const dee = { id: 'dee', name: 'Dee Mensah' }
const eli = { id: 'eli', name: 'Eli Brandt' }
const fay = { id: 'fay', name: 'Fay Okafor' }
const gus = { id: 'gus', name: 'Gus Ferreira' }
const hal = { id: 'hal', name: 'Hal Nakamura', archived: true }
const ivo = { id: 'ivo', name: 'Ivo Petrov' }
const jun = { id: 'jun', name: 'Jun Sato' }

/**
 * Four Services teams. Kids has three members, so its people span two of the fake's pages, and
 * its leader Fay is not listed among its people. Old is archived, and Hal's Services profile is.
 * Every live team has at least three people, the fewest a team channel opens with, and Worship
 * keeps three when one leaves.
 */
const TEAMS: FakeTeam[] = [
  { id: '11', name: 'Worship', members: [ana, bo, ivo, jun], leaders: [ana] },
  { id: '12', name: 'Kids', members: [cy, dee, eli], leaders: [fay] },
  { id: '13', name: 'Old', members: [gus], leaders: [], archived: true },
  { id: '14', name: 'Parking', members: [ana, bo, hal, ivo], leaders: [ivo] },
]

/** Everyone on a live team, as person IDs. */
const SERVING = ['ana', 'bo', 'cy', 'dee', 'eli', 'fay', 'ivo', 'jun']

/** A fresh Planning Center organization whose sync account an administrator has connected. */
async function connectedChurch(
  teams: FakeTeam[] = TEAMS,
  options: {
    planningCenter?: FakePlanningCenterOptions
    rateLimit?: FakeServicesOptions['rateLimit']
  } = {},
) {
  const planningCenter = fakePlanningCenter(options.planningCenter)
  const organizationId = newOrganizationId()
  const services = fakeServices(planningCenter, {
    syncPersonId: 'sync',
    teams,
    ...(options.rateLimit === undefined ? {} : { rateLimit: options.rateLimit }),
  })
  const connect = await connectSyncAccount(planningCenter, {
    organizationId,
    personId: 'sync',
    administrator: true,
  })
  expect(connect.session.status).toBe(204)
  return { planningCenter, services, organizationId, churchId: pcoChurchId(organizationId) }
}

/** The status of a person's request for a channel's history. */
async function historyStatus(churchId: string, personId: string, channelId: string) {
  return (await asMember(churchId, personId, `/channels/${channelId}/messages`)).status
}

/** The IDs of the channels of one kind a person lists. */
async function listedOfKind(churchId: string, personId: string, kind: string): Promise<string[]> {
  const { channels } = await listChannels(churchId, personId)
  return channels
    .filter((channel) => channel.kind === kind)
    .map((channel) => channel.id)
    .sort()
}

/** The Services calls made so far, with their bearer tokens and times. */
function servicesCalls() {
  return network.calls().filter((call) => call.url.startsWith(`${PLANNING_CENTER}/services/`))
}

async function post(churchId: string, personId: string, channelId: string, body: string) {
  const socket = await openSocket(churchId, personId, channelId)
  socket.send({ type: 'send', body })
  await socket.nextFrame()
  socket.close()
}

describe('the roster sync', () => {
  it('makes one team channel per live Services team, open to exactly its members and leaders', async () => {
    const { churchId } = await connectedChurch()

    await runScheduled()

    const expected: Record<string, string[]> = {
      ana: ['team-11', 'team-14'],
      bo: ['team-11', 'team-14'],
      cy: ['team-12'],
      dee: ['team-12'],
      eli: ['team-12'],
      fay: ['team-12'],
      ivo: ['team-11', 'team-14'],
      jun: ['team-11'],
    }
    for (const personId of SERVING) {
      expect(await listedOfKind(churchId, personId, 'team'), personId).toEqual(expected[personId])
      for (const channelId of ['team-11', 'team-12', 'team-13', 'team-14']) {
        const status = expected[personId]?.includes(channelId) ? 200 : 404
        expect(await historyStatus(churchId, personId, channelId), `${personId} ${channelId}`).toBe(
          status,
        )
      }
    }
    const { channels } = await listChannels(churchId, 'bo')
    expect(channels.filter((channel) => channel.kind === 'team')).toEqual([
      {
        id: 'team-14',
        name: 'Parking',
        kind: 'team',
        canPost: true,
        unread: false,
        mentions: 0,
        lastMessage: null,
        alertLevel: 'mentions-and-team-announcements',
      },
      {
        id: 'team-11',
        name: 'Worship',
        kind: 'team',
        canPost: true,
        unread: false,
        mentions: 0,
        lastMessage: null,
        alertLevel: 'mentions-and-team-announcements',
      },
    ])
  })

  it('fills the team leads channel with exactly the Services team leaders', async () => {
    const { churchId } = await connectedChurch()

    await runScheduled()

    for (const personId of SERVING) {
      const leader = ['ana', 'fay', 'ivo'].includes(personId)
      expect(await listedOfKind(churchId, personId, 'team-leads'), personId).toEqual(
        leader ? ['team-leads'] : [],
      )
      expect(await historyStatus(churchId, personId, 'team-leads'), personId).toBe(
        leader ? 200 : 404,
      )
    }
  })

  it('lets a Services team leader post team announcements in their own team channel only, until they stop leading it', async () => {
    const { churchId, services } = await connectedChurch()
    const announce = (channelId: string) =>
      postFrame(churchId, 'ana', channelId, {
        type: 'send',
        body: 'Rehearsal moves to 6:30',
        teamAnnouncement: true,
      })
    const refusal = {
      type: 'error',
      reason: "Only this team's leaders post team announcements here.",
    }

    await runScheduled()

    expect(await announce('team-11')).toMatchObject({
      type: 'message',
      message: { authorId: 'ana', teamAnnouncement: true },
    })
    expect(await announce('team-14')).toEqual(refusal)
    const leads = (await listChannels(churchId, 'ana')).channels.filter((c) => c.leads === true)
    expect(leads.map((channel) => channel.id)).toEqual(['team-11'])

    services.setLeaders('11', [])
    await runScheduled()

    expect(await announce('team-11')).toEqual(refusal)
    expect((await listChannels(churchId, 'ana')).channels.some((c) => c.leads === true)).toBe(false)
  })

  it('puts everyone on any Services team in general, off-topic, prayer-requests and announcements', async () => {
    const { churchId } = await connectedChurch()

    await runScheduled()

    for (const personId of SERVING) {
      const { channels } = await listChannels(churchId, personId)
      expect(
        channels.filter((channel) => channel.kind === 'open' || channel.kind === 'announcements'),
        personId,
      ).toEqual([
        {
          id: 'announcements',
          name: 'announcements',
          kind: 'announcements',
          canPost: false,
          unread: false,
          mentions: 0,
          lastMessage: null,
          alertLevel: 'every-message',
        },
        {
          id: 'general',
          name: 'general',
          kind: 'open',
          canPost: true,
          unread: false,
          mentions: 0,
          lastMessage: null,
          alertLevel: 'mentions',
        },
        {
          id: 'off-topic',
          name: 'off-topic',
          kind: 'open',
          canPost: true,
          unread: false,
          mentions: 0,
          lastMessage: null,
          alertLevel: 'mentions',
        },
        {
          id: 'prayer-requests',
          name: 'prayer-requests',
          kind: 'open',
          canPost: true,
          unread: false,
          mentions: 0,
          lastMessage: null,
          alertLevel: 'mentions',
        },
      ])
      for (const channelId of ['general', 'off-topic', 'prayer-requests', 'announcements']) {
        expect(await historyStatus(churchId, personId, channelId), personId).toBe(200)
      }
    }
    // On an archived team only, or archived in Services: not someone who serves.
    for (const personId of ['gus', 'hal']) {
      expect((await asMember(churchId, personId, '/channels')).status, personId).toBe(404)
      expect(await historyStatus(churchId, personId, 'general'), personId).toBe(404)
    }
  })

  it('takes a team channel and its history from a person removed from the team, live socket included', async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    await post(churchId, 'ana', 'team-11', 'Rehearsal moved to 6')
    const bosSocket = await openSocket(churchId, 'bo', 'team-11')

    services.removeMember('11', 'bo')
    await runScheduled()

    expect(await listedOfKind(churchId, 'bo', 'team')).toEqual(['team-14'])
    expect(await historyStatus(churchId, 'bo', 'team-11')).toBe(404)
    expect(await bosSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    const socketAgain = await asMember(churchId, 'bo', '/channels/team-11/socket', {
      headers: { upgrade: 'websocket' },
    })
    expect(socketAgain.status).toBe(404)
    // Bo still serves on Parking, so he keeps it and the church-wide channels.
    expect(await historyStatus(churchId, 'bo', 'team-14')).toBe(200)
    expect(await historyStatus(churchId, 'bo', 'general')).toBe(200)
    // Ana still reads the team channel and its history.
    const history = await readHistory(churchId, 'ana', 'team-11')
    expect(history.messages.map((message) => message.body)).toEqual(['Rehearsal moved to 6'])
  })

  it("still closes every other lost socket when one channel's eviction fails, and retries that one on the next sync", async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    const bosSocket = await openSocket(churchId, 'bo', 'team-11')
    const cysSocket = await openSocket(churchId, 'cy', 'team-12')

    services.removeMember('11', 'bo')
    services.removeMember('12', 'cy')
    await syncAllChurches(envWithFailingEvict(channelObjectName(churchId, 'team-11')))

    expect(await cysSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await historyStatus(churchId, 'bo', 'team-11')).toBe(404)

    await runScheduled()

    expect(await bosSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
  })

  it('still runs the later sweeps and the closes when an earlier sweep fails, and logs each failure', async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    const bosSocket = await openSocket(churchId, 'bo', 'team-11')
    services.removeMember('11', 'bo')
    const ran: string[] = []
    const failing = (sweep: string) => async (swept: string) => {
      ran.push(`${sweep} ${swept}`)
      throw new Error(`${sweep} is down`)
    }
    const directory = passThrough(env.CHURCH_DIRECTORY.getByName(churchId), {
      pruneSessions: failing('sessions'),
      pruneEmailSignIn: failing('email sign-in'),
      pruneUnder13Birthdates: failing('birthdates'),
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    await syncChurch(envWithDirectory(churchId, directory), churchId)

    const lines = logged.mock.calls.map(([line]) => String(line))
    logged.mockRestore()
    expect(ran).toEqual([
      `sessions ${churchId}`,
      `email sign-in ${churchId}`,
      `birthdates ${churchId}`,
    ])
    expect(await bosSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(lines).toHaveLength(3)
    expect(lines.every((line) => line.includes(churchId))).toBe(true)
  })

  it("keeps a failed eviction's socket open once the person is back on the team by the next sync", async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    const bosSocket = await openSocket(churchId, 'bo', 'team-11')

    services.removeMember('11', 'bo')
    await syncAllChurches(envWithFailingEvict(channelObjectName(churchId, 'team-11')))
    services.addMember('11', bo)
    await runScheduled()

    await post(churchId, 'ana', 'team-11', 'Welcome back')
    expect(await bosSocket.nextFrame()).toMatchObject({
      type: 'message',
      message: { body: 'Welcome back' },
    })
  })

  it("closes a failed eviction's socket once the person returns after leaving the church", async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    const junsSocket = await openSocket(churchId, 'jun', 'team-11')

    services.removeMember('11', 'jun')
    await syncAllChurches(envWithFailingEvict(channelObjectName(churchId, 'team-11')))
    services.addMember('11', jun)
    await runScheduled()

    expect(await junsSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(junsSocket.received()).toEqual([])
  })

  it("closes a failed eviction's socket once the person returns by connecting the church", async () => {
    const { churchId, planningCenter, services, organizationId } = await connectedChurch()
    await runScheduled()
    const junsSocket = await openSocket(churchId, 'jun', 'team-11')

    services.removeMember('11', 'jun')
    await syncAllChurches(envWithFailingEvict(channelObjectName(churchId, 'team-11')))
    const connect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'jun',
      administrator: true,
    })
    expect(connect.session.status).toBe(200)

    expect(await junsSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
  })

  it('refuses a socket the Worker let through just before the person lost the channel', async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    services.removeMember('11', 'bo')
    await runScheduled()

    // What reaches the channel when the sync lands between the Worker's check and its forward.
    const response = await env.CHANNEL.getByName(channelObjectName(churchId, 'team-11')).fetch(
      'https://channel.internal/socket',
      {
        headers: {
          upgrade: 'websocket',
          [HOLDER_HEADERS.churchId]: churchId,
          [HOLDER_HEADERS.channelId]: 'team-11',
          [HOLDER_HEADERS.personId]: 'bo',
        },
      },
    )

    expect(response.status).toBe(404)
    expect(response.webSocket).toBeNull()
  })

  it('takes away a person who left every team: no session works and no new sign-in starts', async () => {
    const { churchId, planningCenter, services, organizationId } = await connectedChurch()
    await runScheduled()
    const first = await signIn(planningCenter, { organizationId, personId: 'eli' })
    expect(first.session.status).toBe(200)
    const { token } = JSON.parse(first.sessionBody) as SignInSession
    expect((await asSession(token, '/me')).status).toBe(200)

    services.removeMember('12', 'eli')
    await runScheduled()

    expect((await asSession(token, '/me')).status).toBe(401)
    expect((await asSession(token, '/channels')).status).toBe(401)
    const again = await signIn(planningCenter, { organizationId, personId: 'eli' })
    expect(again.session.status).toBe(403)
    expect(JSON.parse(again.sessionBody)).toEqual({ problem: 'not-known' })
    // Everyone still on Kids is unaffected.
    expect(await historyStatus(churchId, 'cy', 'team-12')).toBe(200)
  })

  it('never brings back the session or the phone of a person who left and rejoins a team', async () => {
    const expo = fakeExpoPush()
    const { churchId, planningCenter, services, organizationId } = await connectedChurch()
    await runScheduled()
    const first = await signIn(planningCenter, { organizationId, personId: 'eli' })
    const { token } = JSON.parse(first.sessionBody) as SignInSession
    const registered = await asSession(token, '/devices', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: tokenOf('eli') }),
    })
    expect(registered.status).toBe(204)
    expect((await registerDevice(churchId, 'dee', tokenOf('dee'))).status).toBe(204)

    services.removeMember('12', 'eli')
    await runScheduled()
    services.addMember('12', eli)
    await runScheduled()

    const forEli = await postFrame(churchId, 'cy', 'team-12', {
      type: 'send',
      body: 'Eli, are you on Sunday?',
      mentions: ['eli'],
    })
    const forDee = await postFrame(churchId, 'cy', 'team-12', {
      type: 'send',
      body: 'Dee?',
      mentions: ['dee'],
    })
    if (forEli.type !== 'message' || forDee.type !== 'message') throw new Error('Not posted')
    expect(await expo.pushesFor(forEli.message.id, { after: forDee.message.id })).toEqual([])
    expect((await asSession(token, '/me')).status).toBe(401)
    expect((await asSession(token, '/channels/team-12/messages')).status).toBe(401)
    const again = await signIn(planningCenter, { organizationId, personId: 'eli' })
    expect(again.session.status).toBe(200)
  })

  it('never brings back the session of a person who left and returns by connecting the church', async () => {
    const { planningCenter, services, organizationId } = await connectedChurch()
    await runScheduled()
    const first = await signIn(planningCenter, { organizationId, personId: 'eli' })
    const { token } = JSON.parse(first.sessionBody) as SignInSession

    services.removeMember('12', 'eli')
    await runScheduled()
    const connect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'eli',
      administrator: true,
    })
    expect(connect.session.status).toBe(200)

    expect((await asSession(token, '/me')).status).toBe(401)
    const { token: connected } = JSON.parse(connect.sessionBody) as SignInSession
    expect((await asSession(connected, '/me')).status).toBe(200)
  })
})

/**
 * A connected church whose first admin, Ivy, works in the church office: she connected the church
 * as a Planning Center administrator, and serves on no Services team and is in no Group. Her
 * People profile holds an adult's birthdate, which Phon has only once a sync has read it.
 */
async function churchWithOfficeAdmin() {
  const church = await connectedChurch()
  const connect = await connectChurch(church.planningCenter, {
    organizationId: church.organizationId,
    personId: 'ivy',
    administrator: true,
    claims: { name: 'Ivy Chen' },
  })
  expect(connect.session.status).toBe(200)
  const { token } = JSON.parse(connect.sessionBody) as SignInSession
  return { ...church, ivyToken: token }
}

/** A person's own `/me`, read with a session token: its status, and the role it names. */
async function meOf(token: string): Promise<{ status: number; role: Role | undefined }> {
  const response = await asSession(token, '/me')
  if (response.status !== 200) return { status: response.status, role: undefined }
  return { status: 200, role: ((await response.json()) as Member).role }
}

/** Ivy's uploaded photo, as Planning Center People answers one. */
const IVY_PHOTO = 'https://avatars.planningcenteronline.com/uploads/person/ivy-1/avatar.jpg'

/** What a person's own `/me` shows of their age: the channels they may create, and their photo. */
async function profileOf(token: string): Promise<Pick<Member, 'canCreate' | 'avatar'>> {
  const response = await asSession(token, '/me')
  expect(response.status).toBe(200)
  const { canCreate, avatar } = (await response.json()) as Member
  return { canCreate, avatar }
}

/** Signs a person in through the deployed entry, and answers their `/me`. */
async function signInAndMe(
  planningCenter: ReturnType<typeof fakePlanningCenter>,
  organizationId: number,
  personId: string,
) {
  const run = await signIn(planningCenter, { organizationId, personId })
  if (run.session.status !== 200) return { status: run.session.status, role: undefined }
  return meOf((JSON.parse(run.sessionBody) as SignInSession).token)
}

/** The church-wide channels a person lists with a session: `open` and `announcements` kinds. */
async function churchWideOf(token: string) {
  const response = await asSession(token, '/channels')
  expect(response.status).toBe(200)
  const { channels } = (await response.json()) as ChannelList
  return channels.filter((channel) => channel.kind === 'open' || channel.kind === 'announcements')
}

/** Opens a channel's WebSocket with a session, through the deployed entry. */
async function sessionSocket(token: string, channelId: string) {
  const response = await asSession(token, `/channels/${channelId}/socket`, {
    headers: { upgrade: 'websocket' },
  })
  return acceptSocket(response, channelId)
}

/** Sends one message with a session on a fresh socket, and answers the first frame back. */
async function sendWith(token: string, channelId: string, body: string) {
  const socket = await sessionSocket(token, channelId)
  try {
    socket.send({ type: 'send', body })
    return await socket.nextFrame()
  } finally {
    socket.close()
  }
}

/** The church-wide channels, each as a person who may post in all four lists it. */
const CHURCH_WIDE_POSTING = [
  {
    id: 'announcements',
    name: 'announcements',
    kind: 'announcements',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'every-message',
  },
  {
    id: 'general',
    name: 'general',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
  {
    id: 'off-topic',
    name: 'off-topic',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
  {
    id: 'prayer-requests',
    name: 'prayer-requests',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
]

/** Sets a person's role as an admin, through the deployed entry. */
async function assignRole(adminToken: string, personId: string, role: Role) {
  const response = await asSession(adminToken, `/people/${personId}/role`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role }),
  })
  expect(response.status).toBe(204)
}

describe('the roster sync and the people who hold a role', () => {
  it('keeps the first admin, on no team and in no Group, current: their session, sign-in and role survive a sync', async () => {
    const { planningCenter, organizationId, ivyToken } = await churchWithOfficeAdmin()

    await runScheduled()
    await runScheduled()

    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
    expect(await signInAndMe(planningCenter, organizationId, 'ivy')).toEqual({
      status: 200,
      role: 'admin',
    })
  })

  it('keeps a chat admin taken off every team current, with their role', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')

    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    await runScheduled()
    await runScheduled()

    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 200,
      role: 'chat-admin',
    })
  })

  it('still marks a member on no team as left, beside an admin on no team who stays', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    const cy = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token: cyToken } = JSON.parse(cy.sessionBody) as SignInSession

    services.removeMember('12', 'cy')
    await runScheduled()

    expect(await meOf(cyToken)).toEqual({ status: 401, role: undefined })
    expect(await signInAndMe(planningCenter, organizationId, 'cy')).toEqual({
      status: 403,
      role: undefined,
    })
    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
  })

  it('marks an admin on no team as left at the next sync once they are made a member', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'admin')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    await runScheduled()
    const bo = await signIn(planningCenter, { organizationId, personId: 'bo' })
    expect(bo.session.status).toBe(200)
    const { token: boToken } = JSON.parse(bo.sessionBody) as SignInSession

    await assignRole(ivyToken, 'bo', 'member')
    expect(await meOf(boToken)).toEqual({ status: 200, role: 'member' })
    await runScheduled()

    expect(await meOf(boToken)).toEqual({ status: 401, role: undefined })
    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 403,
      role: undefined,
    })
  })

  it('lets the first admin, on no team and in no Group, open the church-wide channels as a member after a sync, post in announcements and create an open channel', async () => {
    const { ivyToken } = await churchWithOfficeAdmin()

    await runScheduled()

    // Listed as a member: no `oversight` mark on any of the four.
    expect(await churchWideOf(ivyToken)).toEqual(CHURCH_WIDE_POSTING)
    for (const channelId of ['general', 'off-topic', 'prayer-requests', 'announcements']) {
      const history = await asSession(ivyToken, `/channels/${channelId}/messages`)
      expect(history.status, channelId).toBe(200)
    }
    expect(await sendWith(ivyToken, 'announcements', 'The office is closed Monday')).toMatchObject({
      type: 'message',
      message: { authorId: 'ivy', body: 'The office is closed Monday' },
    })
    const me = (await (await asSession(ivyToken, '/me')).json()) as Member
    expect(me.canCreate).toEqual(['open', 'private'])
  })

  it('lets a chat admin taken off every team open the church-wide channels as a member and post in them', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')

    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    await runScheduled()
    const bo = await signIn(planningCenter, { organizationId, personId: 'bo' })
    expect(bo.session.status).toBe(200)
    const { token: boToken } = JSON.parse(bo.sessionBody) as SignInSession

    expect(await churchWideOf(boToken)).toEqual(CHURCH_WIDE_POSTING)
    for (const channelId of ['general', 'announcements']) {
      expect(await sendWith(boToken, channelId, `Hello ${channelId}`), channelId).toMatchObject({
        type: 'message',
        message: { authorId: 'bo', body: `Hello ${channelId}` },
      })
    }
    const me = (await (await asSession(boToken, '/me')).json()) as Member
    expect(me.canCreate).toEqual(['open'])
  })

  it("keeps the first admin's live socket on general open through a sync", async () => {
    const { churchId, ivyToken } = await churchWithOfficeAdmin()
    // The sync that makes general, and reads that Ivy is an adult, who may open it.
    await runScheduled()
    const ivysSocket = await sessionSocket(ivyToken, 'general')

    await runScheduled()

    await post(churchId, 'ana', 'general', 'Coffee in the lobby')
    expect(await ivysSocket.nextFrame()).toMatchObject({
      type: 'message',
      message: { authorId: 'ana', body: 'Coffee in the lobby' },
    })
    ivysSocket.close()
  })

  it('still takes out an admin whose Planning Center birthdate turns out to be under 13', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'eli', 'admin')
    const eli = await signIn(planningCenter, { organizationId, personId: 'eli' })
    const { token: eliToken } = JSON.parse(eli.sessionBody) as SignInSession
    expect(await meOf(eliToken)).toEqual({ status: 200, role: 'admin' })

    services.setBirthdate('eli', birthdateFor(12))
    await runScheduled()

    expect(await meOf(eliToken)).toEqual({ status: 401, role: undefined })
    expect(await signInAndMe(planningCenter, organizationId, 'eli')).toEqual({
      status: 403,
      role: undefined,
    })
  })
})

describe("the roster sync and a role holder's Planning Center profile", () => {
  it('reads the People profile of each admin and chat admin on no team and in no Group, and no one else', async () => {
    const { planningCenter, services, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    await assignRole(ivyToken, 'ana', 'admin')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    const before = planningCenter.profileReads().length

    await runScheduled()

    expect(planningCenter.profileReads().slice(before).sort()).toEqual(['bo', 'ivy'])
  })

  it('keeps an admin whose profile is active', async () => {
    const { planningCenter, organizationId, ivyToken } = await churchWithOfficeAdmin()
    planningCenter.holdProfile('ivy', 'active')

    await runScheduled()

    expect(planningCenter.profileReads()).toContain('ivy')
    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
    expect(await signInAndMe(planningCenter, organizationId, 'ivy')).toEqual({
      status: 200,
      role: 'admin',
    })
  })

  it.each(['missing', 'inactive'] as const)(
    'takes out the only admin once her profile is %s, and lets another Planning Center administrator become the admin',
    async (profile) => {
      const expo = fakeExpoPush()
      const { planningCenter, organizationId, churchId, ivyToken } = await churchWithOfficeAdmin()
      expect((await registerDevice(churchId, 'ivy', tokenOf('ivy'))).status).toBe(204)
      planningCenter.holdProfile('ivy', profile)

      await runScheduled()

      expect(await meOf(ivyToken)).toEqual({ status: 401, role: undefined })
      expect(await signInAndMe(planningCenter, organizationId, 'ivy')).toEqual({
        status: 403,
        role: undefined,
      })
      const ana = await connectChurch(planningCenter, {
        organizationId,
        personId: 'ana',
        administrator: true,
      })
      expect(ana.session.status).toBe(200)
      expect(await signInAndMe(planningCenter, organizationId, 'ana')).toEqual({
        status: 200,
        role: 'admin',
      })
      // No one was an admin when Ana connected, so no one is alerted: Ivy has left.
      expect(expo.pushes()).toEqual([])
    },
  )

  it('takes out a chat admin on no team whose profile is gone', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    planningCenter.holdProfile('bo', 'missing')

    await runScheduled()

    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 403,
      role: undefined,
    })
    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
  })

  it('brings back a departed admin who rejoins a team as a member, with no oversight of private channels', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    const created = await asSession(ivyToken, '/channels', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Staff', kind: 'private', memberIds: ['ana', 'bo', 'cy'] }),
    })
    expect(created.status).toBe(201)
    const staffId = ((await created.json()) as ChannelSummary).id
    planningCenter.holdProfile('ivy', 'inactive')
    await runScheduled()
    expect(await meOf(ivyToken)).toEqual({ status: 401, role: undefined })
    const ana = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
    })
    expect(ana.session.status).toBe(200)

    planningCenter.holdProfile('ivy', 'active')
    services.addMember('12', { id: 'ivy', name: 'Ivy Chen' })
    await runScheduled()

    const ivy = await signIn(planningCenter, { organizationId, personId: 'ivy' })
    expect(ivy.session.status).toBe(200)
    const { token } = JSON.parse(ivy.sessionBody) as SignInSession
    const me = (await (await asSession(token, '/me')).json()) as Member
    expect({ role: me.role, canReadOversight: me.canReadOversight }).toEqual({
      role: 'member',
      canReadOversight: false,
    })
    expect((await asSession(token, `/channels/${staffId}/messages`)).status).toBe(404)
  })

  it('brings back a departed chat admin who rejoins a team as a member', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    planningCenter.holdProfile('bo', 'inactive')
    await runScheduled()
    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 403,
      role: undefined,
    })

    planningCenter.holdProfile('bo', 'active')
    services.addMember('11', bo)
    await runScheduled()

    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 200,
      role: 'member',
    })
  })

  it.each(['admin', 'chat-admin'] as const)(
    'brings back a departed %s whose row an earlier version left holding the role as a member, with no oversight of private channels',
    async (oldRole) => {
      const { planningCenter, services, organizationId, churchId, ivyToken } =
        await churchWithOfficeAdmin()
      await runScheduled()
      const created = await asSession(ivyToken, '/channels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Staff', kind: 'private', memberIds: ['ana', 'bo', 'cy'] }),
      })
      expect(created.status).toBe(201)
      const staffId = ((await created.json()) as ChannelSummary).id
      await runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_directory, state) => {
        state.storage.sql.exec(
          `INSERT INTO people (church_id, person_id, name, role, serves, left_at)
           VALUES (?, 'kai', 'Kai Novak', ?, 1, '2026-12-20T00:00:00.000Z')`,
          churchId,
          oldRole,
        )
      })

      services.addMember('12', { id: 'kai', name: 'Kai Novak' })
      await runScheduled()

      const kai = await signIn(planningCenter, { organizationId, personId: 'kai' })
      expect(kai.session.status).toBe(200)
      const { token } = JSON.parse(kai.sessionBody) as SignInSession
      const me = (await (await asSession(token, '/me')).json()) as Member
      expect({ role: me.role, canReadOversight: me.canReadOversight }).toEqual({
        role: 'member',
        canReadOversight: false,
      })
      expect((await asSession(token, `/channels/${staffId}/messages`)).status).toBe(404)
    },
  )

  it.each(['refused', 'server-error', 'rate-limited', 'timeout', 'unparseable'] as const)(
    'keeps an admin exactly as she is when the read of her profile fails (%s)',
    async (failure) => {
      const { planningCenter, organizationId, ivyToken } = await churchWithOfficeAdmin()
      planningCenter.holdProfile('ivy', 'active', { avatar: IVY_PHOTO })
      await runScheduled()
      const before = await profileOf(ivyToken)
      expect(before).toEqual({ canCreate: ['open', 'private'], avatar: IVY_PHOTO })
      planningCenter.holdProfile('ivy', failure)
      const reads = planningCenter.profileReads().length

      await runScheduled()

      expect(planningCenter.profileReads().slice(reads)).toContain('ivy')
      expect(await profileOf(ivyToken)).toEqual(before)
      expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
      expect(await signInAndMe(planningCenter, organizationId, 'ivy')).toEqual({
        status: 200,
        role: 'admin',
      })
    },
  )

  it('keeps an admin whose profile reads as missing once the sync account is no longer an organization administrator', async () => {
    const { planningCenter, ivyToken } = await churchWithOfficeAdmin()
    planningCenter.holdProfile('ivy', 'missing')
    planningCenter.setAdministrator('sync', false)

    await runScheduled()

    expect(planningCenter.profileReads()).toContain('ivy')
    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'admin' })
  })
})

describe('the roster sync and the birthdate and photo of a role holder on no team', () => {
  it('makes an admin whose People profile holds an adult birthdate an adult, with their photo', async () => {
    const { planningCenter, churchId, ivyToken } = await churchWithOfficeAdmin()
    planningCenter.holdProfile('ivy', 'active', {
      birthdate: birthdateFor(18),
      avatar: IVY_PHOTO,
    })

    await runScheduled()

    expect(await profileOf(ivyToken)).toEqual({ canCreate: ['open', 'private'], avatar: IVY_PHOTO })
    expect(await readBirthdate(churchId, 'ivy')).toEqual({
      birthdate: birthdateFor(18),
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
  })

  it('follows a correction to a chat admin taken off every team', async () => {
    const { planningCenter, services, churchId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    services.setBirthdate('bo', null)
    await runScheduled()
    expect((await readBirthdate(churchId, 'bo')).ageGroup).toBe('minor')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    planningCenter.holdProfile('bo', 'active', { birthdate: birthdateFor(40) })

    await runScheduled()

    expect((await readBirthdate(churchId, 'bo')).ageGroup).toBe('adult')
    expect((await readMe(churchId, 'bo')).canCreate).toEqual(['open'])
  })

  it.each([
    ['17 years old, who is a member then', birthdateFor(17), 'member', []],
    ['of no birthdate on file, who keeps the role', null, 'admin', ['announcements']],
  ])(
    'closes the channels of adults to an admin whose profile turns out to be %s, live socket included, and drops their photo',
    async (_age, birthdate, role, open) => {
      const { planningCenter, churchId, ivyToken } = await churchWithOfficeAdmin()
      planningCenter.holdProfile('ivy', 'active', { avatar: IVY_PHOTO })
      await runScheduled()
      const socket = await sessionSocket(ivyToken, 'general')
      planningCenter.holdProfile('ivy', 'active', { birthdate, avatar: IVY_PHOTO })

      await runScheduled()

      expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
      expect(await profileOf(ivyToken)).toEqual({ canCreate: [], avatar: null })
      expect((await churchWideOf(ivyToken)).map((channel) => channel.id)).toEqual(open)
      expect(await readBirthdate(churchId, 'ivy')).toEqual({
        birthdate,
        pendingBirthdate: null,
        ageGroup: 'minor',
      })
      expect(await meOf(ivyToken)).toEqual({ status: 200, role })
    },
  )

  it('makes a chat admin on a team who turns out to be 15 a member, who can no longer post in announcements', async () => {
    const { services, churchId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    services.setBirthdate('bo', birthdateFor(15))

    await runScheduled()

    expect((await readMe(churchId, 'bo')).role).toBe('member')
    const { channels } = await listChannels(churchId, 'bo')
    expect(channels.find((channel) => channel.id === 'announcements')?.canPost).toBe(false)
  })

  it('makes an admin on file as 17 a member while their profile cannot be read', async () => {
    const { planningCenter, churchId, ivyToken } = await churchWithOfficeAdmin()
    await seedChurch({
      churchId,
      people: [{ personId: 'ivy', name: 'Ivy Chen', role: 'admin', birthdate: birthdateFor(17) }],
      channels: [],
    })
    planningCenter.holdProfile('ivy', 'server-error')

    await runScheduled()

    expect(await meOf(ivyToken)).toEqual({ status: 200, role: 'member' })
  })

  it.each([
    ['turns out to be under 13', { birthdate: birthdateFor(12) }],
    ['is marked a child, whatever its birthdate', { child: true, birthdate: birthdateFor(30) }],
  ])('takes out an admin whose profile %s, live socket included', async (_what, fields) => {
    const { planningCenter, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    const socket = await sessionSocket(ivyToken, 'announcements')
    planningCenter.holdProfile('ivy', 'active', { avatar: IVY_PHOTO, ...fields })

    await runScheduled()

    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await meOf(ivyToken)).toEqual({ status: 401, role: undefined })
    expect(await signInAndMe(planningCenter, organizationId, 'ivy')).toEqual({
      status: 403,
      role: undefined,
    })
  })

  it('takes out a chat admin taken off every team whose profile is marked a child with no birthdate', async () => {
    const { planningCenter, services, organizationId, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    await assignRole(ivyToken, 'bo', 'chat-admin')
    services.removeMember('11', 'bo')
    services.removeMember('14', 'bo')
    planningCenter.holdProfile('bo', 'active', { birthdate: null, child: true })

    await runScheduled()

    expect(await signInAndMe(planningCenter, organizationId, 'bo')).toEqual({
      status: 403,
      role: undefined,
    })
  })

  it('drops the birthdate an admin entered for approval once Planning Center holds one', async () => {
    const { planningCenter, churchId, ivyToken } = await churchWithOfficeAdmin()
    planningCenter.holdProfile('ivy', 'active', { birthdate: null })
    await runScheduled()
    expect((await enterBirthdate(churchId, 'ivy', birthdateFor(30))).status).toBe(200)
    expect((await readBirthdate(churchId, 'ivy')).pendingBirthdate).toBe(birthdateFor(30))
    planningCenter.holdProfile('ivy', 'active', { birthdate: birthdateFor(31) })

    await runScheduled()

    expect(await readBirthdate(churchId, 'ivy')).toEqual({
      birthdate: birthdateFor(31),
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect((await profileOf(ivyToken)).canCreate).toEqual(['open', 'private'])
  })
})

describe('the roster sync and a private channel', () => {
  it('closes a private channel to its last two members once the third leaves the church, live sockets included, and an admin still reads it', async () => {
    const { churchId, services, ivyToken } = await churchWithOfficeAdmin()
    await runScheduled()
    const created = await asSession(ivyToken, '/channels', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Core', kind: 'private', memberIds: ['bo', 'cy', 'eli'] }),
    })
    expect(created.status).toBe(201)
    const channelId = ((await created.json()) as ChannelSummary).id
    const bosSocket = await openSocket(churchId, 'bo', channelId)
    const cysSocket = await openSocket(churchId, 'cy', channelId)

    services.removeMember('12', 'eli')
    await runScheduled()

    expect(await bosSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await cysSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    for (const personId of ['bo', 'cy']) {
      expect(await historyStatus(churchId, personId, channelId), personId).toBe(404)
      expect(await listedOfKind(churchId, personId, 'private'), personId).toEqual([])
    }
    expect((await asSession(ivyToken, `/channels/${channelId}/messages`)).status).toBe(200)

    services.addMember('12', eli)
    await runScheduled()

    for (const personId of ['bo', 'cy', 'eli']) {
      expect(await historyStatus(churchId, personId, channelId), personId).toBe(200)
    }
  })
})

describe("the roster sync and Planning Center's rate limit", () => {
  it('waits out a 429 for its Retry-After, repeats the call, and completes', async () => {
    const waits = fastForwardSecondWaits()
    try {
      const { churchId, services } = await connectedChurch()
      services.throttle('/services/v2/teams', ['1'])

      await runScheduled()

      const calls = servicesCalls()
      const [throttled, repeated] = calls
      expect(throttled?.url).toBe(`${PLANNING_CENTER}/services/v2/teams?per_page=100`)
      expect(repeated?.url).toBe(throttled?.url)
      expect((repeated?.at ?? 0) - (throttled?.at ?? 0)).toBeGreaterThanOrEqual(1_000)
      expect(waits.waitedSeconds).toEqual([1])
      expect(await listedOfKind(churchId, 'ana', 'team')).toEqual(['team-11', 'team-14'])
      expect(await listedOfKind(churchId, 'fay', 'team-leads')).toEqual(['team-leads'])
    } finally {
      waits.restore()
    }
  })

  it('waits the rate period once an answer says the limit is reached, before its next call', async () => {
    const waits = fastForwardSecondWaits()
    try {
      // Two people on one page of the fake, and a leader not listed among them: three in all.
      const worship = { id: '11', name: 'Worship', members: [ana, bo], leaders: [ivo] }
      const { churchId } = await connectedChurch([worship], {
        rateLimit: { limit: 2, periodSeconds: 1 },
      })

      await runScheduled()

      // Teams, Worship's people, Worship's leaders: the second answer reports 2 of 2.
      const calls = servicesCalls()
      expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
        '/services/v2/teams',
        '/services/v2/teams/11/people',
        '/services/v2/teams/11/team_leaders',
      ])
      expect((calls[2]?.at ?? 0) - (calls[1]?.at ?? 0)).toBeGreaterThanOrEqual(1_000)
      expect(waits.waitedSeconds).toEqual([1])
      expect(await listedOfKind(churchId, 'bo', 'team')).toEqual(['team-11'])
    } finally {
      waits.restore()
    }
  })

  it('changes nothing when Planning Center still answers 429 after five retries', async () => {
    const { churchId, services } = await connectedChurch()
    await runScheduled()
    // Worship is read first and Parking last, so a sync that applied what it had read would
    // already have taken Worship from Bo.
    services.removeMember('11', 'bo')
    services.throttle('/services/v2/teams/14/people', ['0', '0', '0', '0', '0', '0'])

    await runScheduled()

    const parkingCalls = servicesCalls().filter(
      (call) => call.url === `${PLANNING_CENTER}/services/v2/teams/14/people?per_page=100`,
    )
    // Parking's first page: one read in the first sync, then one call and five retries.
    expect(parkingCalls).toHaveLength(7)
    expect(await listedOfKind(churchId, 'bo', 'team')).toEqual(['team-11', 'team-14'])
    expect(await historyStatus(churchId, 'bo', 'team-11')).toBe(200)
  })
})

describe("the roster sync's token", () => {
  it("reads with the sync account's token only, never a volunteer's", async () => {
    const { planningCenter, organizationId } = await connectedChurch()
    await runScheduled()
    const before = planningCenter.issuedTokens()
    const volunteer = await signIn(planningCenter, { organizationId, personId: 'ana' })
    expect(volunteer.session.status).toBe(200)
    const volunteerTokens = planningCenter.issuedTokens().filter((token) => !before.includes(token))
    expect(volunteerTokens).toHaveLength(3)

    await runScheduled()

    const calls = servicesCalls()
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.headers.authorization).toBe(`Bearer ${planningCenter.accessTokenOf('sync')}`)
    }
    for (const call of network.calls()) {
      const sent = `${JSON.stringify(call.headers)}\n${call.url}\n${call.body ?? ''}`
      for (const token of volunteerTokens) expect(sent).not.toContain(token)
    }
  })

  it('refreshes an access token about to expire before it reads, and reads with the new one', async () => {
    // Every token expires within the refresh margin, so every sync refreshes.
    const { planningCenter, churchId, services } = await connectedChurch(TEAMS, {
      planningCenter: { codeTokenLifetime: 60, refreshTokenLifetime: 60 },
    })
    let previous = planningCenter.accessTokenOf('sync')

    // The second sync can refresh only with the refresh token the first one stored, because
    // Planning Center rotates it and refuses a used one.
    for (const round of [1, 2]) {
      if (round === 2) services.removeMember('11', 'bo')
      const callsBefore = network.calls().length

      await runScheduled()

      const refreshed = planningCenter.accessTokenOf('sync')
      expect(refreshed, `round ${round}`).not.toBe(previous)
      const sync = network.calls().slice(callsBefore)
      expect(sync[0]?.url, `round ${round}`).toBe(`${PLANNING_CENTER}/oauth/token`)
      expect(new URLSearchParams(sync[0]?.body ?? '').get('grant_type')).toBe('refresh_token')
      const reads = sync.filter((call) => call.url.startsWith(`${PLANNING_CENTER}/services/`))
      expect(reads.length, `round ${round}`).toBeGreaterThan(0)
      for (const call of reads) expect(call.headers.authorization).toBe(`Bearer ${refreshed}`)
      previous = refreshed
    }
    expect(await listedOfKind(churchId, 'ana', 'team')).toEqual(['team-11', 'team-14'])
    expect(await listedOfKind(churchId, 'bo', 'team')).toEqual(['team-14'])
  })
})

describe('a sync that finds no one on any Services team', () => {
  /** Runs a sync tick with `console.error` quiet, and answers every line it logged. */
  async function loggedSync(): Promise<string[]> {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await runScheduled()
      return logged.mock.calls.map((call) => call.map(String).join(' '))
    } finally {
      logged.mockRestore()
    }
  }

  it.each([
    [
      'no teams',
      () => {
        network.stubPath('GET', `${PLANNING_CENTER}/services/v2/teams`, () =>
          Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
        )
      },
    ],
    [
      'teams with no one on them',
      (services: ReturnType<typeof fakeServices>) => {
        for (const team of TEAMS) {
          services.setLeaders(team.id, [])
          for (const { id } of team.members) services.removeMember(team.id, id)
        }
      },
    ],
    [
      'teams with only someone under 13 on them',
      (services: ReturnType<typeof fakeServices>) => {
        for (const team of TEAMS) {
          services.setLeaders(team.id, [])
          for (const { id } of team.members) services.removeMember(team.id, id)
        }
        services.addMember('11', { id: 'kit', name: 'Kit Mensah', birthdate: birthdateFor(12) })
      },
    ],
  ])('is held back and logged when the church had people on teams: %s', async (_name, empty) => {
    const { services, planningCenter, organizationId, churchId } = await connectedChurch()
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'bo' })
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    const socket = await openSocket(churchId, 'cy', 'team-12')

    empty(services)
    const lines = await loggedSync()

    expect(lines.filter((line) => line.includes(churchId) && line.includes('held'))).toHaveLength(1)
    expect((await asSession(token, '/me')).status).toBe(200)
    expect(await listedOfKind(churchId, 'bo', 'team')).toEqual(['team-11', 'team-14'])
    socket.send({ type: 'send', body: 'Still here' })
    expect(await socket.nextFrame()).toMatchObject({ message: { body: 'Still here' } })
    socket.close()
  })

  it('still takes out someone it finds is under 13, whoever else it holds', async () => {
    const { services, churchId } = await connectedChurch()
    await runScheduled()
    const socket = await openSocket(churchId, 'bo', 'team-11')

    services.setBirthdate('bo', birthdateFor(12))
    for (const id of ['ana', 'ivo', 'jun']) services.removeMember('11', id)
    for (const id of ['cy', 'dee', 'eli', 'fay']) services.removeMember('12', id)
    for (const id of ['ana', 'ivo']) services.removeMember('14', id)
    await loggedSync()

    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect((await asMember(churchId, 'bo', '/me')).status).toBe(404)
    expect(await listedOfKind(churchId, 'ana', 'team')).toEqual(['team-11'])
    expect(await listedOfKind(churchId, 'fay', 'team')).toEqual(['team-12'])
  })

  it('is applied when the age rule takes out everyone who was on a team', async () => {
    const { services, churchId } = await connectedChurch([
      { id: '11', name: 'Worship', members: [bo], leaders: [] },
    ])
    await runScheduled()
    services.setBirthdate('bo', birthdateFor(12))

    expect((await loggedSync()).filter((line) => line.includes('held'))).toEqual([])
    expect((await asMember(churchId, 'bo', '/me')).status).toBe(404)
  })

  it('is applied, and logs nothing, at a church that never had people on a team', async () => {
    const { planningCenter, organizationId, churchId } = await connectedChurch([])
    const admin = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
    })
    expect(admin.session.status).toBe(200)

    const lines = await loggedSync()

    expect(lines).toEqual([])
    expect(await historyStatus(churchId, 'ana', 'announcements')).toBe(200)
  })

  it('is followed by an ordinary sync once Services lists the people again', async () => {
    const { services, planningCenter, organizationId, churchId } = await connectedChurch([
      { id: '11', name: 'Worship', members: [ana, bo, cy], leaders: [] },
    ])
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'ana' })
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    for (const { id } of [ana, bo, cy]) services.removeMember('11', id)
    expect((await loggedSync()).filter((line) => line.includes('held'))).toHaveLength(1)

    services.addMember('11', ana)
    services.addMember('11', bo)
    const lines = await loggedSync()

    expect(lines).toEqual([])
    // The session from before the held sync: leaving and coming back would have ended it.
    expect((await asSession(token, '/me')).status).toBe(200)
    expect((await asMember(churchId, 'cy', '/me')).status).toBe(404)
  })
})

describe('a sync account connected again while its old tokens are being refreshed', () => {
  /** A church's connection, by the name its tokens carry. */
  function connection(churchId: string, name: string, expiresAt: number) {
    return {
      churchId,
      tokens: { accessToken: `${name}-access`, refreshToken: `${name}-refresh`, expiresAt },
      connectedBy: name,
      connectedAt: new Date().toISOString(),
    }
  }

  it.each([
    [
      'answers the old refresh with a new pair',
      () => Response.json({ access_token: 'late-access', refresh_token: 'late', expires_in: 7200 }),
    ],
    ['refuses the old refresh', () => Response.json({}, { status: 401 })],
  ])('keeps its new tokens when Planning Center %s', async (_name, refresh) => {
    const churchId = `church-${crypto.randomUUID()}`
    let answer = () => {}
    const held = new Promise<void>((resolve) => {
      answer = resolve
    })
    network.stub('POST', `${PLANNING_CENTER}/oauth/token`, async () => {
      await held
      return refresh()
    })

    await runInDurableObject(
      env.CHURCH_DIRECTORY.getByName(churchId),
      async (directory: ChurchDirectory) => {
        directory.connectSync(connection(churchId, 'old', Date.now()))
        const waiting = directory.syncAccessToken(churchId)
        const reconnected = connection(churchId, 'new', Date.now() + 7_200_000)
        directory.connectSync(reconnected)
        answer()

        expect(await waiting).toBe('new-access')
        expect(directory.syncConnection(churchId)).toEqual(reconnected)
      },
    )
  })
})

describe('a token refresh Planning Center never answers', () => {
  it('is given up on after a set time, which frees every caller waiting on it, and the next call refreshes again', async () => {
    const churchId = `church-${crypto.randomUUID()}`
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    let asked = () => {}
    const reached = new Promise<void>((resolve) => {
      asked = resolve
    })
    network.stub(
      'POST',
      `${PLANNING_CENTER}/oauth/token`,
      (request) =>
        new Promise((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(request.signal.reason))
          asked()
        }),
    )

    try {
      await runInDurableObject(
        env.CHURCH_DIRECTORY.getByName(churchId),
        async (directory: ChurchDirectory) => {
          directory.connectSync({
            churchId,
            tokens: { accessToken: 'old', refreshToken: 'old-refresh', expiresAt: Date.now() },
            connectedBy: 'sync',
            connectedAt: new Date().toISOString(),
          })
          const waiting = [1, 2].map(() =>
            directory.syncAccessToken(churchId).then(
              () => 'answered',
              () => 'freed',
            ),
          )
          await reached
          expect(timeout).toHaveBeenCalledTimes(1)
          expect(timeout.mock.calls[0]?.[0]).toBeLessThanOrEqual(60_000)

          deadline.abort(new DOMException('Timed out', 'TimeoutError'))

          expect(await Promise.all(waiting)).toEqual(['freed', 'freed'])
          network.stub('POST', `${PLANNING_CENTER}/oauth/token`, () =>
            Response.json({ access_token: 'new', refresh_token: 'new-refresh', expires_in: 7200 }),
          )
          timeout.mockRestore()
          expect(await directory.syncAccessToken(churchId)).toBe('new')
        },
      )
    } finally {
      timeout.mockRestore()
    }
  })
})
