import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { MAX_MESSAGE_LENGTH, type Message, type ServerFrame } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { Channel, channelObjectName } from '../src/channel.ts'
import type { ChurchDirectory } from '../src/church-directory.ts'
import { envWithDirectory, passThrough } from './support/bindings.ts'
import {
  deleteMessage,
  type MemberSocket,
  openSocket,
  pinMessage,
  readHistory,
  removeMessage,
  seedChurch,
  unpinMessage,
} from './support/church.ts'

// What tells a sender their message was or was not stored, and what keeps a send repeated after a
// lost answer from being stored twice: the client ID on the send frame (phon#75).

const ana = { personId: 'ana', name: 'Ana Ortiz' }
const ben = { personId: 'ben', name: 'Ben Okafor' }
const sundayTeam = { channelId: 'sunday-team', name: 'Sunday team', kind: 'open' as const }

const FIRST_ID = '6f1c2b0e-4a57-4d4e-9d1c-0b7e2f6a9c11'
const SECOND_ID = 'b3e8d2a4-1f9c-4c6b-8e27-5a0d9f3c7b42'

async function seeded() {
  const { churchId } = await seedChurch({ people: [ana, ben], channels: [sundayTeam] })
  return churchId
}

function channelOf(churchId: string) {
  return env.CHANNEL.getByName(channelObjectName(churchId, 'sunday-team'))
}

/**
 * Swaps the channel object's bindings for ones whose church directory fails the calls a send
 * makes, both by default, as an overloaded or reset object's call does, and answers what puts the
 * real ones back. Every other call, and everything else on the way, is the real Worker, directory,
 * channel object and storage.
 */
async function failDirectory(
  churchId: string,
  calls: Array<'openersOf' | 'overseers' | 'postAccess'> = ['openersOf', 'postAccess'],
): Promise<() => Promise<void>> {
  const channel = channelOf(churchId)
  let real: Env | undefined
  await runInDurableObject(channel, (instance: Channel) => {
    const holder = instance as unknown as { env: Env }
    real = holder.env
    const failing = async () => {
      throw new Error('Durable Object is overloaded.')
    }
    const directory = passThrough(
      real.CHURCH_DIRECTORY.getByName(churchId),
      Object.fromEntries(calls.map((call) => [call, failing])),
    )
    holder.env = envWithDirectory(churchId, directory, real)
  })
  return () =>
    runInDurableObject(channel, (instance: Channel) => {
      if (real !== undefined) (instance as unknown as { env: Env }).env = real
    })
}

/** The next frame of a type, skipping any other. */
async function nextOfType<T extends ServerFrame['type']>(
  socket: MemberSocket,
  type: T,
): Promise<Extract<ServerFrame, { type: T }>> {
  for (;;) {
    const frame = await socket.nextFrame()
    if (frame.type === type) return frame as Extract<ServerFrame, { type: T }>
  }
}

/** A person's unread mention total, as the church directory stores it. */
async function mentionTotal(churchId: string, personId: string): Promise<number> {
  return runInDurableObject(
    env.CHURCH_DIRECTORY.getByName(churchId),
    (directory: ChurchDirectory) =>
      (directory as unknown as { ctx: DurableObjectState }).ctx.storage.sql
        .exec<{ total: number }>(
          'SELECT total FROM mention_totals WHERE church_id = ? AND person_id = ?',
          churchId,
          personId,
        )
        .toArray()[0]?.total ?? 0,
  )
}

/** Waits until the channel holds a number of messages, as a send whose answer was lost leaves it. */
async function stored(churchId: string, count: number): Promise<Message[]> {
  for (let tries = 0; tries < 50; tries += 1) {
    const { messages } = await readHistory(churchId, 'ana', 'sunday-team')
    if (messages.length >= count) return messages
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`The channel never held ${count} messages`)
}

