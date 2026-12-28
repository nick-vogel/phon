import { evictDurableObject, runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import type { Member } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import {
  approveBirthdate as approveStored,
  enterBirthdate as storeEntry,
} from '../src/birthdates.ts'
import { ChurchDirectory } from '../src/church-directory.ts'
import {
  approveBirthdate,
  asMember,
  declineBirthdate,
  enterBirthdate,
  listChannels,
  openSocket,
  postMessage,
  readBirthdate,
  readBirthdateRequests,
  readMe,
  readPeopleWithoutBirthdate,
  registerDevice,
  seedChurch,
  setQuietHours,
  setRole,
} from './support/church.ts'
import { runScheduled } from './support/deployed.ts'
import { EXPO_PUSH_ENDPOINT, fakeExpoPush, registerAll, tokenOf } from './support/expo-push.ts'
import { connectedOrganization, signIn } from './support/flows.ts'
import { network } from './support/network.ts'
import { birthdateFor, fakePeople } from './support/people.ts'
import {
  type FakePlanningCenterOptions,
  fakePlanningCenter,
  PLANNING_CENTER,
} from './support/planning-center.ts'
import type { FakeTeam } from './support/services.ts'
import { quietWindowAround, quietWindowAway, zoneAhead } from './support/time-zones.ts'

const ada = { id: 'ada', name: 'Ada Brandt', birthdate: birthdateFor(44) }
const gil = { id: 'gil', name: 'Gil Sato', birthdate: null }
const lou = { id: 'lou', name: 'Lou Varga', birthdate: birthdateFor(38) }
const kai = { id: 'kai', name: 'Kai Moreno', birthdate: birthdateFor(35) }
const ned = { id: 'ned', name: 'Ned Achebe', birthdate: null }
const pia = { id: 'pia', name: 'Pia Lund', birthdate: birthdateFor(29) }
const max = { id: 'max', name: 'Max Ferreira', birthdate: birthdateFor(52) }

/**
 * Two Services teams. Ned, who has no birthdate, serves on Worship with Ada (an admin) and Pia,
 * and Lou leads Worship. Gil, the other admin, serves on Kids, which Kai leads.
 */
const TEAMS: FakeTeam[] = [
  { id: '31', name: 'Worship', members: [ada, ned, pia], leaders: [lou] },
  { id: '32', name: 'Kids', members: [gil, max], leaders: [kai] },
]

const EVERYONE = ['ada', 'gil', 'lou', 'kai', 'ned', 'pia', 'max']

/**
 * A fresh Planning Center organization with its sync account connected, Ada and Gil named its
 * admins through the test seed under the same church ID, synced once, and every person's device
 * registered. A birthdate the fake People API takes shows in Services from the next sync.
 */
async function syncedChurch(
  options: FakePlanningCenterOptions & {
    extra?: Array<{ personId: string; name: string; role?: 'admin' | 'chat-admin' }>
    held?: Record<string, string | null>
  } = {},
) {
  const { extra = [], held, ...pcoOptions } = options
  const { planningCenter, services, organizationId, churchId } = await connectedOrganization(
    { teams: TEAMS },
    fakePlanningCenter(pcoOptions),
  )
  const personIds = [...EVERYONE, ...extra.map((person) => person.personId)]
  const people = fakePeople(planningCenter, {
    syncPersonId: 'sync',
    personIds,
    ...(held === undefined ? {} : { held }),
    onBirthdate: (personId, birthdate) => services.setBirthdate(personId, birthdate),
  })
  await seedChurch({
    churchId,
    people: [
      { personId: 'ada', name: 'Ada Brandt', role: 'admin' },
      { personId: 'gil', name: 'Gil Sato', role: 'admin' },
      ...extra.map((person) => ({ ...person, birthdate: null })),
    ],
    channels: [],
  })
  await runScheduled()
  await registerAll(churchId, personIds)
  return { planningCenter, services, people, organizationId, churchId }
}

/** The Planning Center People calls made so far. */
function peopleCalls() {
  return network
    .calls()
    .filter((call) => call.url.startsWith(`${PLANNING_CENTER}/people/v2/people/`))
}

async function statusOf(response: Response) {
  return { status: response.status, body: await response.json() }
}

describe('a birthdate a person enters that makes them 13 to 17', () => {
  it("applies at once and is written to their Planning Center profile with the sync account's token", async () => {
    const { planningCenter, people, churchId } = await syncedChurch()
    const birthdate = birthdateFor(15)

    const response = await enterBirthdate(churchId, 'ned', birthdate)

    expect(await statusOf(response)).toEqual({
      status: 200,
      body: { birthdate, pendingBirthdate: null, ageGroup: 'minor' },
    })
    expect(peopleCalls()).toHaveLength(2)
    expect(people.writes()).toEqual([
      {
        personId: 'ned',
        birthdate,
        authorization: `Bearer ${planningCenter.accessTokenOf('sync')}`,
      },
    ])
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(
      (await readPeopleWithoutBirthdate(churchId, 'ada')).people.map((p) => p.personId),
    ).toEqual(['gil'])

    await runScheduled()

    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(birthdate)
    expect(
      (await readPeopleWithoutBirthdate(churchId, 'ada')).people.map((p) => p.personId),
    ).toEqual(['gil'])
  })

  it("refreshes the sync account's token first when it is about to expire, and writes with the new one", async () => {
    const { planningCenter, people, churchId } = await syncedChurch({
      codeTokenLifetime: 60,
      refreshTokenLifetime: 60,
    })
    const before = planningCenter.accessTokenOf('sync')

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(16))).status).toBe(200)

    const after = planningCenter.accessTokenOf('sync')
    expect(after).not.toBe(before)
    expect(people.reads().map((read) => read.authorization)).toEqual([`Bearer ${after}`])
    expect(people.writes().map((write) => write.authorization)).toEqual([`Bearer ${after}`])
  })

  it('answers 502 and stores nothing when Planning Center refuses the write', async () => {
    const { people, churchId } = await syncedChurch()
    people.refuseNext()

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    expect(people.writes()).toEqual([])
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: null,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(
      (await readPeopleWithoutBirthdate(churchId, 'ada')).people.map((p) => p.personId),
    ).toEqual(['gil', 'ned'])
  })

  it('answers 503 and stores nothing in a church with no sync connection', async () => {
    const { churchId } = await seedChurch({
      people: [{ personId: 'ned', name: 'Ned Achebe', birthdate: null }],
      channels: [],
    })

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(503)

    expect((await readBirthdate(churchId, 'ned')).birthdate).toBeNull()
    expect(peopleCalls()).toEqual([])
  })

  it('answers 409 to a person who already has a birthdate on file, and writes nothing', async () => {
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(200)

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(16))).status).toBe(409)
    expect((await enterBirthdate(churchId, 'pia', birthdateFor(17))).status).toBe(409)

    expect(people.writes()).toHaveLength(1)
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(birthdateFor(15))
  })

  it('answers 400 to every invalid birthdate value and writes nothing', async () => {
    const { churchId } = await syncedChurch()

    for (const [label, value] of [
      ['a day that does not exist', '2010-02-30'],
      ['a date in the future', birthdateFor(0, 1)],
      ['a date before 1900', '1899-12-31'],
      ['a date not written YYYY-MM-DD', '2010-2-3'],
      ['a number', 20100203],
      ['nothing', undefined],
    ] as const) {
      expect((await enterBirthdate(churchId, 'ned', value)).status, label).toBe(400)
    }

    expect(peopleCalls()).toEqual([])
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBeNull()
  })

  it('answers 400 to a body that is not a JSON object, 404 to a person Phon does not know, 405 to a POST and 401 to no one', async () => {
    const { churchId } = await syncedChurch()

    const notJson = await asMember(churchId, 'ned', '/me/birthdate', {
      method: 'PUT',
      body: 'birthdate',
    })
    expect(notJson.status).toBe(400)
    expect((await enterBirthdate(churchId, 'stranger', birthdateFor(15))).status).toBe(404)
    expect((await asMember(churchId, 'ned', '/me/birthdate', { method: 'POST' })).status).toBe(405)
    const anonymous = await exports.default.fetch('https://phon.test/me/birthdate', {
      method: 'PUT',
      body: JSON.stringify({ birthdate: birthdateFor(15) }),
    })
    expect(anonymous.status).toBe(401)
    expect(peopleCalls()).toEqual([])
  })
})

