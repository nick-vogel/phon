import { env, runInDurableObject } from 'cloudflare:test'
import type { ChannelSummary, Member, SignInSession } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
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

describe('pre-existing departed admin or chat admin returning via applyRoster', () => {
  it.each(['admin', 'chat-admin'] as const)(
    'returns a %s dropped before this branch (left_at set, old role intact) as a member',
    async (oldRole) => {
      const planningCenter = fakePlanningCenter()
      const organizationId = newOrganizationId()
      const churchId = pcoChurchId(organizationId)
      const services = fakeServices(planningCenter, {
        syncPersonId: 'sync',
        teams: [
          {
            id: '11',
            name: 'Audio',
            members: [
              { id: 'ana', name: 'Ana Ortiz', birthdate: birthdateFor(30) },
              { id: 'bo', name: 'Bo Diaz', birthdate: birthdateFor(30) },
              { id: 'cy', name: 'Cy Park', birthdate: birthdateFor(30) },
            ],
            leaders: [],
          },
        ],
      })
      await connectSyncAccount(planningCenter, {
        organizationId,
        personId: 'sync',
        administrator: true,
      })
      await runScheduled()
      const ana = await connectChurch(planningCenter, {
        organizationId,
        personId: 'ana',
        administrator: true,
        claims: { name: 'Ana Ortiz' },
      })
      const anaToken = (JSON.parse(ana.sessionBody) as SignInSession).token
      const created = await asSession(anaToken, '/channels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Staff', kind: 'private', memberIds: ['ana', 'bo', 'cy'] }),
      })
      expect(created.status).toBe(201)
      const staffId = ((await created.json()) as ChannelSummary).id

      // Exact row state origin/main (16946e8) wrote when applyRoster or recordBirthdate dropped
      // an admin or chat-admin under 13: left_at set while role stayed intact.
      await runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_dir, state) => {
        state.storage.sql.exec(
          `INSERT INTO people (church_id, person_id, name, role, serves, left_at)
           VALUES (?, 'eli', 'Eli Moss', ?, 1, '2026-12-20T00:00:00.000Z')`,
          churchId,
          oldRole,
        )
      })

      services.addMember('11', { id: 'eli', name: 'Eli Moss', birthdate: birthdateFor(25) })
      await runScheduled()

      const eli = await signIn(planningCenter, { organizationId, personId: 'eli' })
      expect(eli.session.status).toBe(200)
      const eliToken = (JSON.parse(eli.sessionBody) as SignInSession).token
      const me = (await (await asSession(eliToken, '/me')).json()) as Member
      expect(me.role).toBe('member')
      expect((await asSession(eliToken, `/channels/${staffId}/messages`)).status).toBe(404)
    },
  )
})