// phon#90: the deletion is stored before the directory is asked who should hear about it.
describe('a deletion the channel cannot send out', () => {
  it.each([
    { by: 'its author', delete: deleteMessage, personId: 'ana', failing: 'openersOf' as const },
    { by: 'its author', delete: deleteMessage, personId: 'ana', failing: 'overseers' as const },
    { by: 'a moderator', delete: removeMessage, personId: 'mo', failing: 'openersOf' as const },
  ])(
    'by $by answers as any other when $failing fails, is logged, and still lowers the mention counts',
    async ({ delete: remove, personId, failing }) => {
      const { churchId } = await seedChurch({
        people: [ana, ben, { personId: 'mo', name: 'Mo Hart', role: 'chat-admin' }],
        channels: [sundayTeam],
      })
      const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
      anaSocket.send({ type: 'send', body: 'Ben, chairs?', mentions: ['ben'] })
      const { message } = await nextOfType(anaSocket, 'message')
      expect(await mentionTotal(churchId, 'ben')).toBe(1)
      const restore = await failDirectory(churchId, [failing])
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

      const response = await remove(churchId, personId, 'sunday-team', message.id)

      const lines = logged.mock.calls.map((call) => call.map(String).join(' '))
      logged.mockRestore()
      await restore()
      expect(response.status).toBe(204)
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain(churchId)
      expect(lines[0]).not.toContain('chairs')
      expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toEqual([])
      expect(await mentionTotal(churchId, 'ben')).toBe(0)
      anaSocket.close()
    },
  )
})

describe('a send the channel cannot store', () => {
  it('tells the sender, by its client ID, that it was not sent, stores nothing, counts no @mention, and keeps the socket', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const restore = await failDirectory(churchId, ['openersOf'])

    anaSocket.send({ type: 'send', body: 'Ben, chairs?', mentions: ['ben'], clientId: FIRST_ID })
    const told = await anaSocket.nextFrame()
    await restore()

    expect(told).toMatchObject({ type: 'error', clientId: FIRST_ID })
    expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toEqual([])
    expect(await mentionTotal(churchId, 'ben')).toBe(0)
    anaSocket.send({ type: 'send', body: 'Doors open at 8:30', clientId: FIRST_ID })
    expect(await anaSocket.nextFrame()).toMatchObject({
      type: 'message',
      message: { body: 'Doors open at 8:30', clientId: FIRST_ID },
    })
    anaSocket.close()
  })

  it('tells the sender when only the post check fails', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const restore = await failDirectory(churchId, ['postAccess'])

    anaSocket.send({ type: 'send', body: 'Doors open at 8:30', clientId: FIRST_ID })
    const told = await anaSocket.nextFrame()
    await restore()

    expect(told).toMatchObject({ type: 'error', clientId: FIRST_ID })
    expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toEqual([])
    anaSocket.close()
  })

  it('tells a sender with no client ID too', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const restore = await failDirectory(churchId)

    anaSocket.send({ type: 'send', body: 'Doors open at 8:30' })
    const told = await anaSocket.nextFrame()
    await restore()

    expect(told.type).toBe('error')
    expect(told).not.toHaveProperty('clientId')
    anaSocket.close()
  })

  it('tells a reactor their reaction was not saved, and saves none', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Who can bring chairs?' })
    const { message } = await nextOfType(anaSocket, 'message')
    const restore = await failDirectory(churchId)

    anaSocket.send({ type: 'react', messageId: message.id, emoji: '👍' })
    const told = await anaSocket.nextFrame()
    await restore()

    expect(told.type).toBe('error')
    const [after] = (await readHistory(churchId, 'ben', 'sunday-team')).messages
    expect(after?.reactions).toEqual([])
    anaSocket.close()
  })
})