describe('a birthdate a person enters that makes them 13 to 17 while they hold a role', () => {
  it('makes them a member at once, live socket included', async () => {
    const { services, churchId } = await syncedChurch()
    await seedChurch({
      churchId,
      people: [{ personId: 'ned', name: 'Ned Achebe', role: 'chat-admin', birthdate: null }],
      channels: [],
    })
    // On no team, only the role opens announcements to them.
    services.removeMember('31', 'ned')
    await runScheduled()
    const socket = await openSocket(churchId, 'ned', 'announcements')

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(16))).status).toBe(200)

    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await readMe(churchId, 'ned')).toMatchObject({ role: 'member' })
  })

  it('closes every channel it takes away, when an 18 or older one was stored while it was checked', async () => {
    const { churchId } = await syncedChurch()
    await seedChurch({
      churchId,
      people: [],
      channels: [
        { channelId: 'trio', name: 'Trio', kind: 'private', members: ['ned', 'pia', 'lou'] },
      ],
    })
    const sockets: Awaited<ReturnType<typeof openSocket>>[] = []
    network.stubPath('GET', `${PLANNING_CENTER}/people/v2/people/ned`, async () => {
      // An admin approves Ned's earlier entry, and the channels only adults open are opened.
      const directory = env.CHURCH_DIRECTORY.getByName(churchId)
      await directory.recordBirthdate(churchId, 'ned', birthdateFor(30))
      sockets.push(
        await openSocket(churchId, 'ned', 'general'),
        await openSocket(churchId, 'ned', 'trio'),
        await openSocket(churchId, 'pia', 'trio'),
      )
      const attributes = { birthdate: birthdateFor(15), status: 'active', inactivated_at: null }
      return Response.json({ data: { type: 'Person', id: 'ned', attributes } })
    })

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(409)

    expect(sockets).toHaveLength(3)
    expect(await Promise.all(sockets.map((socket) => socket.closed()))).toEqual(
      sockets.map(() => ({ code: 4403, reason: 'No longer a member' })),
    )
  })
})

