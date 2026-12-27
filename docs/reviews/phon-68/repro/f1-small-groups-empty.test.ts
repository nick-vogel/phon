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
import { fakeGroups } from '../../../../apps/server/test/support/groups.ts'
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
const lou = { id: 'lou', name: 'Lou Varga' }

async function loggedSync(): Promise<string[]> {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await runScheduled()
    return logged.mock.calls.map((call) => call.map(String).join(' '))
  } finally {
    logged.mockRestore()
  }
}

async function setupGroupChurch(teams: FakeTeam[]) {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  fakeServices(planningCenter, { syncPersonId: 'sync', teams })
  fakeGroups(planningCenter, {
    syncPersonId: 'sync',
    groupTypes: [
      {
        id: '21',
        name: 'Small Groups',
        groups: [{ id: '301', name: 'Tuesday Night', members: [cy, dee, eli] }],
      },
    ],
  })
  expect(
    (
      await connectSyncAccount(planningCenter, {
        organizationId,
        personId: 'sync',
        administrator: true,
      })
    ).session.status,
  ).toBe(204)
  expect(
    (
      await connectChurch(planningCenter, {
        organizationId,
        personId: 'ana',
        administrator: true,
      })
    ).session.status,
  ).toBe(200)
  const churchId = pcoChurchId(organizationId)
  await runScheduled()
  expect(
    (
      await asMember(churchId, 'ana', '/group-types/21/sync', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      })
    ).status,
  ).toBe(204)
  await runScheduled()
  return { planningCenter, organizationId, churchId }
}

describe('repro: empty Groups response is not held back', () => {
  it.each([
    [
      'no group types at a Groups-only church',
      [] as FakeTeam[],
      () => {
        network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/group_types`, () =>
          Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
        )
      },
    ],
    [
      'no groups under an enabled type at a Groups-only church',
      [] as FakeTeam[],
      () => {
        network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/group_types/21/groups`, () =>
          Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
        )
      },
    ],
    [
      'no group types at a church with Services teams and Small Groups',
      [{ id: '11', name: 'Worship', members: [ana, bo, lou], leaders: [ana] }],
      () => {
        network.stubPath('GET', `${PLANNING_CENTER}/groups/v2/group_types`, () =>
          Response.json({ data: [], included: [], links: {}, meta: { total_count: 0 } }),
        )
      },
    ],
  ])('holds back and logs an empty Groups read: %s', async (_label, teams, emptyGroups) => {
    const { planningCenter, organizationId, churchId } = await setupGroupChurch(teams)
    const run = await signIn(planningCenter, { organizationId, personId: 'cy' })
    expect(run.session.status).toBe(200)
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    const socket = await openSocket(churchId, 'cy', 'group-301')

    emptyGroups()
    const lines = await loggedSync()
    const me = await asSession(token, '/me')

    try {
      expect({
        heldLogs: lines.filter((line) => line.includes(churchId) && line.includes('held')).length,
        meStatus: me.status,
      }).toEqual({ heldLogs: 1, meStatus: 200 })
      const { channels } = await listChannels(churchId, 'cy')
      expect(channels.filter((c) => c.kind === 'small-group').map((c) => c.id)).toEqual([
        'group-301',
      ])
      socket.send({ type: 'send', body: 'Still here' })
      expect(await socket.nextFrame()).toMatchObject({ message: { body: 'Still here' } })
    } finally {
      socket.close()
    }
  })
})
