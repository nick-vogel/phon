import { exports } from 'cloudflare:workers'
import type { Message } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import { holdDirectoryCall } from './support/bindings.ts'
import {
  asMember,
  deleteMessage,
  type MemberSocket,
  openSocket,
  pinMessage,
  postMessage,
  postOn,
  readHistory,
  seedChurch,
  unpinMessage,
} from './support/church.ts'
import { ana, ben, cy, dee, fay, general, staff } from './support/fixtures.ts'

describe('a member deleting their own message', () => {
  it('hides it from members and chat admins, and leaves it to admins, marked as deleted', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben, cy, fay], channels: [general] })
    const kept = await postMessage(churchId, 'ben', 'general', 'See you Sunday')
    const message = await postMessage(churchId, 'ben', 'general', 'Wrong channel, sorry')

    const before = new Date().toISOString()
    const response = await deleteMessage(churchId, 'ben', 'general', message.id)
    const after = new Date().toISOString()

    expect(response.status).toBe(204)
    expect((await readHistory(churchId, 'cy', 'general')).messages).toEqual([kept])
    expect((await readHistory(churchId, 'ben', 'general')).messages).toEqual([kept])
    expect((await readHistory(churchId, 'fay', 'general')).messages).toEqual([kept])
    const forAdmin = (await readHistory(churchId, 'ana', 'general')).messages
    expect(forAdmin).toHaveLength(2)
    expect(forAdmin[0]).toEqual(kept)
    const marked = forAdmin[1] as Message
    expect(marked).toMatchObject({ ...message, deleted: { by: 'ben' } })
    expect(marked.deleted !== undefined && marked.deleted.at >= before).toBe(true)
    expect(marked.deleted !== undefined && marked.deleted.at <= after).toBe(true)
  })

  it('takes it out of view live for members and chat admins, and marks it for admins', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben, cy, fay], channels: [general] })
    const benSocket = await openSocket(churchId, 'ben', 'general')
    const cySocket = await openSocket(churchId, 'cy', 'general')
    const faySocket = await openSocket(churchId, 'fay', 'general')
    const anaSocket = await openSocket(churchId, 'ana', 'general')
    const message = await postOn(benSocket, 'Typo city')
    await cySocket.nextFrame()
    await faySocket.nextFrame()
    await anaSocket.nextFrame()

    expect((await deleteMessage(churchId, 'ben', 'general', message.id)).status).toBe(204)

    expect(await cySocket.nextFrame()).toEqual({ type: 'removed', messageId: message.id })
    expect(await benSocket.nextFrame()).toEqual({ type: 'removed', messageId: message.id })
    expect(await faySocket.nextFrame()).toEqual({ type: 'removed', messageId: message.id })
    const forAdmin = await anaSocket.nextFrame()
    expect(forAdmin).toMatchObject({
      type: 'updated',
      message: { ...message, deleted: { by: 'ben' } },
    })
    for (const socket of [benSocket, cySocket, faySocket, anaSocket]) socket.close()
  })

  it('keeps it from an admin reading a private channel by oversight, marked', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben, cy, dee], channels: [staff] })
    const message = await postMessage(churchId, 'ben', 'staff', 'Never mind')

    expect((await deleteMessage(churchId, 'ben', 'staff', message.id)).status).toBe(204)

    expect((await readHistory(churchId, 'cy', 'staff')).messages).toEqual([])
    expect((await readHistory(churchId, 'ana', 'staff')).messages).toMatchObject([
      { id: message.id, body: 'Never mind', deleted: { by: 'ben' } },
    ])
  })
})

