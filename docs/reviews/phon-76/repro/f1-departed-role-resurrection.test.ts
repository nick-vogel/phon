import type { ChannelSummary, Member, SignInSession } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import { seedChurch } from '../../../../apps/server/test/support/church.ts'
import { runScheduled } from '../../../../apps/server/test/support/deployed.ts'
import {
  asSession,
  connectChurch,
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

describe('repro: departed admin or chat-admin returning on a team regains their old role', () => {
  it('demotes a departed admin to member if their profile is reactivated on a volunteer team', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const churchId = pcoChurchId(organizationId)
    const ana = { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(35) }
    const bo = { id: 'bo', name: 'Bo Mensah', birthdate: birthdateFor(32) }
    const cy = { id: 'cy', name: 'Cy Park', birthdate: birthdateFor(30) }
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '11', name: 'Welcome', members: [ana, bo, cy], leaders: [ana] }],
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    await seedChurch({
      churchId,
      people: [{ personId: 'ivy', name: 'Ivy Chen', birthdate: birthdateFor(40) }],
      channels: [],
    })
    const ivyConnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ivy',
      administrator: true,
      claims: { name: 'Ivy Chen' },
    })
    expect(ivyConnect.session.status).toBe(200)
    const ivyToken = (JSON.parse(ivyConnect.sessionBody) as SignInSession).token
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
    expect((await asSession(ivyToken, '/me')).status).toBe(401)

    const anaConnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
    })
    expect(anaConnect.session.status).toBe(200)

    planningCenter.holdProfile('ivy', 'active')
    services.addMember('11', { id: 'ivy', name: 'Ivy Chen', birthdate: birthdateFor(40) })
    await runScheduled()

    const fresh = await signIn(planningCenter, { organizationId, personId: 'ivy' })
    expect(fresh.session.status).toBe(200)
    const freshToken = (JSON.parse(fresh.sessionBody) as SignInSession).token
    const me = (await (await asSession(freshToken, '/me')).json()) as Member
    const staffHistory = await asSession(freshToken, `/channels/${staffId}/messages`)
    expect({
      role: me.role,
      canReadOversight: me.canReadOversight,
      staffStatus: staffHistory.status,
    }).toEqual({
      role: 'member',
      canReadOversight: false,
      staffStatus: 404,
    })
  })

  it('demotes a departed chat-admin to member if their profile is reactivated on a volunteer team', async () => {
    const planningCenter = fakePlanningCenter()
    const organizationId = newOrganizationId()
    const ana = { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(35) }
    const bo = { id: 'bo', name: 'Bo Mensah', birthdate: birthdateFor(32) }
    const services = fakeServices(planningCenter, {
      syncPersonId: 'sync',
      teams: [{ id: '11', name: 'Welcome', members: [ana, bo], leaders: [ana] }],
    })
    await connectSyncAccount(planningCenter, {
      organizationId,
      personId: 'sync',
      administrator: true,
    })
    const anaConnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ana',
      administrator: true,
    })
    const anaToken = (JSON.parse(anaConnect.sessionBody) as SignInSession).token
    await runScheduled()
    expect(
      (
        await asSession(anaToken, '/people/bo/role', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ role: 'chat-admin' }),
        })
      ).status,
    ).toBe(204)

    services.removeMember('11', 'bo')
    planningCenter.holdProfile('bo', 'inactive')
    await runScheduled()

    planningCenter.holdProfile('bo', 'active')
    services.addMember('11', bo)
    await runScheduled()

    const fresh = await signIn(planningCenter, { organizationId, personId: 'bo' })
    expect(fresh.session.status).toBe(200)
    const freshToken = (JSON.parse(fresh.sessionBody) as SignInSession).token
    const me = (await (await asSession(freshToken, '/me')).json()) as Member
    expect(me.role).toBe('member')
  })
})
