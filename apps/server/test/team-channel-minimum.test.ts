import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
  asMember,
  listChannels,
  openSocket,
  readHistory,
  registerDevice,
} from './support/church.ts'
import { runScheduled } from './support/deployed.ts'
import { tokenOf } from './support/expo-push.ts'
import { connectChurch, connectSyncAccount, pcoChurchId } from './support/flows.ts'
import { birthdateFor } from './support/people.ts'
import { fakePlanningCenter, newOrganizationId } from './support/planning-center.ts'
import { type FakeTeam, fakeServices } from './support/services.ts'

/**
 * A team or team leads channel opens to its members only while at least three people belong to it,
 * minors included. People the age rule drops do not count, because the sync drops them from the
 * channel. Below three it behaves as a small group channel below its minimum does: no member can
 * open, read, post to or be pushed from it, and an admin reads it by oversight.
 */

const ana = { id: 'ana', name: 'Ana Ortiz' }
const lea = { id: 'lea', name: 'Lea Marsh' }
const max = { id: 'max', name: 'Max Doyle', birthdate: birthdateFor(15) }
const nia = { id: 'nia', name: 'Nia Brooks' }
const oli = { id: 'oli', name: 'Oli Grant' }
const kid = { id: 'kid', name: 'Kid Rowe', birthdate: birthdateFor(11) }

/**
 * A fresh organization with its sync account connected, these Services teams, and Ana as the
 * church's admin. Ana serves alone on Office, so Services gives her an adult's birthdate: an admin
 * with none on file counts as a minor, and oversight never widens a minor.
 */
async function church(teams: FakeTeam[]) {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  const services = fakeServices(planningCenter, {
    syncPersonId: 'sync',
    teams: [{ id: '30', name: 'Office', members: [ana], leaders: [] }, ...teams],
  })
  const sync = await connectSyncAccount(planningCenter, {
    organizationId,
    personId: 'sync',
    administrator: true,
  })
  expect(sync.session.status).toBe(204)
  const admin = await connectChurch(planningCenter, {
    organizationId,
    personId: 'ana',
    administrator: true,
  })
  expect(admin.session.status).toBe(200)
  await runScheduled()
  return { services, churchId: pcoChurchId(organizationId) }
}

async function listedIds(churchId: string, personId: string): Promise<string[]> {
  const { channels } = await listChannels(churchId, personId)
  return channels.map((channel) => channel.id)
}

async function historyStatus(churchId: string, personId: string, channelId: string) {
  return (await asMember(churchId, personId, `/channels/${channelId}/messages`)).status
}

async function socketStatus(churchId: string, personId: string, channelId: string) {
  const response = await asMember(churchId, personId, `/channels/${channelId}/socket`, {
    headers: { upgrade: 'websocket' },
  })
  response.webSocket?.accept()
  response.webSocket?.close(1000, 'test done')
  return response.status
}

/** Expects a channel to be closed to each of these people, as members and as readers. */
async function expectClosedTo(churchId: string, channelId: string, personIds: string[]) {
  for (const personId of personIds) {
    expect(await listedIds(churchId, personId), personId).not.toContain(channelId)
    expect(await historyStatus(churchId, personId, channelId), personId).toBe(404)
    expect(await socketStatus(churchId, personId, channelId), personId).toBe(404)
  }
}

async function post(churchId: string, personId: string, channelId: string, body: string) {
  const socket = await openSocket(churchId, personId, channelId)
  socket.send({ type: 'send', body })
  expect(await socket.nextFrame()).toMatchObject({ type: 'message', message: { body } })
  socket.close()
}

describe('the team channel minimum', () => {
  it('keeps a team of an adult and a minor closed to both, and an admin reads it by oversight', async () => {
    const { churchId } = await church([
      { id: '31', name: 'Sound', members: [lea, max], leaders: [lea] },
    ])

    await expectClosedTo(churchId, 'team-31', ['lea', 'max'])
    const { channels } = await listChannels(churchId, 'ana')
    expect(channels.find((channel) => channel.id === 'team-31')).toEqual({
      id: 'team-31',
      name: 'Sound',
      kind: 'team',
      canPost: false,
      oversight: true,
    })
    expect(await historyStatus(churchId, 'ana', 'team-31')).toBe(200)
  })

  it('pushes no one for a team of two, mentioned or urgent', async () => {
    const { churchId } = await church([
      { id: '31', name: 'Sound', members: [lea, max], leaders: [lea] },
    ])
    expect((await registerDevice(churchId, 'max', tokenOf('max'))).status).toBe(204)

    const targets = await env.CHURCH_DIRECTORY.getByName(churchId).alertTargets(
      churchId,
      'team-31',
      { authorId: 'lea', mentions: ['max'], urgent: true },
    )

    expect(targets.pushes).toEqual([])
  })

  it('closes a team channel that drops to two, live sockets included, and opens it again with its history at three', async () => {
    const { churchId, services } = await church([
      { id: '31', name: 'Sound', members: [lea, max, nia], leaders: [lea] },
    ])
    await post(churchId, 'lea', 'team-31', 'Soundcheck at 5')
    const leasSocket = await openSocket(churchId, 'lea', 'team-31')
    const maxsSocket = await openSocket(churchId, 'max', 'team-31')

    services.removeMember('31', 'nia')
    await runScheduled()

    expect(await leasSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await maxsSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    await expectClosedTo(churchId, 'team-31', ['lea', 'max'])

    services.addMember('31', oli)
    await runScheduled()

    for (const personId of ['lea', 'max', 'oli']) {
      expect(await listedIds(churchId, personId), personId).toContain('team-31')
      const history = await readHistory(churchId, personId, 'team-31')
      expect(
        history.messages.map((message) => message.body),
        personId,
      ).toEqual(['Soundcheck at 5'])
    }
  })

  it('counts no one the age rule drops: a team whose third member is under 13 stays closed', async () => {
    const { churchId } = await church([
      { id: '31', name: 'Sound', members: [lea, max, kid], leaders: [lea] },
    ])

    await expectClosedTo(churchId, 'team-31', ['lea', 'max'])
  })

  it('keeps team leads closed to a church with two team leaders, and opens it for a third', async () => {
    const { churchId, services } = await church([
      { id: '31', name: 'Sound', members: [lea, nia, oli], leaders: [lea] },
      { id: '32', name: 'Kids', members: [max, nia, oli], leaders: [nia] },
    ])

    await expectClosedTo(churchId, 'team-leads', ['lea', 'nia'])

    services.setLeaders('32', [nia, max])
    await runScheduled()

    for (const personId of ['lea', 'nia', 'max']) {
      expect(await historyStatus(churchId, personId, 'team-leads'), personId).toBe(200)
    }
  })
})