describe('a birthdate a person enters that makes them under 13', () => {
  it('is written to Planning Center and takes the person out of Phon, live socket included', async () => {
    const { people, churchId } = await syncedChurch()
    const socket = await openSocket(churchId, 'ned', 'team-31')
    const birthdate = birthdateFor(10)

    const response = await enterBirthdate(churchId, 'ned', birthdate)

    expect(await statusOf(response)).toEqual({
      status: 200,
      body: { birthdate, pendingBirthdate: null, ageGroup: 'under-13' },
    })
    expect(people.writes().map((write) => [write.personId, write.birthdate])).toEqual([
      ['ned', birthdate],
    ])
    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
    expect((await asMember(churchId, 'ned', '/channels/general/messages')).status).toBe(404)

    await runScheduled()

    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
  })

  it('is not kept in Phon, before the next sync or after it', async () => {
    const { churchId } = await syncedChurch()
    const held = () =>
      runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_directory, state) =>
        state.storage.sql.exec("SELECT * FROM birthdates WHERE person_id = 'ned'").toArray(),
      )

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(10))).status).toBe(200)

    expect(await held()).toEqual([])
    await runScheduled()
    expect(await held()).toEqual([])
  })

  it('takes away a chat admin role with the person, so a corrected adult birthdate brings them back as a member', async () => {
    const { services, churchId } = await syncedChurch()
    await seedChurch({
      churchId,
      people: [{ personId: 'ned', name: 'Ned Achebe', role: 'chat-admin', birthdate: null }],
      channels: [],
    })
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(10))).status).toBe(200)
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)

    services.setBirthdate('ned', birthdateFor(30))
    await runScheduled()

    const me = await asMember(churchId, 'ned', '/me')
    expect(me.status).toBe(200)
    expect(((await me.json()) as Member).role).toBe('member')
  })

  it('leaves each small group as it was for its adults: a minor never counted toward its three', async () => {
    const { churchId } = await syncedChurch()
    await seedChurch({
      churchId,
      people: [],
      channels: [
        {
          channelId: 'tuesday',
          name: 'Tuesday group',
          kind: 'small-group',
          members: ['ned', 'pia', 'max', 'lou'],
        },
        {
          channelId: 'thursday',
          name: 'Thursday group',
          kind: 'small-group',
          members: ['ned', 'pia', 'max'],
        },
      ],
    })
    const thursday = async () =>
      Promise.all(
        ['pia', 'max'].map(
          async (personId) =>
            (await asMember(churchId, personId, '/channels/thursday/messages')).status,
        ),
      )
    expect(await thursday()).toEqual([404, 404])
    const sockets = []
    for (const personId of ['pia', 'max', 'lou']) {
      sockets.push(await openSocket(churchId, personId, 'tuesday'))
    }

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(10))).status).toBe(200)

    expect(await thursday()).toEqual([404, 404])
    sockets[0]?.send({ type: 'send', body: 'Still on for Tuesday' })
    for (const socket of sockets) {
      expect(await socket.nextFrame()).toMatchObject({
        type: 'message',
        message: { authorId: 'pia', body: 'Still on for Tuesday' },
      })
    }
    for (const socket of sockets) socket.close()
  })
})

