import { describe, expect, it } from 'vitest'
import { channelObjectName } from '../src/channel.ts'
import { envWithFailingEvict, requestWith } from './support/bindings.ts'
import {
  type MemberSocket,
  openSocket,
  pinMessage,
  postMessage,
  removeMessage,
  seedChurch,
} from './support/church.ts'

/**
 * A person taken out of a channel whose eviction keeps failing still holds an open socket there
 * until one succeeds. The channel asks the church directory who may still open it before it sends
 * anything, so that socket gets nothing more and is closed the way an eviction closes it.
 */

const PEOPLE = [
  { personId: 'ada', name: 'Ada Brandt', role: 'admin' as const },
  { personId: 'ben', name: 'Ben Okafor' },
  { personId: 'cy', name: 'Cy Park' },
  { personId: 'dee', name: 'Dee Mensah' },
  { personId: 'eve', name: 'Eve Sato' },
]

/**
 * A church where Ben held a socket on Staff, a private channel, when Ada took him out, and every
 * eviction on Staff failed. Cy, Dee and Eve stay in it.
 */
async function churchWithFailedEviction() {
  const { churchId } = await seedChurch({
    people: PEOPLE,
    channels: [
      { channelId: 'staff', name: 'Staff', kind: 'private', members: ['ben', 'cy', 'dee', 'eve'] },
    ],
  })
  const earlier = await postMessage(churchId, 'cy', 'staff', 'Budget is in the shared folder')
  const bensSocket = await openSocket(churchId, 'ben', 'staff')
  const set = await requestWith(
    envWithFailingEvict(channelObjectName(churchId, 'staff')),
    churchId,
    'ada',
    '/channels/staff/members',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ personIds: ['cy', 'dee', 'eve'] }),
    },
  )
  expect(set.status).toBe(204)
  return { churchId, earlier, bensSocket }
}

async function expectClosedWithNothing(socket: MemberSocket) {
  expect(await socket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
  expect(socket.received()).toEqual([])
}

describe('a person whose eviction failed', () => {
  it('gets no new message on their open socket, which closes', async () => {
    const { churchId, bensSocket } = await churchWithFailedEviction()

    await postMessage(churchId, 'dee', 'staff', 'Salaries for next year')

    await expectClosedWithNothing(bensSocket)
  })

  it('gets no pinned message on their open socket, which closes', async () => {
    const { churchId, earlier, bensSocket } = await churchWithFailedEviction()

    expect((await pinMessage(churchId, 'ada', 'staff', earlier.id)).status).toBe(204)

    await expectClosedWithNothing(bensSocket)
  })

  it('gets no removed message on their open socket, which closes', async () => {
    const { churchId, earlier, bensSocket } = await churchWithFailedEviction()

    expect((await removeMessage(churchId, 'ada', 'staff', earlier.id)).status).toBe(204)

    await expectClosedWithNothing(bensSocket)
  })

  it('gets no reaction on their open socket, which closes', async () => {
    const { churchId, earlier, bensSocket } = await churchWithFailedEviction()
    const cysSocket = await openSocket(churchId, 'cy', 'staff')

    cysSocket.send({ type: 'react', messageId: earlier.id, emoji: '👍' })
    expect(await cysSocket.nextFrame()).toMatchObject({ type: 'reactions' })
    cysSocket.close()

    await expectClosedWithNothing(bensSocket)
  })
})
