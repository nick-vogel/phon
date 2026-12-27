import type { Member, SignInSession } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import { runScheduled } from '../../../../apps/server/test/support/deployed.ts'
import {
  asSession,
  connectChurch,
  connectSyncAccount,
  signIn,
} from '../../../../apps/server/test/support/flows.ts'
import { network } from '../../../../apps/server/test/support/network.ts'
import { birthdateFor } from '../../../../apps/server/test/support/people.ts'
import {
  fakePlanningCenter,
  newOrganizationId,
  PLANNING_CENTER,
} from '../../../../apps/server/test/support/planning-center.ts'
import { fakeServices } from '../../../../apps/server/test/support/services.ts'

const PHOTO = 'https://avatars.planningcenteronline.com/uploads/person/ivy-1/avatar.jpg'

function stubChildPeopleProfile(personId: string, birthdate: string | null, avatar: string | null) {
  network.stubPath('GET', `${PLANNING_CENTER}/people/v2/people/${personId}`, () =>
    Response.json({
      data: {
        type: 'Person',
        id: personId,
        attributes: {
          first_name: personId,
          last_name: '',
          status: 'active',
          inactivated_at: null,
          child: true,
          birthdate,
          avatar,
        },
      },
    }),
  )
}

describe('repro: unlistedRoleHolders ignores People attributes.child === true', () => {
  it('takes out an off-roster admin whose People profile is marked child: true even with an adult birthdate', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    fakeServices(planningCenter, { syncPersonId: 'sync', teams: [] })
    expect(
      (
        await connectSyncAccount(planningCenter, {
          organizationId,
          personId: 'sync',
          administrator: true,
        })
      ).session.status,
    ).toBe(204)
    const connect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ivy',
      administrator: true,
      claims: { name: 'Ivy Chen' },
    })
    expect(connect.session.status).toBe(200)
    const { token } = JSON.parse(connect.sessionBody) as SignInSession

    stubChildPeopleProfile('ivy', birthdateFor(30), PHOTO)
    await runScheduled()

    const me = await asSession(token, '/me')
    const body = me.status === 200 ? ((await me.json()) as Member) : null
    expect({ status: me.status, canCreate: body?.canCreate, avatar: body?.avatar }).toEqual({
      status: 401,
      canCreate: undefined,
      avatar: undefined,
    })
    expect((await signIn(planningCenter, { organizationId, personId: 'ivy' })).session.status).toBe(
      403,
    )
  })

  it('takes out a chat admin taken off every team whose People profile is marked child: true with no birthdate', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [
        {
          id: '11',
          name: 'Welcome',
          members: [
            { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(35) },
            { id: 'bo', name: 'Bo Mensah', birthdate: null },
          ],
          leaders: [],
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
    const ivyConnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ivy',
      administrator: true,
      claims: { name: 'Ivy Chen' },
    })
    const { token: ivyToken } = JSON.parse(ivyConnect.sessionBody) as SignInSession
    await runScheduled()

    expect(
      (
        await asSession(ivyToken, '/people/bo/role', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ role: 'chat-admin' }),
        })
      ).status,
    ).toBe(204)

    services.removeMember('11', 'bo')
    stubChildPeopleProfile('bo', null, null)
    await runScheduled()

    expect((await signIn(planningCenter, { organizationId, personId: 'bo' })).session.status).toBe(
      403,
    )
  })
})