describe('a birthdate a person enters that makes them 18 or older', () => {
  it("stays pending, alerts the admins and the person's team leaders, and is written only after an admin approves it", async () => {
    const expo = fakeExpoPush()
    const { planningCenter, people, churchId } = await syncedChurch()
    const birthdate = birthdateFor(30)

    const response = await enterBirthdate(churchId, 'ned', birthdate)

    expect(await statusOf(response)).toEqual({
      status: 200,
      body: { birthdate: null, pendingBirthdate: birthdate, ageGroup: 'minor' },
    })
    const payload = (to: string) => ({
      to,
      title: 'Birthdate to approve',
      body: 'Ned Achebe entered a birthdate that makes them 18 or older. An admin approves it in Phon.',
      data: { birthdateRequestFor: 'ned' },
      sound: 'default',
      priority: 'high',
      interruptionLevel: 'active',
      channelId: 'messages',
      badge: 0,
    })
    expect(expo.pushes()).toEqual([
      payload(tokenOf('ada')),
      payload(tokenOf('gil')),
      payload(tokenOf('lou')),
    ])
    expect(people.writes()).toEqual([])
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({
      requests: [{ personId: 'ned', name: 'Ned Achebe', birthdate }],
    })
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: null,
      pendingBirthdate: birthdate,
      ageGroup: 'minor',
    })

    expect((await approveBirthdate(churchId, 'gil', 'ned')).status).toBe(204)

    expect(people.writes()).toEqual([
      {
        personId: 'ned',
        birthdate,
        authorization: `Bearer ${planningCenter.accessTokenOf('sync')}`,
      },
    ])
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate,
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('lifts the youth rule once an admin approves it, and not while it is pending', async () => {
    fakeExpoPush()
    const { churchId } = await syncedChurch()
    const general = async () => ({
      listed: (await listChannels(churchId, 'ned')).channels.some((c) => c.id === 'general'),
      history: (await asMember(churchId, 'ned', '/channels/general/messages')).status,
    })
    expect(await general()).toEqual({ listed: false, history: 404 })

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    expect(await general()).toEqual({ listed: false, history: 404 })

    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(204)

    expect(await general()).toEqual({ listed: true, history: 200 })
    expect((await postMessage(churchId, 'ned', 'general', 'Glad to be here')).body).toBe(
      'Glad to be here',
    )
  })

  it('alerts no admin or team leader inside their quiet hours, and the admin finds the request once they end', async () => {
    const expo = fakeExpoPush()
    const { churchId } = await syncedChurch()
    const zone = zoneAhead(0)
    const quiet = { quietHours: { ...quietWindowAround(zone), timeZone: zone } }
    for (const personId of ['ada', 'lou']) {
      expect((await setQuietHours(churchId, personId, quiet)).status).toBe(204)
    }

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect(expo.pushes().map((push) => push.to)).toEqual([tokenOf('gil')])

    const over = { quietHours: { ...quietWindowAway(zone), timeZone: zone } }
    expect((await setQuietHours(churchId, 'ada', over)).status).toBe(204)
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({
      requests: [
        {
          personId: 'ned',
          name: 'Ned Achebe',
          birthdate: birthdateFor(30),
        },
      ],
    })
    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(204)
  })

  it('alerts an admin and a team leader whose quiet hours do not hold now', async () => {
    const expo = fakeExpoPush()
    const { churchId } = await syncedChurch()
    const zone = zoneAhead(0)
    const away = { quietHours: { ...quietWindowAway(zone), timeZone: zone } }
    for (const personId of ['ada', 'lou']) {
      expect((await setQuietHours(churchId, personId, away)).status).toBe(204)
    }

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect(expo.pushes().map((push) => push.to)).toEqual([
      tokenOf('ada'),
      tokenOf('gil'),
      tokenOf('lou'),
    ])
  })

  it("alerts no device the registry now lists for another church, though this church's row of it is left", async () => {
    const expo = fakeExpoPush()
    const { churchId } = await syncedChurch()
    const other = await seedChurch({
      people: [{ personId: 'ada', name: 'Ada Brandt' }],
      channels: [],
    })
    expect((await registerDevice(other.churchId, 'ada', tokenOf('ada'))).status).toBe(204)

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect(expo.pushes().map((push) => push.to)).toEqual([tokenOf('gil'), tokenOf('lou')])
  })

  it('lists the requests oldest first', async () => {
    fakeExpoPush()
    const { churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    expect((await enterBirthdate(churchId, 'gil', birthdateFor(40))).status).toBe(200)

    const { requests } = await readBirthdateRequests(churchId, 'ada')

    expect(requests.map((request) => [request.personId, request.birthdate])).toEqual([
      ['ned', birthdateFor(30)],
      ['gil', birthdateFor(40)],
    ])
  })

  it('refuses a member, a chat admin and a team leader with 403 on the list, the approval and the decline', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    expect((await setRole(churchId, 'ada', 'max', 'chat-admin')).status).toBe(204)

    for (const personId of ['pia', 'max', 'lou']) {
      expect((await asMember(churchId, personId, '/birthdate-requests')).status, personId).toBe(403)
      expect((await approveBirthdate(churchId, personId, 'ned')).status, personId).toBe(403)
      expect((await declineBirthdate(churchId, personId, 'ned')).status, personId).toBe(403)
    }

    expect(people.writes()).toEqual([])
    expect((await readBirthdate(churchId, 'ned')).pendingBirthdate).toBe(birthdateFor(30))
  })

  it('refuses an admin approving their own birthdate, and lets another admin approve it', async () => {
    const expo = fakeExpoPush()
    const { people, churchId } = await syncedChurch()

    expect((await enterBirthdate(churchId, 'gil', birthdateFor(40))).status).toBe(200)

    expect(expo.pushes().map((push) => push.to)).toEqual([tokenOf('ada'), tokenOf('kai')])
    expect((await approveBirthdate(churchId, 'gil', 'gil')).status).toBe(403)
    expect((await declineBirthdate(churchId, 'gil', 'gil')).status).toBe(403)
    expect(people.writes()).toEqual([])
    expect((await approveBirthdate(churchId, 'ada', 'gil')).status).toBe(204)
    expect((await readBirthdate(churchId, 'gil')).ageGroup).toBe('adult')
  })

  it('is cleared by a decline, with nothing written', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect((await declineBirthdate(churchId, 'ada', 'ned')).status).toBe(204)

    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: null,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(people.writes()).toEqual([])
    expect((await declineBirthdate(churchId, 'ada', 'ned')).status).toBe(404)
    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(404)
  })

  it('alerts no one again for the same birthdate, and again for a different one, which replaces it', async () => {
    const expo = fakeExpoPush()
    const { churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    expect(expo.pushes()).toHaveLength(3)

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    expect(expo.pushes()).toHaveLength(3)

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(31))).status).toBe(200)
    expect(expo.pushes()).toHaveLength(6)
    expect((await readBirthdateRequests(churchId, 'ada')).requests).toMatchObject([
      { personId: 'ned', birthdate: birthdateFor(31) },
    ])
  })

  it('is cleared by a 13 to 17 birthdate entered while it waits, which applies at once', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(17))).status).toBe(200)

    expect(people.writes().map((write) => write.birthdate)).toEqual([birthdateFor(17)])
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('is cleared by a 13 to 17 birthdate Planning Center refuses, since the person has said it is wrong', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    people.refuseNext()

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(17))).status).toBe(502)

    expect(people.writes()).toEqual([])
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
    expect((await readBirthdate(churchId, 'ned')).pendingBirthdate).toBeNull()
  })

  it('is approved only as the date the admin saw, and an approval of an earlier one changes nothing', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    const [seen, entered] = [birthdateFor(30), birthdateFor(31)]
    expect((await enterBirthdate(churchId, 'ned', seen)).status).toBe(200)
    expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(200)

    const refused = await approveBirthdate(churchId, 'ada', 'ned', { birthdate: seen })

    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ problem: 'birthdate-changed' })
    expect(people.writes()).toEqual([])
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: null,
      pendingBirthdate: entered,
      ageGroup: 'minor',
    })
    // A body that does not say which date the admin saw is no approval of the one waiting.
    for (const body of [{ birthdate: 19990505 }, { birthdate: null }, [entered]]) {
      expect((await approveBirthdate(churchId, 'ada', 'ned', body)).status).toBe(400)
    }
    expect(people.writes()).toEqual([])

    const approved = await approveBirthdate(churchId, 'ada', 'ned', { birthdate: entered })
    expect(approved.status).toBe(204)
    expect(people.writes().map((write) => write.birthdate)).toEqual([entered])
  })

  it('is declined only as the date the admin saw, and a decline of an earlier one keeps it waiting', async () => {
    fakeExpoPush()
    const { churchId } = await syncedChurch()
    const [seen, entered] = [birthdateFor(30), birthdateFor(31)]
    expect((await enterBirthdate(churchId, 'ned', seen)).status).toBe(200)
    expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(200)

    const refused = await declineBirthdate(churchId, 'ada', 'ned', { birthdate: seen })

    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ problem: 'birthdate-changed' })
    expect((await declineBirthdate(churchId, 'ada', 'ned', { birthdate: null })).status).toBe(400)
    expect((await readBirthdateRequests(churchId, 'ada')).requests).toMatchObject([
      { personId: 'ned', birthdate: entered },
    ])

    const declined = await declineBirthdate(churchId, 'ada', 'ned', { birthdate: entered })
    expect(declined.status).toBe(204)
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('answers 502 to an approval Planning Center refuses, and keeps the request', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    people.refuseNext()

    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(502)

    expect(people.writes()).toEqual([])
    expect((await readBirthdate(churchId, 'ned')).pendingBirthdate).toBe(birthdateFor(30))
    expect((await readBirthdateRequests(churchId, 'ada')).requests).toHaveLength(1)
  })

  it('is dropped by the next sync once Planning Center has a birthdate for the person', async () => {
    fakeExpoPush()
    const { services, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    services.setBirthdate('ned', birthdateFor(33))
    await runScheduled()

    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: birthdateFor(33),
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
  })

  it('still waits for approval when the alert cannot reach Expo', async () => {
    network.stub('POST', EXPO_PUSH_ENDPOINT, () => new Response('down', { status: 503 }))
    const { churchId } = await syncedChurch()

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect((await readBirthdateRequests(churchId, 'ada')).requests).toHaveLength(1)
  })

  it('answers 405 to the wrong methods, and 401 to no one', async () => {
    const { churchId } = await syncedChurch()

    expect(
      (await asMember(churchId, 'ada', '/birthdate-requests', { method: 'POST' })).status,
    ).toBe(405)
    expect(
      (await asMember(churchId, 'ada', '/birthdate-requests/ned/approval', { method: 'GET' }))
        .status,
    ).toBe(405)
    expect(
      (await asMember(churchId, 'ada', '/birthdate-requests/ned', { method: 'GET' })).status,
    ).toBe(405)
    for (const [method, path] of [
      ['GET', '/birthdate-requests'],
      ['POST', '/birthdate-requests/ned/approval'],
      ['DELETE', '/birthdate-requests/ned'],
    ] as const) {
      const response = await exports.default.fetch(`https://phon.test${path}`, { method })
      expect(response.status, path).toBe(401)
    }
  })
})

