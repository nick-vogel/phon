import { expect } from 'vitest'
import type { ExpoPushMessage } from '../../src/expo-push.ts'
import { postMessage, registerDevice, seedChurch } from './church.ts'
import { network } from './network.ts'

/**
 * Expo's push endpoint as Expo documents it (docs.expo.dev push-notifications/sending-notifications).
 * Written out rather than imported from `src/`, so a wrong production URL leaves the push unstubbed
 * and fails the test.
 */
export const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send'

/** The Expo experience every test token belongs to unless a test names another. */
export const PHON_EXPERIENCE = '@nlvogel-llc/phon'

/**
 * How long a test waits for a push, or for a batch to be held, before it fails. 101 pushes took longer
 * than 2 s beside the other suites (2026-12-28). No test waits for it to pass.
 */
const PUSH_TIMEOUT_MS = 10_000

/**
 * A fake Expo push service over the network recorder. It stubs `POST EXPO_PUSH_ENDPOINT`, answers an
 * `ok` ticket for every message, and records every message it was sent, in order.
 *
 * Each token belongs to an Expo experience, `PHON_EXPERIENCE` unless `experienceOf` names another.
 * A request whose tokens belong to more than one fails whole and delivers nothing, as Expo
 * documents: a 400 whose `PUSH_TOO_MANY_EXPERIENCE_IDS` error carries, in `details`, each
 * experience's name mapped to its tokens from the request.
 *
 * Once `hold()` is called it holds every batch until `release()`, so the alerts of the next
 * messages wait in the channel's queue behind the held one.
 */
export function fakeExpoPush(options: { experienceOf?: (token: string) => string } = {}) {
  const received: ExpoPushMessage[] = []
  const experienceOf = options.experienceOf ?? (() => PHON_EXPERIENCE)
  let held = false
  let waiting = 0

  network.stub('POST', EXPO_PUSH_ENDPOINT, async (request) => {
    const batch = (await request.json()) as ExpoPushMessage[]
    waiting += 1
    while (held) await new Promise((resolve) => setTimeout(resolve, 5))
    waiting -= 1
    const experiences: Record<string, string[]> = {}
    for (const message of batch) {
      const experience = experienceOf(message.to)
      const tokens = experiences[experience] ?? []
      if (!tokens.includes(message.to)) tokens.push(message.to)
      experiences[experience] = tokens
    }
    if (Object.keys(experiences).length > 1) {
      return Response.json(
        {
          errors: [
            {
              code: 'PUSH_TOO_MANY_EXPERIENCE_IDS',
              message:
                'All push notification messages in the same request must be for the same project.',
              details: experiences,
            },
          ],
        },
        { status: 400 },
      )
    }
    received.push(...batch)
    return Response.json({
      data: batch.map(() => ({ status: 'ok', id: crypto.randomUUID() })),
    })
  })

  return {
    /** Holds every batch from now on, unanswered and not yet received. */
    hold() {
      held = true
    },

    /** Lets the held batches through, and every one after them. */
    release() {
      held = false
    },

    /** Resolves once a batch is held. */
    async waitUntilHeld(): Promise<void> {
      const deadline = Date.now() + PUSH_TIMEOUT_MS
      while (waiting === 0) {
        if (Date.now() >= deadline) throw new Error(`No batch held within ${PUSH_TIMEOUT_MS}ms`)
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    },

    /** Every message received so far, in the order they arrived. */
    pushes(): ExpoPushMessage[] {
      return [...received]
    },

    /** Every message received so far for one device token. */
    pushesTo(token: string): ExpoPushMessage[] {
      return received.filter((push) => push.to === token)
    },

    /**
     * The pushes for one message, once a later message's push in the same channel has arrived.
     * Pushes leave a channel in message order, so by then every push for the earlier message has
     * too, and an empty answer means it pushed to no one.
     */
    async pushesFor(messageId: string, { after }: { after: string }): Promise<ExpoPushMessage[]> {
      const deadline = Date.now() + PUSH_TIMEOUT_MS
      while (!received.some((push) => push.data.messageId === after)) {
        if (Date.now() >= deadline) {
          throw new Error(`No push for the marker message ${after} within ${PUSH_TIMEOUT_MS}ms`)
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      return received.filter((push) => push.data.messageId === messageId)
    },

    /**
     * Resolves with every message received once there are at least `count`. It polls rather than
     * being woken by the stub: the stub runs in the sending channel's context, and a test resumed
     * from there could not touch its own sockets.
     */
    async waitForPushes(count: number): Promise<ExpoPushMessage[]> {
      const deadline = Date.now() + PUSH_TIMEOUT_MS
      while (received.length < count) {
        if (Date.now() >= deadline) {
          throw new Error(
            `Expected ${count} pushes within ${PUSH_TIMEOUT_MS}ms, got ${received.length}`,
          )
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      return [...received]
    },
  }
}

/** The Expo push token a test registers for a person: `ExponentPushToken[<personId>]`. */
export function tokenOf(personId: string): string {
  return `ExponentPushToken[${personId}]`
}

/** Registers each person's device, `tokenOf(personId)`, and fails unless each answers 204. */
export async function registerAll(churchId: string, personIds: string[]): Promise<void> {
  for (const personId of personIds) {
    expect((await registerDevice(churchId, personId, tokenOf(personId))).status).toBe(204)
  }
}

/** Seeds a church with every person's device registered, and a fake Expo to receive its pushes. */
export async function seedWithDevices(seed: Parameters<typeof seedChurch>[0]) {
  const expo = fakeExpoPush()
  const { churchId, people } = await seedChurch(seed)
  await registerAll(
    churchId,
    people.map((person) => person.personId),
  )
  return { expo, churchId }
}

/**
 * The devices a staff post by a person pushes to, sorted. A marker post follows it, so an answer
 * without a device means the post did not push to it.
 */
export async function staffPushedTo(
  expo: ReturnType<typeof fakeExpoPush>,
  churchId: string,
  personId = 'ana',
): Promise<string[]> {
  const message = await postMessage(churchId, personId, 'staff', 'Staff only')
  const marker = await postMessage(churchId, personId, 'staff', 'Marker')
  return (await expo.pushesFor(message.id, { after: marker.id })).map((push) => push.to).sort()
}