// phon#156: a text too large to store used to pass the post gate, which counts its @mentions, and
// then fail, so each try raised the badge for a message nobody got.
describe('a text at the message limit', () => {
  const LONGEST = 'a'.repeat(MAX_MESSAGE_LENGTH)
  const TOO_LONG = `${LONGEST}a`

  it.each([
    { sent: 'with a client ID', id: { clientId: FIRST_ID } },
    { sent: 'with none', id: {} },
  ])(
    'is refused past it when sent $sent, with the limit named, no @mention counted and nothing stored',
    async ({ id }) => {
      const churchId = await seeded()
      const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')

      anaSocket.send({ type: 'send', body: TOO_LONG, mentions: ['ben'], ...id })

      expect(await anaSocket.nextFrame()).toEqual({
        type: 'error',
        reason: expect.stringContaining('4,000'),
        ...id,
      })
      expect(await mentionTotal(churchId, 'ben')).toBe(0)
      expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toEqual([])
      anaSocket.close()
    },
  )

  it('is refused past it without asking the church directory', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const restore = await failDirectory(churchId)

    anaSocket.send({ type: 'send', body: TOO_LONG, clientId: FIRST_ID })
    const told = await anaSocket.nextFrame()
    await restore()

    expect(told).toMatchObject({ type: 'error', reason: expect.stringContaining('4,000') })
    anaSocket.close()
  })

  it('is stored whole when it is exactly that long', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')

    anaSocket.send({ type: 'send', body: LONGEST, clientId: FIRST_ID })

    expect((await nextOfType(anaSocket, 'message')).message.body).toBe(LONGEST)
    anaSocket.close()
  })

  it('still reads whole when it was stored longer before the limit, and its repeated send is answered as stored', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Set-up at 7', clientId: FIRST_ID })
    const { message } = await nextOfType(anaSocket, 'message')
    await runInDurableObject(channelOf(churchId), (_channel: Channel, state) => {
      state.storage.sql.exec('UPDATE messages SET body = ? WHERE id = ?', TOO_LONG, message.id)
    })

    anaSocket.send({ type: 'send', body: TOO_LONG, clientId: FIRST_ID })

    expect(await anaSocket.nextFrame()).toMatchObject({
      type: 'message',
      message: { id: message.id, body: TOO_LONG },
    })
    const [read] = (await readHistory(churchId, 'ben', 'sunday-team')).messages
    expect(read?.body).toBe(TOO_LONG)
    anaSocket.close()
  })
})