describe('a birthdate entered while an approval waits on Planning Center', () => {
  /** A church whose member Ned waits for an admin to approve `seen`. */
  async function churchWithRequest(seen: string) {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', seen)).status).toBe(200)
    return { people, churchId }
  }

  it('refuses the approval of the earlier adult date and keeps the new one waiting', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(31)]
    const { churchId, people } = await churchWithRequest(seen)
    // Not through the route: an answer held inside another request stalls the entry beside it.
    const held = network.holdNextPath('GET', `${PLANNING_CENTER}/people/v2/people/ned`)
    const approval = approveStored(env, { churchId, personId: 'ada' }, 'ned', seen)
    await held.reached
    const entry = await enterBirthdate(churchId, 'ned', entered)
    held.release()
    const result = {
      entry: entry.status,
      approval: await approval,
      writes: people.writes().map((write) => write.birthdate),
      status: await readBirthdate(churchId, 'ned'),
      requests: (await readBirthdateRequests(churchId, 'ada')).requests.length,
    }
    expect(result).toEqual({
      entry: 200,
      approval: 'changed',
      writes: [],
      status: { birthdate: null, pendingBirthdate: entered, ageGroup: 'minor' },
      requests: 1,
    })
  })

  it('never writes the adult date over an under-18 one the person has entered since', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId, people } = await churchWithRequest(seen)
    // Not through the route: an answer held inside another request stalls the entry beside it.
    const held = network.holdNextPath('GET', `${PLANNING_CENTER}/people/v2/people/ned`)
    const approval = approveStored(env, { churchId, personId: 'ada' }, 'ned', seen)
    await held.reached
    const entry = await enterBirthdate(churchId, 'ned', entered)
    held.release()
    await approval
    expect({
      entry: entry.status,
      writes: people.writes().map((write) => write.birthdate),
      status: await readBirthdate(churchId, 'ned'),
    }).toEqual({
      entry: 200,
      writes: [entered],
      status: { birthdate: entered, pendingBirthdate: null, ageGroup: 'minor' },
    })
  })

  it('never writes the adult date over an under-18 one that Planning Center is still being sent', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId, people } = await churchWithRequest(seen)
    const url = `${PLANNING_CENTER}/people/v2/people/ned`
    // Neither goes through the route: an answer held inside a request stalls the ones beside it.
    const read = network.holdNextPath('GET', url)
    const approval = approveStored(env, { churchId, personId: 'ada' }, 'ned', seen)
    await read.reached
    const write = network.holdNextPath('PATCH', url)
    const entry = storeEntry(env, { churchId, personId: 'ned' }, entered)
    await write.reached
    read.release()
    const approved = await approval
    write.release()
    await entry
    await runScheduled()
    expect({
      approved,
      writes: people.writes().map((made) => made.birthdate),
      status: await readBirthdate(churchId, 'ned'),
    }).toEqual({
      approved: 'not-found',
      writes: [entered],
      status: { birthdate: entered, pendingBirthdate: null, ageGroup: 'minor' },
    })
  })

  /** Approves Ned's waiting date, held while Planning Center answers the write. */
  async function approvalBeingWritten(churchId: string, seen: string) {
    const write = network.holdNextPath('PATCH', `${PLANNING_CENTER}/people/v2/people/ned`)
    const approval = approveStored(env, { churchId, personId: 'ada' }, 'ned', seen)
    await write.reached
    return { approval, release: write.release }
  }

  it('is not saved while the approval is being written, so a person told it is saved keeps it', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId, people } = await churchWithRequest(seen)
    const { approval, release } = await approvalBeingWritten(churchId, seen)
    const during = await enterBirthdate(churchId, 'ned', entered)
    const waiting = (await readBirthdateRequests(churchId, 'ada')).requests.length
    release()
    const approved = await approval
    await runScheduled()
    expect({
      during: during.status,
      waiting,
      approved,
      after: (await enterBirthdate(churchId, 'ned', entered)).status,
      writes: people.writes().map((made) => made.birthdate),
      birthdate: (await readBirthdate(churchId, 'ned')).birthdate,
    }).toEqual({
      during: 502,
      waiting: 1,
      approved: 'approved',
      after: 409,
      writes: [seen],
      birthdate: seen,
    })
  })

  it('is not saved while the approval is being written, though the directory could have left memory', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId } = await churchWithRequest(seen)
    const { approval, release } = await approvalBeingWritten(churchId, seen)
    // Not awaited before the entry: an eviction waits for whatever keeps the directory in memory.
    const evicted = evictDurableObject(env.CHURCH_DIRECTORY.getByName(churchId))
    await Promise.race([evicted, new Promise((resolve) => setTimeout(resolve, 1_000))])
    const during = (await enterBirthdate(churchId, 'ned', entered)).status
    release()
    const approved = await approval
    await evicted
    expect({ during, approved }).toEqual({ during: 502, approved: 'approved' })
  })

  it('is taken again once the approval has failed, unless another one is still being written', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId, people } = await churchWithRequest(seen)
    people.refuseNext()
    const first = await approvalBeingWritten(churchId, seen)
    people.refuseNext()
    const second = await approveStored(env, { churchId, personId: 'gil' }, 'ned', seen)
    const during = (await enterBirthdate(churchId, 'ned', entered)).status
    first.release()
    expect({
      second,
      during,
      first: await first.approval,
      after: (await enterBirthdate(churchId, 'ned', entered)).status,
      writes: people.writes().map((made) => made.birthdate),
    }).toEqual({
      second: 'write-failed',
      during: 502,
      first: 'write-failed',
      after: 200,
      writes: [entered],
    })
  })

  it('is taken a minute later when the approval could not say its write was over', async () => {
    const [seen, entered] = [birthdateFor(30), birthdateFor(15)]
    const { churchId, people } = await churchWithRequest(seen)
    people.refuseNext()
    const ending = vi.spyOn(ChurchDirectory.prototype, 'endApproval').mockImplementation(() => {
      throw new Error('The directory is gone')
    })
    try {
      expect(await approveStored(env, { churchId, personId: 'ada' }, 'ned', seen)).toBe(
        'write-failed',
      )
      expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(502)
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_001 })
      expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(200)
    } finally {
      vi.useRealTimers()
      ending.mockRestore()
    }
  })
})

