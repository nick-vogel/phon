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
    groups: [{ id: '311', name: 'Membership Class', members: [bo, hal, ivy, jo] }],
  },
]

async function setupChurch() {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  fakeServices(planningCenter, { syncPersonId: 'sync', teams: TEAMS })
  fakeGroups(planningCenter, { syncPersonId: 'sync', groupTypes: TWO_TYPES })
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

describe('repro A2: turning off one Group type while /group_types returns empty keeps its members signed in', () => {
  it('lets go of Classes members and removes Classes from dual-Group members while keeping Small Groups held', async () => {
    const { planningCenter, organizationId, churchId } = await setupChurch()
    await runScheduled()
    await enable(churchId, '21')
    await enable(churchId, '22')
    await runScheduled()
    const halRun = await signIn(planningCenter, { organizationId, personId: 'hal' })
    const { token: halToken } = JSON.parse(halRun.sessionBody) as SignInSession
    const halSocket = await openSocket(churchId, 'hal', 'group-311')
    const boClassSocket = await openSocket(churchId, 'bo', 'group-311')

    network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/group_types`, () =>
      Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
    )
    expect(await heldLines()).toHaveLength(1)

    await enable(churchId, '22', false)
    expect(await heldLines()).toHaveLength(1)

    expect((await asSession(halToken, '/me')).status).toBe(401)
    expect(await listedSmallGroups(churchId, 'cy')).toEqual(['group-301'])
    expect(await listedSmallGroups(churchId, 'bo')).toEqual(['group-301'])
    expect(await halSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(await boClassSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
  })
})