describe('a send with a client ID', () => {
  it("echoes the ID on the sender's copies, and never on anyone else's", async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const anaTablet = await openSocket(churchId, 'ana', 'sunday-team')
    const benSocket = await openSocket(churchId, 'ben', 'sunday-team')

    anaSocket.send({ type: 'send', body: 'Set-up at 7', clientId: FIRST_ID })

    expect((await nextOfType(anaSocket, 'message')).message.clientId).toBe(FIRST_ID)
    expect((await nextOfType(anaTablet, 'message')).message.clientId).toBe(FIRST_ID)
    expect((await nextOfType(benSocket, 'message')).message).not.toHaveProperty('clientId')
    const [anaCopy] = (await readHistory(churchId, 'ana', 'sunday-team')).messages
    const [benCopy] = (await readHistory(churchId, 'ben', 'sunday-team')).messages
    expect(anaCopy?.clientId).toBe(FIRST_ID)
    expect(benCopy).not.toHaveProperty('clientId')
    for (const socket of [anaSocket, anaTablet, benSocket]) socket.close()
  })

  it('sent again after the socket dropped before its echo, stores one message and counts its mentions once', async () => {
    const churchId = await seeded()
    const first = await openSocket(churchId, 'ana', 'sunday-team')
    const send = {
      type: 'send' as const,
      body: 'Ben, can you open up?',
      mentions: ['ben'],
      clientId: FIRST_ID,
    }

    // The socket drops before the echo reaches the phone, which never learns it was stored.
    first.send(send)
    first.close()
    const [storedCopy] = await stored(churchId, 1)
    const second = await openSocket(churchId, 'ana', 'sunday-team')
    second.send(send)
    const echo = await nextOfType(second, 'message')

    expect(echo.message).toMatchObject({ id: storedCopy?.id, clientId: FIRST_ID })
    expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toHaveLength(1)
    expect(await mentionTotal(churchId, 'ben')).toBe(1)
    second.close()
  })

  it('sent again on the same socket, echoes the stored copy to the sender alone', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const benSocket = await openSocket(churchId, 'ben', 'sunday-team')

    anaSocket.send({ type: 'send', body: 'Set-up at 7', clientId: FIRST_ID })
    const echo = await nextOfType(anaSocket, 'message')
    await nextOfType(benSocket, 'message')
    anaSocket.send({ type: 'send', body: 'Set-up at 7', clientId: FIRST_ID })
    const again = await nextOfType(anaSocket, 'message')
    // A later message Ben receives next, so a second copy would have arrived before it.
    anaSocket.send({ type: 'send', body: 'Thanks all', clientId: SECOND_ID })

    expect(again.message.id).toBe(echo.message.id)
    expect((await nextOfType(benSocket, 'message')).message.body).toBe('Thanks all')
    expect((await readHistory(churchId, 'ben', 'sunday-team')).messages).toHaveLength(2)
    anaSocket.close()
    benSocket.close()
  })

  it('sent again after its author deleted it, tells the sender it is gone and stores nothing', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Wrong room, sorry', clientId: FIRST_ID })
    const { message } = await nextOfType(anaSocket, 'message')
    expect((await deleteMessage(churchId, 'ana', 'sunday-team', message.id)).status).toBe(204)
    await nextOfType(anaSocket, 'removed')

    anaSocket.send({ type: 'send', body: 'Wrong room, sorry', clientId: FIRST_ID })

    expect(await anaSocket.nextFrame()).toEqual({
      type: 'removed',
      messageId: message.id,
      clientId: FIRST_ID,
    })
    expect((await readHistory(churchId, 'ana', 'sunday-team')).messages).toEqual([])
    anaSocket.close()
  })

  it("from two people with the same ID stores both, and neither one's send matches the other's", async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const benSocket = await openSocket(churchId, 'ben', 'sunday-team')

    anaSocket.send({ type: 'send', body: 'From Ana', clientId: FIRST_ID })
    const anas = await nextOfType(anaSocket, 'message')
    await nextOfType(benSocket, 'message')
    benSocket.send({ type: 'send', body: 'From Ben', clientId: FIRST_ID })
    const bens = await nextOfType(benSocket, 'message')

    expect(bens.message).toMatchObject({ authorId: 'ben', body: 'From Ben', clientId: FIRST_ID })
    expect(bens.message.id).not.toBe(anas.message.id)
    expect((await nextOfType(anaSocket, 'message')).message).not.toHaveProperty('clientId')
    const history = await readHistory(churchId, 'ben', 'sunday-team')
    expect(history.messages.map((m) => [m.authorId, m.body, m.clientId])).toEqual([
      ['ana', 'From Ana', undefined],
      ['ben', 'From Ben', FIRST_ID],
    ])
    anaSocket.close()
    benSocket.close()
  })

  it("carries the ID on the author's updated copies, pinned, unpinned or deleted by an admin, and never on anyone else's", async () => {
    const { churchId } = await seedChurch({
      people: [
        { ...ana, role: 'admin' },
        ben,
        { personId: 'cara', name: 'Cara Lin', role: 'chat-admin' },
        { personId: 'dee', name: 'Dee Patel', role: 'admin' },
      ],
      channels: [sundayTeam],
    })
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    const caraSocket = await openSocket(churchId, 'cara', 'sunday-team')
    const deeSocket = await openSocket(churchId, 'dee', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Set-up at 7', clientId: FIRST_ID })
    const { message } = await nextOfType(anaSocket, 'message')

    expect((await pinMessage(churchId, 'cara', 'sunday-team', message.id)).status).toBe(204)
    expect((await nextOfType(anaSocket, 'updated')).message).toMatchObject({
      pinned: { by: 'cara' },
      clientId: FIRST_ID,
    })
    expect((await nextOfType(caraSocket, 'updated')).message).not.toHaveProperty('clientId')
    expect((await unpinMessage(churchId, 'cara', 'sunday-team', message.id)).status).toBe(204)
    expect((await nextOfType(anaSocket, 'updated')).message.clientId).toBe(FIRST_ID)
    expect((await nextOfType(caraSocket, 'updated')).message).not.toHaveProperty('clientId')
    expect((await deleteMessage(churchId, 'ana', 'sunday-team', message.id)).status).toBe(204)
    expect((await nextOfType(anaSocket, 'updated')).message).toMatchObject({
      deleted: { by: 'ana' },
      clientId: FIRST_ID,
    })
    expect((await nextOfType(deeSocket, 'updated')).message).not.toHaveProperty('clientId')
    for (const socket of [anaSocket, caraSocket, deeSocket]) socket.close()
  })

  it.each([
    ['a number', 42],
    ['too short', 'abc'],
    ['too long', 'a'.repeat(65)],
    ['not a plain ID', 'has space-in-it'],
  ])('that is %s is refused, and nothing is stored', async (_label, clientId) => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')

    anaSocket.sendRaw(JSON.stringify({ type: 'send', body: 'Hello', clientId }))

    expect((await anaSocket.nextFrame()).type).toBe('error')
    expect((await readHistory(churchId, 'ana', 'sunday-team')).messages).toEqual([])
    anaSocket.close()
  })
})

