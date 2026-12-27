import type { Member, SignInSession } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import { readBirthdate } from '../../../../apps/server/test/support/church.ts'
import { runScheduled } from '../../../../apps/server/test/support/deployed.ts'
import {
  asSession,
  connectChurch,
  connectSyncAccount,
  pcoChurchId,
} from '../../../../apps/server/test/support/flows.ts'
import { birthdateFor } from '../../../../apps/server/test/support/people.ts'
import {
  fakePlanningCenter,
  newOrganizationId,
} from '../../../../apps/server/test/support/planning-center.ts'
import { fakeServices } from '../../../../apps/server/test/support/services.ts'

const IVY_PHOTO = 'https://avatars.planningcenteronline.com/uploads/person/ivy-1/avatar.jpg'

async function setupOfficeAdminWithPrivateChannel() {
  const planningCenter = fakePlanningCenter()
  const organizationId = newOrganizationId()
  const churchId = pcoChurchId(organizationId)
  fakeServices(planningCenter, {
    syncPersonId: 'sync',
    teams: [
      {
        id: '11',
        name: 'Worship',
        members: [
          { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(30) },
          { id: 'bo', name: 'Bo Kim', birthdate: birthdateFor(30) },
          { id: 'cy', name: 'Cy Park', birthdate: birthdateFor(30) },
        ],
        leaders: [{ id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(30) }],
      },
    ],
  })
  await connectSyncAccount(planningCenter, {
    organizationId,
    personId: 'sync',
    administrator: true,
  })
  const connect = await connectChurch(planningCenter, {
    organizationId,
    personId: 'ivy',
    administrator: true,
    claims: { name: 'Ivy Chen' },
  })
  expect(connect.session.status).toBe(200)
  const ivyToken = (JSON.parse(connect.sessionBody) as SignInSession).token

  planningCenter.holdProfile('ivy', 'active', { birthdate: birthdateFor(30), avatar: IVY_PHOTO })
  await runScheduled()

  const created = await asSession(ivyToken, '/channels', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Staff', kind: 'private', memberIds: ['ana', 'bo', 'cy'] }),
  })
  expect(created.status).toBe(201)
  const staffId = ((await created.json()) as { id: string }).id

  return { planningCenter, organizationId, churchId, ivyToken, staffId }
}

describe('stale adult birthdate and photo after off-roster admin leaves and reconnects', () => {
  it('does not let a dropped off-roster admin who reconnects as a 15-year-old minor inherit their stale adult birthdate', async () => {
    const { planningCenter, organizationId, churchId, ivyToken, staffId } =
      await setupOfficeAdminWithPrivateChannel()

    planningCenter.holdProfile('ivy', 'active', {
      birthdate: birthdateFor(30),
      avatar: IVY_PHOTO,
      child: true,
    })
    await runScheduled()
    expect((await asSession(ivyToken, '/me')).status).toBe(401)

    planningCenter.holdProfile('ivy', 'active', {
      birthdate: birthdateFor(15),
      avatar: IVY_PHOTO,
      child: false,
    })
    const reconnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ivy',
      administrator: true,
      birthdate: birthdateFor(15),
      child: false,
      claims: { name: 'Ivy Chen' },
    })
    expect(reconnect.session.status).toBe(200)
    const newToken = (JSON.parse(reconnect.sessionBody) as SignInSession).token

    const me = (await (await asSession(newToken, '/me')).json()) as Member
    const staffHistory = await asSession(newToken, `/channels/${staffId}/messages`)
    const birthdate = await readBirthdate(churchId, 'ivy')
    expect({
      canCreate: me.canCreate,
      avatar: me.avatar,
      staffStatus: staffHistory.status,
      ageGroup: birthdate.ageGroup,
    }).toEqual({
      canCreate: [],
      avatar: null,
      staffStatus: 404,
      ageGroup: 'minor',
    })
  })

  it('does not let a departed (inactive) off-roster admin who reconnects with no birthdate inherit their stale adult birthdate or photo', async () => {
    const { planningCenter, organizationId, churchId, ivyToken, staffId } =
      await setupOfficeAdminWithPrivateChannel()

    planningCenter.holdProfile('ivy', 'inactive', {
      birthdate: birthdateFor(30),
      avatar: IVY_PHOTO,
    })
    await runScheduled()
    expect((await asSession(ivyToken, '/me')).status).toBe(401)

    planningCenter.holdProfile('ivy', 'active', {
      birthdate: null,
      avatar: IVY_PHOTO,
      child: false,
    })
    const reconnect = await connectChurch(planningCenter, {
      organizationId,
      personId: 'ivy',
      administrator: true,
      birthdate: null,
      child: false,
      claims: { name: 'Ivy Chen' },
    })
    expect(reconnect.session.status).toBe(200)
    const newToken = (JSON.parse(reconnect.sessionBody) as SignInSession).token

    const me = (await (await asSession(newToken, '/me')).json()) as Member
    const staffHistory = await asSession(newToken, `/channels/${staffId}/messages`)
    const birthdate = await readBirthdate(churchId, 'ivy')
    expect({
      canCreate: me.canCreate,
      avatar: me.avatar,
      staffStatus: staffHistory.status,
      ageGroup: birthdate.ageGroup,
    }).toEqual({
      canCreate: [],
      avatar: null,
      staffStatus: 404,
      ageGroup: 'minor',
    })
  })
})
