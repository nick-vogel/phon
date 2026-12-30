import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { ADULT_BIRTHDATE } from '../../../../apps/server/test/support/people.ts'

async function rowsReadWhile(churchId: string, work: () => Promise<void>): Promise<number> {
  const directory = env.CHURCH_DIRECTORY.getByName(churchId)
  const cursors: Array<SqlStorageCursor<Record<string, SqlStorageValue>>> = []
  let restore: (() => void) | undefined
  await runInDurableObject(directory, (_directory, { storage: { sql } }) => {
    const orig = sql.exec
    const exec = orig.bind(sql)
    restore = () => {
      sql.exec = orig
    }
    sql.exec = (<T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: unknown[]
    ) => {
      const cursor = exec<T>(query, ...bindings)
      cursors.push(cursor)
      return cursor
    }) as typeof sql.exec
  })
  try {
    await work()
  } finally {
    await runInDurableObject(directory, () => {
      restore?.()
    })
  }
  return runInDurableObject(directory, () =>
    cursors.reduce((total, cursor) => total + cursor.rowsRead, 0),
  )
}

it('keeps roster sync reads proportional to current people x channels after a Group type is turned off', async () => {
  const churchId = `repro-206-${crypto.randomUUID()}`
  const volunteers = Array.from({ length: 15 }, (_, i) => ({
    personId: `vol-${i}`,
    name: `Volunteer ${i}`,
    serves: true,
    birthdate: ADULT_BIRTHDATE,
    avatar: null,
  }))
  const groupPeople = Array.from({ length: 400 }, (_, i) => ({
    personId: `grp-${i}`,
    name: `Member ${i}`,
    serves: false,
    birthdate: ADULT_BIRTHDATE,
    avatar: null,
  }))
  const teams = Array.from({ length: 3 }, (_, i) => ({
    channelId: `team-${i}`,
    name: `Team ${i}`,
    kind: 'team' as const,
    keepName: false,
  }))
  const groups = Array.from({ length: 40 }, (_, i) => ({
    channelId: `group-${i}`,
    name: `Group ${i}`,
    kind: 'small-group' as const,
    keepName: false,
    groupTypeId: 'gt-1',
  }))
  const churchWide = [
    { channelId: 'general', name: 'general', kind: 'open' as const, keepName: true },
    { channelId: 'off-topic', name: 'off-topic', kind: 'open' as const, keepName: true },
    {
      channelId: 'prayer-requests',
      name: 'prayer-requests',
      kind: 'open' as const,
      keepName: true,
    },
    {
      channelId: 'announcements',
      name: 'announcements',
      kind: 'announcements' as const,
      keepName: true,
    },
    { channelId: 'team-leads', name: 'team-leads', kind: 'team-leads' as const, keepName: true },
  ]
  const teamMemberships = volunteers.map((v, i) => ({
    channelId: `team-${i % 3}`,
    personId: v.personId,
  }))
  const groupMemberships = groupPeople.map((p, i) => ({
    channelId: `group-${i % 40}`,
    personId: p.personId,
  }))

  const directory = env.CHURCH_DIRECTORY.getByName(churchId)
  await directory.applyRoster(churchId, {
    people: [...volunteers, ...groupPeople],
    dropped: [],
    groupTypes: [{ groupTypeId: 'gt-1', name: 'Small Groups' }],
    enabledGroupTypes: ['gt-1'],
    channels: [...teams, ...groups, ...churchWide],
    memberships: [...teamMemberships, ...groupMemberships],
    leaders: [],
  })

  const afterDisablingGroups = {
    people: volunteers,
    dropped: [],
    groupTypes: [{ groupTypeId: 'gt-1', name: 'Small Groups' }],
    enabledGroupTypes: [],
    channels: [...teams, ...churchWide],
    memberships: teamMemberships,
    leaders: [],
  }
  await directory.applyRoster(churchId, afterDisablingGroups)

  const read = await rowsReadWhile(churchId, async () => {
    await directory.applyRoster(churchId, afterDisablingGroups)
  })

  const totalChannels = teams.length + groups.length + churchWide.length
  expect(read).toBeLessThan(12 * volunteers.length * totalChannels)
})
