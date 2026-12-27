import type { SignInSession } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { openSocket } from '../../../../apps/server/test/support/church.ts'
import { runScheduled } from '../../../../apps/server/test/support/deployed.ts'
import {
  asSession,
  connectSyncAccount,
  pcoChurchId,
  signIn,
} from '../../../../apps/server/test/support/flows.ts'
import { birthdateFor } from '../../../../apps/server/test/support/people.ts'
import {
  fakePlanningCenter,
  newOrganizationId,
} from '../../../../apps/server/test/support/planning-center.ts'
import { fakeServices } from '../../../../apps/server/test/support/services.ts'

const ana = { id: 'ana', name: 'Ana Ortiz' }
const bo = { id: 'bo', name: 'Bo Lindqvist' }
const cy = { id: 'cy', name: 'Cy Park' }
const kit = { id: 'kit', name: 'Kit Mensah', birthdate: birthdateFor(12) }

async function loggedSync(): Promise<string[]> {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await runScheduled()
    return logged.mock.calls.map((call) => call.map(String).join(' '))
  } finally {
    logged.mockRestore()
  }
}

describe('repro: Services roster that filters to zero eligible people is not held back', () => {
  it('holds back a sync when Services lists only an under-13 person at a church that had team members', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '11', name: 'Worship', members: [ana, bo, cy], leaders: [] }],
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
    const churchId = pcoChurchId(organizationId)
    await runScheduled()

    const run = await signIn(planningCenter, { organizationId, personId: 'bo' })
    expect(run.session.status).toBe(200)
    const { token } = JSON.parse(run.sessionBody) as SignInSession
    const socket = await openSocket(churchId, 'cy', 'team-11')

    for (const { id } of [ana, bo, cy]) services.removeMember('11', id)
    services.addMember('11', kit)
    const lines = await loggedSync()
    const me = await asSession(token, '/me')

    try {
      expect({
        heldLogs: lines.filter((line) => line.includes(churchId) && line.includes('held')).length,
        meStatus: me.status,
      }).toEqual({ heldLogs: 1, meStatus: 200 })
      socket.send({ type: 'send', body: 'Still here' })
      expect(await socket.nextFrame()).toMatchObject({ message: { body: 'Still here' } })
    } finally {
      socket.close()
    }
  })
})
