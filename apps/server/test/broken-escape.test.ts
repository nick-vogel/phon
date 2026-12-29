import { describe, expect, it } from 'vitest'
import { asMember, json, seedChurch } from './support/church.ts'
import { fetchDeployed } from './support/deployed.ts'
import { ana, general } from './support/fixtures.ts'

/** Every route that decodes a part of its path, each with that part a broken percent escape. */
const BROKEN: Array<[method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown]> = [
  ['GET', '/channels/%/messages'],
  ['GET', '/channels/%E0%A4/socket'],
  ['GET', '/channels/%/members'],
  ['GET', '/channels/%/alerts'],
  ['GET', '/channels/%/people'],
  ['PUT', '/channels/%/read', { messageId: 'm1' }],
  ['DELETE', '/channels/%/messages/m1'],
  ['DELETE', '/channels/general/messages/%ZZ'],
  ['POST', '/channels/general/messages/%/remove'],
  ['PUT', '/channels/general/messages/%/pin'],
  ['POST', '/channels/general/messages/%/reports'],
  ['POST', '/channels/%/images'],
  ['GET', '/channels/general/images/%C3'],
  ['PUT', '/people/%/role', { role: 'member' }],
  ['POST', '/people/%/sign-out'],
  ['PUT', '/group-types/%/sync', { enabled: true }],
  ['POST', '/birthdate-requests/%/approval'],
  ['DELETE', '/birthdate-requests/%'],
  ['POST', '/reports/%/close'],
]

describe('a path with a broken percent escape', () => {
  it('answers 404 on every route that decodes a part of its path, and 401 first to no session', async () => {
    const { churchId } = await seedChurch({
      people: [{ ...ana, role: 'admin' }],
      channels: [general],
    })

    const answers = await Promise.all(
      BROKEN.map(async ([method, path, body]) => {
        const init = body === undefined ? { method } : json('PUT', body)
        // A handler that throws answers the caller 500.
        const status = await asMember(churchId, 'ana', path, init).then(
          (response) => response.status,
          () => 500,
        )
        return [method, path, status]
      }),
    )

    expect(answers).toEqual(BROKEN.map(([method, path]) => [method, path, 404]))
    expect((await fetchDeployed('/channels/%/messages')).status).toBe(401)
  })
})
