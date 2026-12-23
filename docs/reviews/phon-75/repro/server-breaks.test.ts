import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import type { ServerFrame } from '@phon/api-types'
import { describe, expect, it } from 'vitest'
import type { ChurchDirectory } from '../../../../apps/server/src/church-directory.ts'
import {
  deleteMessage,
  type MemberSocket,
  openSocket,
  pinMessage,
  removeMessage,
  seedChurch,
} from '../../../../apps/server/test/support/church.ts'

const ana = { personId: 'ana', name: 'Ana Ortiz', role: 'admin' as const }
const ben = { personId: 'ben', name: 'Ben Okafor' }
const cara = { personId: 'cara', name: 'Cara Lin', role: 'chat-admin' as const }
const dee = { personId: 'dee', name: 'Dee Patel' }
const sundayTeam = { channelId: 'sunday-team', name: 'Sunday team', kind: 'open' as const }

const FIRST_ID = '6f1c2b0e-4a57-4d4e-9d1c-0b7e2f6a9c11'
const SECOND_ID = 'b3e8d2a4-1f9c-4c6b-8e27-5a0d9f3c7b42'

async function nextOfType<T extends ServerFrame['type']>(
  socket: MemberSocket,
  type: T,
): Promise<Extract<ServerFrame, { type: T }>> {
  for (;;) {
    const frame = await socket.nextFrame()
    if (frame.type === type) return frame as Extract<ServerFrame, { type: T }>
  }
}

describe('phon#75 adversarial server repros', () => {
  it('Finding 2: updated frames (pin and admin delete) omit clientId on the authors socket', async () => {
    const { churchId } = await seedChurch({
      people: [ana, cara],
      channels: [sundayTeam],
    })
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Pin me', clientId: FIRST_ID })
    const { message } = await nextOfType(anaSocket, 'message')
    expect(message.clientId).toBe(FIRST_ID)

    expect((await pinMessage(churchId, 'cara', 'sunday-team', message.id)).status).toBe(204)
    const pinnedUpdate = await nextOfType(anaSocket, 'updated')

    expect((await deleteMessage(churchId, 'ana', 'sunday-team', message.id)).status).toBe(204)
    const deletedUpdate = await nextOfType(anaSocket, 'updated')

    expect(pinnedUpdate.message.clientId).toBe(FIRST_ID)
    expect(deletedUpdate.message.clientId).toBe(FIRST_ID)
    anaSocket.close()
  })

  it('Finding 3: admin retrying a deleted message receives removed instead of an updated deleted copy', async () => {
    const { churchId } = await seedChurch({
      people: [ana, ben, cara],
      channels: [sundayTeam],
    })
    const anaSocket = await openSocket(churchId, 'ana', 'sunday-team')
    anaSocket.send({ type: 'send', body: 'Admin post', clientId: FIRST_ID })
    const { message } = await nextOfType(anaSocket, 'message')

    expect((await removeMessage(churchId, 'cara', 'sunday-team', message.id)).status).toBe(204)
    const deletedUpdate = await nextOfType(anaSocket, 'updated')
    expect(deletedUpdate.message.deleted).toBeDefined()

    anaSocket.send({ type: 'send', body: 'Admin post', clientId: FIRST_ID })
    const retryAnswer = await anaSocket.nextFrame()
    expect(retryAnswer.type).toBe('updated')
    anaSocket.close()
  })

  it('Finding 4: duplicate clientId retry after losing channel access echoes current reactions and pins', async () => {
    const { churchId } = await seedChurch({
      people: [ana, ben, cara, dee],
      channels: [
        {
          channelId: 'elders',
          name: 'Elders',
          kind: 'private',
          members: ['ana', 'ben', 'cara', 'dee'],
        },
      ],
    })
    const benSocket = await openSocket(churchId, 'ben', 'elders')
    const caraSocket = await openSocket(churchId, 'cara', 'elders')

    benSocket.send({ type: 'send', body: 'Initial note', clientId: FIRST_ID })
    const sent = await nextOfType(benSocket, 'message')
    await nextOfType(caraSocket, 'message')

    const setResult = await runInDurableObject(
      env.CHURCH_DIRECTORY.getByName(churchId),
      (directory: ChurchDirectory) =>
        directory.setChannelMembers({ churchId, personId: 'ana' }, 'elders', [
          'ana',
          'cara',
          'dee',
        ]),
    )
    expect(setResult).toBe('set')

    caraSocket.send({ type: 'react', messageId: sent.message.id, emoji: '🔥' })
    await nextOfType(caraSocket, 'reactions')
    expect((await pinMessage(churchId, 'cara', 'elders', sent.message.id)).status).toBe(204)
    await nextOfType(caraSocket, 'updated')

    await nextOfType(benSocket, 'reactions')
    await nextOfType(benSocket, 'updated')

    benSocket.send({ type: 'send', body: 'New message', clientId: SECOND_ID })
    expect((await benSocket.nextFrame()).type).toBe('error')

    benSocket.send({ type: 'send', body: 'Initial note', clientId: FIRST_ID })
    const retryFrame = await benSocket.nextFrame()
    expect(retryFrame.type).toBe('error')

    benSocket.close()
    caraSocket.close()
  })
})
