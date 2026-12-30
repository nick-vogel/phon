import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { type Channel, channelObjectName } from '../src/channel.ts'
import type { ChurchDirectory } from '../src/church-directory.ts'
import {
  envWithDirectory,
  envWithFailingEvict,
  passThrough,
  requestWith,
} from './support/bindings.ts'
import {
  json,
  type MemberSocket,
  openSocket,
  pinMessage,
  postMessage,
  readHistory,
  readOversightLog,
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

/** Ada sets Staff's members to Cy, Dee and Eve while every eviction on Staff fails. */
async function takeOutOfStaff(churchId: string) {
  const set = await requestWith(
    envWithFailingEvict(channelObjectName(churchId, 'staff')),
    churchId,
    'ada',
    '/channels/staff/members',
    json('PUT', { personIds: ['cy', 'dee', 'eve'] }),
  )
  expect(set.status).toBe(204)
}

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
  await takeOutOfStaff(churchId)
  return { churchId, earlier, bensSocket }
}

/**
 * Swaps Staff's bindings for ones whose church directory cannot say who may open the channel, as
 * an overloaded or reset object's call does, while every other call reaches the real directory.
 * Answers what puts the real ones back.
 */
async function failOpenersOf(churchId: string): Promise<() => Promise<void>> {
  const channel = env.CHANNEL.getByName(channelObjectName(churchId, 'staff'))
  let real: Env | undefined
  await runInDurableObject(channel, (instance: Channel) => {
    const holder = instance as unknown as { env: Env }
    real = holder.env
    const directory = passThrough(real.CHURCH_DIRECTORY.getByName(churchId), {
      openersOf: async () => {
        throw new Error('Durable Object reset')
      },
    })
    holder.env = envWithDirectory(churchId, directory, real)
  })
  return () =>
    runInDurableObject(channel, (instance: Channel) => {
      if (real !== undefined) (instance as unknown as { env: Env }).env = real
    })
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

describe('a channel that cannot ask who may still open it', () => {
  it('keeps a pin, logs the failure, and sends the pin to no one', async () => {
    const { churchId, earlier, bensSocket } = await churchWithFailedEviction()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const restore = await failOpenersOf(churchId)
      const pinned = await pinMessage(churchId, 'ada', 'staff', earlier.id)
      await restore()

      expect(pinned.status).toBe(204)
      expect(logged.mock.calls.some((call) => String(call[0]).includes('Sending an update'))).toBe(
        true,
      )
    } finally {
      logged.mockRestore()
    }
    const [message] = (await readHistory(churchId, 'cy', 'staff')).messages
    expect(message?.pinned).toMatchObject({ by: 'ada' })

    // The next message reaches Ben's socket only after any frame sent before it, and closes it.
    await postMessage(churchId, 'dee', 'staff', 'Salaries for next year')
    await expectClosedWithNothing(bensSocket)
  })

  it('keeps a reaction, logs the failure, and sends the reaction to no one', async () => {
    const { churchId, earlier, bensSocket } = await churchWithFailedEviction()
    const cysSocket = await openSocket(churchId, 'cy', 'staff')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const restore = await failOpenersOf(churchId)
      cysSocket.send({ type: 'react', messageId: earlier.id, emoji: '👍' })
      await vi.waitFor(() => {
        expect(
          logged.mock.calls.some((call) => String(call[0]).includes('Sending a reaction')),
        ).toBe(true)
      })
      await restore()
    } finally {
      logged.mockRestore()
    }
    const [message] = (await readHistory(churchId, 'dee', 'staff')).messages
    expect(message?.reactions).toEqual([{ emoji: '👍', personIds: ['cy'] }])

    await postMessage(churchId, 'dee', 'staff', 'Salaries for next year')
    await expectClosedWithNothing(bensSocket)
    expect(cysSocket.received().map((frame) => frame.type)).toEqual(['message'])
    cysSocket.close()
  })
})

describe('an admin taken out of a private channel while their eviction failed', () => {
  it('has their member socket closed to open again, so their next look is recorded', async () => {
    const { churchId } = await seedChurch({
      people: [...PEOPLE, { personId: 'fin', name: 'Fin Adeyemi', role: 'admin' as const }],
      channels: [
        {
          channelId: 'staff',
          name: 'Staff',
          kind: 'private',
          members: ['fin', 'cy', 'dee', 'eve'],
        },
      ],
    })
    const finsSocket = await openSocket(churchId, 'fin', 'staff')
    await takeOutOfStaff(churchId)

    await postMessage(churchId, 'cy', 'staff', 'Salaries for next year')

    expect(await finsSocket.closed()).toEqual({ code: 4409, reason: 'Open the channel again' })
    expect(finsSocket.received()).toEqual([])
    expect((await readOversightLog(churchId, 'ada')).views).toEqual([])
    const again = await openSocket(churchId, 'fin', 'staff')
    expect((await readOversightLog(churchId, 'ada')).views).toMatchObject([
      { adminName: 'Fin Adeyemi', channelId: 'staff' },
    ])
    await postMessage(churchId, 'cy', 'staff', 'Budget is in')
    expect(await again.nextFrame()).toMatchObject({
      type: 'message',
      message: { body: 'Budget is in' },
    })
    again.close()
  })
})

describe('a person whose eviction failed, sending a message again by its client ID', () => {
  it('gets nothing back, and their socket closes', async () => {
    const { churchId } = await seedChurch({
      people: PEOPLE,
      channels: [
        {
          channelId: 'staff',
          name: 'Staff',
          kind: 'private',
          members: ['ben', 'cy', 'dee', 'eve'],
        },
      ],
    })
    const bensSocket = await openSocket(churchId, 'ben', 'staff')
    const clientId = '6f1c2b0e-4a57-4d4e-9d1c-0b7e2f6a9c11'
    bensSocket.send({ type: 'send', body: 'Budget question', clientId })
    expect(await bensSocket.nextFrame()).toMatchObject({ type: 'message' })
    await takeOutOfStaff(churchId)

    bensSocket.send({ type: 'send', body: 'Budget question', clientId })

    expect(await bensSocket.closed()).toEqual({ code: 4403, reason: 'No longer a member' })
    expect(bensSocket.received().map((frame) => frame.type)).toEqual(['message'])
  })
})

/** What a church with none pending answers for its evictions, and the rows read to answer it. */
async function idleEvictions(peopleCount: number, channelCount: number) {
  const { churchId } = await seedChurch({
    people: Array.from({ length: peopleCount }, (_, i) => ({
      personId: `person-${i}`,
      name: `Person ${i}`,
    })),
    channels: Array.from({ length: channelCount }, (_, i) => ({
      channelId: `channel-${i}`,
      name: `Channel ${i}`,
      kind: 'open' as const,
    })),
  })
  return runInDurableObject(
    env.CHURCH_DIRECTORY.getByName(churchId),
    (directory: ChurchDirectory, state) => {
      const exec = vi.spyOn(state.storage.sql, 'exec')
      try {
        const pending = directory.pendingEvictions(churchId)
        const cursors = exec.mock.results.map((result) => result.value as { rowsRead: number })
        return { pending, rowsRead: cursors.reduce((sum, { rowsRead }) => sum + rowsRead, 0) }
      } finally {
        exec.mockRestore()
      }
    },
  )
}

describe('a church with no eviction pending', () => {
  it('reads as few rows to answer so with many people and channels as with few', async () => {
    const small = await idleEvictions(2, 1)
    const large = await idleEvictions(40, 10)

    expect(small.pending).toEqual([])
    expect(large.pending).toEqual([])
    expect(large.rowsRead).toBe(small.rowsRead)
  })
})