describe('when Planning Center already holds a birthdate before a write', () => {
  it('refuses a self-entered under-18 birthdate with 409, writes nothing, stores the Planning Center date and unlocks adult channels', async () => {
    const { planningCenter, people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
    })
    // Staff add it in Planning Center after the sync.
    people.setBirthdate('oli', '1980-05-02')
    const syncReads = people.reads().length
    expect((await listChannels(churchId, 'oli')).channels.some((c) => c.id === 'general')).toBe(
      false,
    )

    const response = await enterBirthdate(churchId, 'oli', birthdateFor(16))

    expect(response.status).toBe(409)
    expect(people.reads().slice(syncReads)).toEqual([
      { personId: 'oli', authorization: `Bearer ${planningCenter.accessTokenOf('sync')}` },
    ])
    expect(people.writes()).toEqual([])
    expect(people.birthdateOf('oli')).toBe('1980-05-02')
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: '1980-05-02',
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect((await listChannels(churchId, 'oli')).channels.some((c) => c.id === 'general')).toBe(
      true,
    )
    expect(
      (await readPeopleWithoutBirthdate(churchId, 'ada')).people.map((p) => p.personId),
    ).not.toContain('oli')
  })

  it('refuses a team volunteer entry when staff added a birthdate since the last sync, and drops any pending request', async () => {
    fakeExpoPush()
    const { people, services, churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    const held = birthdateFor(14)
    people.setBirthdate('ned', held)
    services.setBirthdate('ned', held)

    const response = await enterBirthdate(churchId, 'ned', birthdateFor(17))

    expect(response.status).toBe(409)
    expect(people.writes()).toEqual([])
    expect(people.birthdateOf('ned')).toBe(held)
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: held,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('takes the person out and closes live sockets when a self-entry discovers an under-13 birthdate in Planning Center', async () => {
    const { people, churchId } = await syncedChurch()
    const socket = await openSocket(churchId, 'ned', 'team-31')
    const held = birthdateFor(11)
    people.setBirthdate('ned', held)

    const response = await enterBirthdate(churchId, 'ned', birthdateFor(16))

    expect(response.status).toBe(409)
    expect(people.writes()).toEqual([])
    expect(people.birthdateOf('ned')).toBe(held)
    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
  })

  it('refuses an 18+ self-entry with 409 when Planning Center already holds a birthdate, sends no push, drops the request and applies the age rule', async () => {
    const expo = fakeExpoPush()
    const { planningCenter, people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
    })
    // Staff add both in Planning Center after the sync.
    people.setBirthdate('oli', '1980-05-02')
    people.setBirthdate('ned', birthdateFor(10))
    const syncReads = people.reads().length
    const nedSocket = await openSocket(churchId, 'ned', 'team-31')

    expect((await enterBirthdate(churchId, 'oli', birthdateFor(30))).status).toBe(409)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(409)

    expect(people.reads().slice(syncReads)).toEqual([
      { personId: 'oli', authorization: `Bearer ${planningCenter.accessTokenOf('sync')}` },
      { personId: 'ned', authorization: `Bearer ${planningCenter.accessTokenOf('sync')}` },
    ])
    expect(people.writes()).toEqual([])
    expect(expo.pushes()).toEqual([])
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: '1980-05-02',
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect((await listChannels(churchId, 'oli')).channels.some((c) => c.id === 'general')).toBe(
      true,
    )
    expect(await nedSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('keeps an 18+ self-entry pending and still alerts admins when reading Planning Center fails', async () => {
    const expo = fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    people.refuseNextRead(500)
    const entered = birthdateFor(30)

    const response = await enterBirthdate(churchId, 'ned', entered)

    expect(await statusOf(response)).toEqual({
      status: 200,
      body: { birthdate: null, pendingBirthdate: entered, ageGroup: 'minor' },
    })
    expect(people.writes()).toEqual([])
    expect(expo.pushes()).toHaveLength(3)
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({
      requests: [
        {
          personId: 'ned',
          name: 'Ned Achebe',
          birthdate: entered,
        },
      ],
    })
  })

  it('refuses an approval with 409 when Planning Center holds a minor birthdate, writes nothing, drops the request and keeps the youth rule', async () => {
    fakeExpoPush()
    const held = birthdateFor(17)
    const { planningCenter, people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
      held: { oli: null },
    })
    expect((await enterBirthdate(churchId, 'oli', birthdateFor(28))).status).toBe(200)
    people.setBirthdate('oli', held)

    const response = await approveBirthdate(churchId, 'ada', 'oli')

    expect(response.status).toBe(409)
    expect(people.reads().at(-1)).toEqual({
      personId: 'oli',
      authorization: `Bearer ${planningCenter.accessTokenOf('sync')}`,
    })
    expect(people.writes()).toEqual([])
    expect(people.birthdateOf('oli')).toBe(held)
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: held,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
    expect((await listChannels(churchId, 'oli')).channels.some((c) => c.id === 'general')).toBe(
      false,
    )
  })

  it('refuses an approval with 409 when Planning Center holds a different adult birthdate, writes nothing, stores that date and unlocks adult channels', async () => {
    fakeExpoPush()
    const held = '1985-06-15'
    const { people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
      held: { oli: null },
    })
    expect((await enterBirthdate(churchId, 'oli', '1999-05-05')).status).toBe(200)
    people.setBirthdate('oli', held)

    expect((await approveBirthdate(churchId, 'ada', 'oli')).status).toBe(409)

    expect(people.writes()).toEqual([])
    expect(people.birthdateOf('oli')).toBe(held)
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: held,
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
    expect((await listChannels(churchId, 'oli')).channels.some((c) => c.id === 'general')).toBe(
      true,
    )
  })

  it('takes the person out and closes live sockets when an approval discovers an under-13 or future birthdate in Planning Center', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
      held: { oli: null, ned: null },
    })
    const oliSocket = await openSocket(churchId, 'oli', 'announcements')
    const nedSocket = await openSocket(churchId, 'ned', 'team-31')
    expect((await enterBirthdate(churchId, 'oli', birthdateFor(30))).status).toBe(200)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    people.setBirthdate('oli', birthdateFor(10))
    people.setBirthdate('ned', birthdateFor(0, 5))

    expect((await approveBirthdate(churchId, 'ada', 'oli')).status).toBe(409)
    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(409)

    expect(people.writes()).toEqual([])
    expect(await oliSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await nedSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect((await asMember(churchId, 'oli', '/me')).status).toBe(404)
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })

  it('treats a Planning Center birthdate before 1900 as none on file, so both an entry and an approval write as today', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
      held: { ned: '1899-12-31', oli: '1015-06-12' },
    })
    const syncReads = people.reads().length
    const minorDate = birthdateFor(16)
    const adultDate = birthdateFor(32)

    expect((await enterBirthdate(churchId, 'ned', minorDate)).status).toBe(200)
    expect((await enterBirthdate(churchId, 'oli', adultDate)).status).toBe(200)
    expect((await approveBirthdate(churchId, 'ada', 'oli')).status).toBe(204)

    expect(
      people
        .reads()
        .slice(syncReads)
        .map((read) => read.personId),
    ).toEqual(['ned', 'oli', 'oli'])
    expect(people.writes().map((write) => [write.personId, write.birthdate])).toEqual([
      ['ned', minorDate],
      ['oli', adultDate],
    ])
    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: minorDate,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: adultDate,
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
  })

  it('answers 502 and changes nothing when reading Planning Center fails on entry or on approval', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch()
    people.refuseNextRead(500)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(404)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(429)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(() =>
      Response.json({
        data: { type: 'Person', id: 'other', attributes: { birthdate: '1980-05-02' } },
      }),
    )
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(() =>
      Response.json({
        data: { type: 'Household', id: 'ned', attributes: { birthdate: '1980-05-02' } },
      }),
    )
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(() => Response.json({ data: { type: 'Person', id: 'ned' } }))
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(() => new Response('not json', { status: 200 }))
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    people.refuseNextRead(() => {
      throw new TypeError('connection reset')
    })
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(502)

    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: null,
      pendingBirthdate: null,
      ageGroup: 'minor',
    })

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)
    people.refuseNextRead(500)
    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(502)

    expect(people.writes()).toEqual([])
    expect((await readBirthdate(churchId, 'ned')).pendingBirthdate).toBe(birthdateFor(30))
    expect((await readBirthdateRequests(churchId, 'ada')).requests).toHaveLength(1)
  })

  it('answers 503 and keeps the request when approving in a church with no sync connection', async () => {
    fakeExpoPush()
    const { churchId } = await seedChurch({
      people: [
        { personId: 'ada', name: 'Ada Brandt', role: 'admin', birthdate: birthdateFor(44) },
        { personId: 'ned', name: 'Ned Achebe', birthdate: null },
      ],
      channels: [],
    })
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(503)

    expect(peopleCalls()).toEqual([])
    expect((await readBirthdate(churchId, 'ned')).pendingBirthdate).toBe(birthdateFor(30))
    expect((await readBirthdateRequests(churchId, 'ada')).requests).toHaveLength(1)
  })
})

