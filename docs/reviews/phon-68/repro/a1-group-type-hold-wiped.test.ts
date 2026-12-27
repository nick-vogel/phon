import type { SignInSession } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { asMember, listChannels, openSocket } from '../../../../apps/server/test/support/church.ts'
import { runScheduled } from '../../../../apps/server/test/support/deployed.ts'
import {
  asSession,
  connectChurch,
  connectSyncAccount,
  pcoChurchId,
  signIn,
} from '../../../../apps/server/test/support/flows.ts'
import { type FakeGroupType, fakeGroups } from '../../../../apps/server/test/support/groups.ts'
import { network } from '../../../../apps/server/test/support/network.ts'
import {
  fakePlanningCenter,
  newOrganizationId,
  PLANNING_CENTER,
} from '../../../../apps/server/test/support/planning-center.ts'
import { type FakeTeam, fakeServices } from '../../../../apps/server/test/support/services.ts'

const ana = { id: 'ana', name: 'Ana Ortiz' }
const bo = { id: 'bo', name: 'Bo Lindqvist' }
const cy = { id: 'cy', name: 'Cy Park' }
const dee = { id: 'dee', name: 'Dee Mensah' }
const eli = { id: 'eli', name: 'Eli Brandt' }
const hal = { id: 'hal', name: 'Hal Nakamura' }
const ivy = { id: 'ivy', name: 'Ivy Chen' }
const jo = { id: 'jo', name: 'Jo Adeyemi' }
const lou = { id: 'lou', name: 'Lou Varga' }

const TEAMS: FakeTeam[] = [{ id: '11', name: 'Worship', members: [ana, bo, lou], leaders: [ana] }]

const TWO_TYPES: FakeGroupType[] = [
  {
    id: '21',
    name: 'Small Groups',
    groups: [{ id: '301', name: 'Tuesday Night', members: [bo, cy, dee, eli] }],
  },
  {
    id: '22',
    name: 'Classes',
    groups: [{ id: '311', name: 'Membership Class', members: [hal, ivy, jo] }],
  },
]

async function setupChurch(groupTypes: FakeGroupType[] = TWO_TYPES) {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  fakeServices(planningCenter, { syncPersonId: 'sync', teams: TEAMS })
  fakeGroups(planningCenter, { syncPersonId: 'sync', groupTypes })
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
  return { planningCenter, organizationId, churchId: pcoChurchId(organizationId) }
}

async function enable(churchId: string, groupTypeId: string, enabled = true) {
  const response = await asMember(churchId, 'ana', `/group-types/${groupTypeId}/sync`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  expect(response.status).toBe(204)
}

async function listedSmallGroups(churchId: string, personId: string): Promise<string[]> {
  const { channels } = await listChannels(churchId, personId)
  return channels
    .filter((channel) => channel.kind === 'small-group')
    .map((channel) => channel.id)
    .sort()
}

function emptyGroupsPath(path: string): void {
  network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/${path}`, () =>
    Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
  )
}

async function heldLines(): Promise<string[]> {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await runScheduled()
    return logged.mock.calls
      .map((call) => call.map(String).join(' '))
      .filter((line) => line.includes('held back'))
  } finally {
    logged.mockRestore()
  }
}

describe('repro A1: turning off or deleting one Group type drops the hold on another still-enabled type', () => {
  it('keeps Small Groups held when an admin turns off Classes while both return empty groups', async () => {
    const { planningCenter, organizationId, churchId } = await setupChurch()
    await runScheduled()
    await enable(churchId, '21')
    await enable(churchId, '22')
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token: cyToken } = JSON.parse(run.sessionBody) as SignInSession
    const socket = await openSocket(churchId, 'cy', 'group-301')

    emptyGroupsPath('group_types/21/groups')
    emptyGroupsPath('group_types/22/groups')
    expect(await heldLines()).toHaveLength(1)

    await enable(churchId, '22', false)
    const lines = await heldLines()

    expect((await asSession(cyToken, '/me')).status).toBe(200)
    expect(lines).toHaveLength(1)
    expect(await listedSmallGroups(churchId, 'cy')).toEqual(['group-301'])
    expect((await asMember(churchId, 'hal', '/me')).status).toBe(404)
    socket.send({ type: 'send', body: 'Still here' })
    expect(await socket.nextFrame()).toMatchObject({ message: { body: 'Still here' } })
    socket.close()
  })

  it('keeps Small Groups held when an admin toggles a never-synced type on then off before an empty memberships read', async () => {
    const { planningCenter, organizationId, churchId } = await setupChurch()
    await runScheduled()
    await enable(churchId, '21')
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token: cyToken } = JSON.parse(run.sessionBody) as SignInSession

    await enable(churchId, '22', true)
    await enable(churchId, '22', false)
    emptyGroupsPath('groups/301/memberships')
    const lines = await heldLines()

    expect((await asSession(cyToken, '/me')).status).toBe(200)
    expect(lines).toHaveLength(1)
    expect(await listedSmallGroups(churchId, 'cy')).toEqual(['group-301'])
  })

  it('keeps Small Groups held when Classes is deleted in Planning Center on a tick where Small Groups returns empty groups', async () => {
    const { planningCenter, organizationId, churchId } = await setupChurch()
    await runScheduled()
    await enable(churchId, '21')
    await enable(churchId, '22')
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token: cyToken } = JSON.parse(run.sessionBody) as SignInSession

    fakeGroups(planningCenter, { syncPersonId: 'sync', groupTypes: [TWO_TYPES[0]!] })
    emptyGroupsPath('group_types/21/groups')
    const lines = await heldLines()

    expect((await asSession(cyToken, '/me')).status).toBe(200)
    expect(lines).toHaveLength(1)
    expect(await listedSmallGroups(churchId, 'cy')).toEqual(['group-301'])
    expect((await asMember(churchId, 'hal', '/me')).status).toBe(404)
  })

  it('keeps Small Groups held after Classes is disabled mid-sync during an empty-groups read', async () => {
    const { planningCenter, organizationId, churchId } = await setupChurch()
    await runScheduled()
    await enable(churchId, '21')
    await enable(churchId, '22')
    await runScheduled()
    const run = await signIn(planningCenter, { organizationId, personId: 'cy' })
    const { token: cyToken } = JSON.parse(run.sessionBody) as SignInSession

    let toggled = false
    network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/group_types/21/groups`, async () => {
      if (!toggled) {
        toggled = true
        await enable(churchId, '22', false)
      }
      return Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } })
    })
    emptyGroupsPath('group_types/22/groups')

    expect(await heldLines()).toHaveLength(1)
    const lines2 = await heldLines()
    expect((await asSession(cyToken, '/me')).status).toBe(200)
    expect(lines2).toHaveLength(1)
    expect(await listedSmallGroups(churchId, 'cy')).toEqual(['group-301'])
  })
})
