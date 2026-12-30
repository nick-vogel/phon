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
