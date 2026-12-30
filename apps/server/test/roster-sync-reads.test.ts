import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { applyRoster } from './support/church.ts'

/** The rows a church's directory reads from its storage while `work` runs. */
async function rowsReadWhile(churchId: string, work: () => Promise<void>): Promise<number> {
  const directory = env.CHURCH_DIRECTORY.getByName(churchId)
  const cursors: Array<SqlStorageCursor<Record<string, SqlStorageValue>>> = []
  await runInDurableObject(directory, (_directory, { storage: { sql } }) => {
    const exec = sql.exec.bind(sql)
    sql.exec = (<T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: unknown[]
    ) => {
      const cursor = exec<T>(query, ...bindings)
      cursors.push(cursor)
      return cursor
    }) as typeof sql.exec
  })
  await work()
  // A cursor belongs to its object, so its count is read there too.
  return runInDurableObject(directory, () =>
    cursors.reduce((total, cursor) => total + cursor.rowsRead, 0),
  )
}

it('reads rows by people and channels when a roster is applied, not by members again for each person', async () => {
  const churchId = `church-${crypto.randomUUID()}`
  const people = Array.from({ length: 60 }, (_, i) => ({ personId: `p${i}`, name: `Person ${i}` }))
  const channels = Array.from({ length: 10 }, (_, i) => ({
    channelId: `team-${i}`,
    name: `Team ${i}`,
    kind: 'team' as const,
    keepName: false,
  }))
  const roster = {
    channels,
    memberships: people.flatMap(({ personId }, i) =>
      [i % 10, (i + 1) % 10].map((team) => ({ channelId: `team-${team}`, personId })),
    ),
  }
  await applyRoster(churchId, people, roster)

  const read = await rowsReadWhile(churchId, () => applyRoster(churchId, people, roster))

  // A sync scans every person and channel pair twice, before and after it applies.
  expect(read).toBeLessThan(12 * people.length * channels.length)
})

it('reads no row of a departed person again for each channel a turned-off Group type leaves behind', async () => {
  const churchId = `church-${crypto.randomUUID()}`
  const volunteers = Array.from({ length: 15 }, (_, i) => ({
    personId: `volunteer-${i}`,
    name: `Volunteer ${i}`,
  }))
  const groupMembers = Array.from({ length: 400 }, (_, i) => ({
    personId: `group-member-${i}`,
    name: `Group Member ${i}`,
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
    groupTypeId: 'small-groups',
  }))
  const groupTypes = [{ groupTypeId: 'small-groups', name: 'Small Groups' }]
  const onTeams = volunteers.map(({ personId }, i) => ({ channelId: `team-${i % 3}`, personId }))
  const inGroups = groupMembers.map(({ personId }, i) => ({
    channelId: `group-${i % 40}`,
    personId,
  }))
  await applyRoster(churchId, [...volunteers, ...groupMembers], {
    groupTypes,
    enabledGroupTypes: ['small-groups'],
    channels: [...teams, ...groups],
    memberships: [...onTeams, ...inGroups],
  })
  const turnedOff = {
    groupTypes,
    enabledGroupTypes: [],
    channels: teams,
    memberships: onTeams,
  }
  await applyRoster(churchId, volunteers, turnedOff)

  const read = await rowsReadWhile(churchId, () => applyRoster(churchId, volunteers, turnedOff))

  expect(read).toBeLessThan(12 * volunteers.length * (teams.length + groups.length))
})