describe('a delete the channel refuses', () => {
  it("refuses a member deleting someone else's message with 403, and keeps it", async () => {
    const { churchId } = await seedChurch({ people: [ana, ben, cy], channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Mine')

    expect((await deleteMessage(churchId, 'cy', 'general', message.id)).status).toBe(403)

    expect((await readHistory(churchId, 'cy', 'general')).messages).toEqual([message])
    expect((await readHistory(churchId, 'ana', 'general')).messages).toEqual([message])
  })

  it("refuses a chat admin deleting someone else's message with 403", async () => {
    const { churchId } = await seedChurch({ people: [ana, ben, fay], channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Mine')

    expect((await deleteMessage(churchId, 'fay', 'general', message.id)).status).toBe(403)

    expect((await readHistory(churchId, 'fay', 'general')).messages).toEqual([message])
  })

  it('answers 404 for an unknown message, and for one already deleted', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben], channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Once')

    expect((await deleteMessage(churchId, 'ben', 'general', 'no-such-message')).status).toBe(404)
    expect((await deleteMessage(churchId, 'ben', 'general', message.id)).status).toBe(204)
    expect((await deleteMessage(churchId, 'ben', 'general', message.id)).status).toBe(404)
  })

  it('answers 404 to a person outside a private channel, and keeps the message', async () => {
    const { churchId } = await seedChurch({
      people: [ana, ben, cy, dee, fay],
      channels: [staff],
    })
    const message = await postMessage(churchId, 'ben', 'staff', 'Staff only')

    expect((await deleteMessage(churchId, 'fay', 'staff', message.id)).status).toBe(404)

    expect((await readHistory(churchId, 'cy', 'staff')).messages).toEqual([message])
  })

  it("never touches another church's channel and message of the same IDs", async () => {
    const a = await seedChurch({ people: [ana, ben], channels: [general] })
    const b = await seedChurch({ people: [ana, ben], channels: [general] })
    const message = await postMessage(a.churchId, 'ben', 'general', 'Church A')

    expect((await deleteMessage(b.churchId, 'ben', 'general', message.id)).status).toBe(404)

    expect((await readHistory(a.churchId, 'ben', 'general')).messages).toEqual([message])
  })

  it('answers 401 without an identity, and keeps the message', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben], channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Still here')

    const response = await exports.default.fetch(
      `https://phon.test/channels/general/messages/${message.id}`,
      { method: 'DELETE' },
    )

    expect(response.status).toBe(401)
    expect((await readHistory(churchId, 'ben', 'general')).messages).toEqual([message])
  })

  it('answers 405 for a method other than DELETE', async () => {
    const { churchId } = await seedChurch({ people: [ana, ben], channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Edit me')

    const response = await asMember(churchId, 'ben', `/channels/general/messages/${message.id}`, {
      method: 'PUT',
      body: '{}',
    })

    expect(response.status).toBe(405)
  })
})

// phon#156: the channel waits on the church directory before it sends a frame, and a delete can land
// during that wait.
describe('a message deleted while the channel is about to send it', () => {
  const CLIENT_ID = '6f1c2b0e-4a57-4d4e-9d1c-0b7e2f6a9c11'

  /**
   * Ben's message in General, with Ben, Cy and Ana, an admin, there. The channel starts to send it,
   * is held at the directory while Ben deletes it, and goes on. Answers what each person got from
   * the delete on, up to a later message.
   */
  async function deletedDuring(
    start: (at: { churchId: string; messageId: string; bens: MemberSocket }) => unknown,
    before: (at: { churchId: string; messageId: string }) => Promise<unknown> = async () => {},
  ) {
    const { churchId } = await seedChurch({ people: [ana, ben, cy, fay], channels: [general] })
    const bens = await openSocket(churchId, 'ben', 'general')
    bens.send({ type: 'send', body: 'Wrong room', clientId: CLIENT_ID })
    const frame = await bens.nextFrame()
    if (frame.type !== 'message') throw new Error(`Answered ${JSON.stringify(frame)}`)
    const messageId = frame.message.id
    await before({ churchId, messageId })
    const cys = await openSocket(churchId, 'cy', 'general')
    const anas = await openSocket(churchId, 'ana', 'general')
    const sockets = [bens, cys, anas]
    const seen = sockets.map((socket) => socket.received().length)
    const held = await holdDirectoryCall(churchId, 'general', 'openersOf')

    const started = start({ churchId, messageId, bens })
    await held.reached()
    expect((await deleteMessage(churchId, 'ben', 'general', messageId)).status).toBe(204)
    held.open()
    await started
    await held.restore()
    cys.send({ type: 'send', body: 'See you Sunday' })

    const got = await Promise.all(
      sockets.map(async (socket, index) => {
        for (;;) {
          const next = await socket.nextFrame()
          if (next.type === 'message' && next.message.body === 'See you Sunday') break
        }
        return socket.received().slice(seen[index], -1)
      }),
    )
    for (const socket of sockets) socket.close()
    return { messageId, bens: got[0], cys: got[1], anas: got[2] }
  }

  /** What the delete alone sends an admin. */
  const marked = (id: string) =>
    expect.objectContaining({
      type: 'updated',
      message: expect.objectContaining({ id, deleted: expect.objectContaining({ by: 'ben' }) }),
    })

  it.each([
    ['pinned', pinMessage, async () => {}],
    [
      'unpinned',
      unpinMessage,
      ({ churchId, messageId }: { churchId: string; messageId: string }) =>
        pinMessage(churchId, 'fay', 'general', messageId),
    ],
  ])('does not come back when it was being %s', async (_label, change, before) => {
    const { messageId, bens, cys, anas } = await deletedDuring(async (at) => {
      expect((await change(at.churchId, 'fay', 'general', at.messageId)).status).toBe(204)
    }, before)

    expect(bens).toEqual([{ type: 'removed', messageId }])
    expect(cys).toEqual([{ type: 'removed', messageId }])
    expect(anas).toEqual([marked(messageId)])
  })

  it('does not come back when its author was sending it again, who is told it is gone', async () => {
    const { messageId, bens, cys } = await deletedDuring(({ bens }) => {
      bens.send({ type: 'send', body: 'Wrong room', clientId: CLIENT_ID })
    })

    expect(bens).toEqual([
      { type: 'removed', messageId },
      { type: 'removed', messageId, clientId: CLIENT_ID },
    ])
    expect(cys).toEqual([{ type: 'removed', messageId }])
  })

  it('has no reaction sent for it after it is gone', async () => {
    const { messageId, bens, cys, anas } = await deletedDuring(({ messageId, bens }) => {
      bens.send({ type: 'react', messageId, emoji: '👍' })
    })

    expect(bens).toEqual([{ type: 'removed', messageId }])
    expect(cys).toEqual([{ type: 'removed', messageId }])
    // The marked copy carries the reaction, which was stored before the delete.
    expect(anas).toEqual([marked(messageId)])
    expect(anas?.[0]).toMatchObject({ message: { reactions: [{ emoji: '👍' }] } })
  })
})