describe('a send with no client ID, as an installed app sends', () => {
  it('is stored each time, and echoed with no ID', async () => {
    const churchId = await seeded()
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')

    anaSocket.send({ type: 'send', body: 'Amen' })
    const first = await nextOfType(anaSocket, 'message')
    anaSocket.send({ type: 'send', body: 'Amen' })
    await nextOfType(anaSocket, 'message')

    expect(first.message).not.toHaveProperty('clientId')
    expect((await readHistory(churchId, 'ana', 'sunday-team')).messages).toHaveLength(2)
    anaSocket.close()
  })
})

/** The messages table as a channel made before client IDs stored it. */
const MESSAGES_BEFORE_CLIENT_IDS = `
  CREATE TABLE messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    church_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    body TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    mentions TEXT NOT NULL DEFAULT '[]',
    deleted_at TEXT,
    deleted_by TEXT,
    image_id TEXT UNIQUE,
    image_type TEXT,
    team_announcement INTEGER NOT NULL DEFAULT 0,
    urgent INTEGER NOT NULL DEFAULT 0
  )`

describe('a channel made before client IDs', () => {
  it('keeps its messages when it starts again, and takes client IDs from then on', async () => {
    const churchId = await seeded()
    const channel = channelOf(churchId)
    await runInDurableObject(channel, (instance: Channel, state: DurableObjectState) => {
      const sql = state.storage.sql
      // Its storage as the earlier code left it, holding one message.
      for (const { name } of sql
        .exec<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'messages' AND sql IS NOT NULL",
        )
        .toArray()) {
        sql.exec(`DROP INDEX ${name}`)
      }
      sql.exec('DROP TABLE messages')
      sql.exec(MESSAGES_BEFORE_CLIENT_IDS)
      sql.exec(
        `INSERT INTO messages (id, church_id, channel_id, author_id, body, sent_at)
         VALUES ('earlier', ?, 'sunday-team', 'ben', 'Sent before the upgrade', ?)`,
        churchId,
        '2026-12-01T09:00:00.000Z',
      )
      // The object starts again on that storage, as after a deploy.
      new Channel(state, (instance as unknown as { env: Env }).env)
    })
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')

    anaSocket.send({ type: 'send', body: 'Sent after it', clientId: FIRST_ID })
    const echo = await nextOfType(anaSocket, 'message')
    anaSocket.send({ type: 'send', body: 'Sent after it', clientId: FIRST_ID })
    const again = await nextOfType(anaSocket, 'message')

    expect(again.message.id).toBe(echo.message.id)
    const history = await readHistory(churchId, 'ana', 'sunday-team')
    expect(history.messages.map((m) => [m.id === 'earlier', m.body, m.clientId])).toEqual([
      [true, 'Sent before the upgrade', undefined],
      [false, 'Sent after it', FIRST_ID],
    ])
    anaSocket.close()
  })
})