describe('a birthdate stored while a roster sync is between its read and its apply', () => {
  /**
   * Runs `during` while a sync waits on one Planning Center answer, then lets the sync finish. The
   * answer held is the Group types, which the sync reads after Services, unless another is named.
   */
  async function whileSyncing(during: () => Promise<void>, path = '/groups/v2/group_types') {
    const held = network.holdNextPath('GET', `${PLANNING_CENTER}${path}`)
    const sync = runScheduled()
    await held.reached
    try {
      await during()
    } finally {
      held.release()
      await sync
    }
  }

  /** What the church's storage holds of a person, whether or not they are still in Phon. */
  function stored(churchId: string, personId: string) {
    return runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_directory, state) => {
      const column = (name: string, table: string) =>
        state.storage.sql
          .exec(
            `SELECT ${name} AS value FROM ${table} WHERE church_id = ? AND person_id = ?`,
            churchId,
            personId,
          )
          .toArray()
          .map((row) => row.value)
      return {
        birthdates: column('birthdate', 'birthdates'),
        photos: column('url', 'avatars'),
        memberships: column('channel_id', 'memberships'),
        leads: column('channel_id', 'team_leaders'),
      }
    })
  }

  it('keeps a person it makes under 13 out, until a later sync reads a corrected one', async () => {
    const { planningCenter, services, organizationId, churchId } = await syncedChurch()
    services.setLeaders('31', [lou, ned])
    await runScheduled()
    const socket = await openSocket(churchId, 'ned', 'team-31')
    const birthdate = birthdateFor(10)

    await whileSyncing(async () => {
      expect((await enterBirthdate(churchId, 'ned', birthdate)).status).toBe(200)
    })

    const refused = await signIn(planningCenter, { organizationId, personId: 'ned' })
    expect(refused.session.status).toBe(403)
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
    expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await stored(churchId, 'ned')).toEqual({
      birthdates: [],
      photos: [],
      memberships: [],
      leads: [],
    })

    await runScheduled()
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)

    services.setBirthdate('ned', birthdateFor(14))
    await runScheduled()
    expect((await signIn(planningCenter, { organizationId, personId: 'ned' })).session.status).toBe(
      200,
    )
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(birthdateFor(14))
  })

  it('keeps a person it makes under 13 out when a second sync takes them out before it is stored', async () => {
    const { planningCenter, organizationId, churchId } = await syncedChurch()

    await whileSyncing(async () => {
      const written = network.holdNextPath('PATCH', `${PLANNING_CENTER}/people/v2/people/ned`)
      // Not through the route: an answer held inside another request ends the waiting sync early.
      const entry = storeEntry(env, { churchId, personId: 'ned' }, birthdateFor(10))
      await written.reached
      await runScheduled()
      const afterSecondSync = await asMember(churchId, 'ned', '/me')
      written.release()
      expect(await entry).toMatchObject({ ageGroup: 'under-13' })
      expect(afterSecondSync.status).toBe(404)
    })

    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
    const refused = await signIn(planningCenter, { organizationId, personId: 'ned' })
    expect(refused.session.status).toBe(403)
  })

  it('stays on file when it makes them 13 to 17, in a directory from before stored birthdates were counted too', async () => {
    const { services, churchId } = await syncedChurch()
    await runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_directory, state) => {
      state.storage.sql.exec('DROP TABLE IF EXISTS birthdate_writes')
    })

    await whileSyncing(async () => {
      expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(200)
    })

    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(birthdateFor(15))

    services.setBirthdate('ned', birthdateFor(17))
    await runScheduled()
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(birthdateFor(17))
  })

  it('stays on file when it is the one Planning Center holds, without the photo the sync read for an adult', async () => {
    const { services, people, churchId } = await syncedChurch()
    services.setBirthdate('ned', birthdateFor(41))
    services.setPhoto('ned', 'https://avatars.planningcenteronline.com/uploads/person/ned.jpg')
    // Staff correct the year in Planning Center after the sync read it.
    people.setBirthdate('ned', birthdateFor(14))

    await whileSyncing(async () => {
      expect((await enterBirthdate(churchId, 'ned', birthdateFor(15))).status).toBe(409)
    })

    expect(await stored(churchId, 'ned')).toMatchObject({
      birthdates: [birthdateFor(14)],
      photos: [],
    })
  })

  it('stays on file when an admin approves it', async () => {
    fakeExpoPush()
    const { churchId } = await syncedChurch()
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(30))).status).toBe(200)

    // Ned is on Worship, which the sync reads before Kids.
    await whileSyncing(async () => {
      expect((await approveBirthdate(churchId, 'ada', 'ned')).status).toBe(204)
    }, '/services/v2/teams/32/people')

    expect(await readBirthdate(churchId, 'ned')).toEqual({
      birthdate: birthdateFor(30),
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
  })

  it.each([
    { age: 10, kept: [] },
    { age: 15, kept: [birthdateFor(15)] },
  ])(
    'brings no one back who was taken out before it is stored, and is kept only from 13 (age $age)',
    async ({ age, kept }) => {
      const { services, churchId } = await syncedChurch()
      const written = network.holdNextPath('PATCH', `${PLANNING_CENTER}/people/v2/people/ned`)
      // Not through the route, as above.
      const entry = storeEntry(env, { churchId, personId: 'ned' }, birthdateFor(age))
      await written.reached
      services.removeMember('31', 'ned')
      await runScheduled()
      written.release()
      await entry

      expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
      expect((await stored(churchId, 'ned')).birthdates).toEqual(kept)
    },
  )

  it('takes the role of a chat admin on no team, whose People profile the sync had read, and so takes them out', async () => {
    const { churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
    })

    await whileSyncing(async () => {
      expect((await enterBirthdate(churchId, 'oli', birthdateFor(16))).status).toBe(200)
    }, '/people/v2/people/oli')

    expect((await asMember(churchId, 'oli', '/me')).status).toBe(404)
  })

  it('stays on file for a chat admin on no team, approved after the sync read their People profile', async () => {
    fakeExpoPush()
    const { churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
    })
    expect((await enterBirthdate(churchId, 'oli', birthdateFor(30))).status).toBe(200)

    await whileSyncing(async () => {
      expect((await approveBirthdate(churchId, 'ada', 'oli')).status).toBe(204)
    }, '/people/v2/people/oli')

    expect(await readBirthdate(churchId, 'oli')).toMatchObject({
      birthdate: birthdateFor(30),
      ageGroup: 'adult',
    })
  })

  it('keeps the record that a person left under 13 when the sync had read an older profile that says otherwise', async () => {
    const { services, people, churchId } = await syncedChurch()
    const directory = env.CHURCH_DIRECTORY.getByName(churchId)
    expect((await enterBirthdate(churchId, 'ned', birthdateFor(10))).status).toBe(200)
    services.removeMember('31', 'ned')
    people.setBirthdate('ned', birthdateFor(14))

    await whileSyncing(async () => {
      await directory.recordBirthdate(churchId, 'ned', birthdateFor(11))
    }, '/people/v2/people/ned')
    expect(await directory.leftUnder13Ids(churchId)).toEqual(['ned'])

    // The next sync reads after it, so it applies what the profile says.
    await runScheduled()
    expect(await directory.leftUnder13Ids(churchId)).toEqual([])
  })
})
