import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import type {
  AlertLevel,
  BirthdateRequestList,
  BirthdateStatus,
  ChannelAlerts,
  ChannelHistory,
  ChannelKind,
  ChannelList,
  ChannelPeople,
  ChannelSummary,
  ClientFrame,
  GroupTypeList,
  Member,
  Message,
  OversightLog,
  OversightNotice,
  PeopleWithoutBirthdate,
  QuietHoursSetting,
  ReadMarkerRequest,
  ReportList,
  Role,
  ServerFrame,
} from '@phon/api-types'
import { type Channel, channelObjectName } from '../../src/channel.ts'
import type { ChurchSeed, SyncedRoster } from '../../src/church-directory.ts'
import { ADULT_BIRTHDATE } from './people.ts'

const ORIGIN = 'https://phon.test'

/** The test identity header for one person in one church. Only the test entry accepts it. */
export function testIdentity(churchId: string, personId: string): string {
  return `Bearer test:${churchId}:${personId}`
}

/**
 * Seeds a church through the test entry's seed route. Each call gets a fresh church ID unless
 * the seed names one, because the WebSocket tests share storage across test files. A person whose
 * seed has no `birthdate` gets an adult's (`ADULT_BIRTHDATE`); `null` seeds none on file.
 */
export async function seedChurch(seed: Omit<ChurchSeed, 'churchId'> & { churchId?: string }) {
  const church: ChurchSeed = {
    churchId: `church-${crypto.randomUUID()}`,
    ...seed,
    people: seed.people.map((person) =>
      person.birthdate === undefined ? { ...person, birthdate: ADULT_BIRTHDATE } : person,
    ),
  }
  const response = await exports.default.fetch(`${ORIGIN}/__test/seed`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(church),
  })
  if (response.status !== 204) {
    throw new Error(`Seeding ${church.churchId} answered ${response.status}`)
  }
  return church
}

/**
 * Applies a synced roster to a church. Everyone in `people` serves, with an adult's birthdate
 * unless they name one and no photo, and the rest of the roster is empty but for `changes`.
 */
export async function applyRoster(
  churchId: string,
  people: Array<{ personId: string; name: string; birthdate?: string | null }>,
  changes: Partial<Omit<SyncedRoster, 'people'>> = {},
): Promise<void> {
  await env.CHURCH_DIRECTORY.getByName(churchId).applyRoster(churchId, {
    people: people.map(({ personId, name, birthdate = ADULT_BIRTHDATE }) => ({
      personId,
      name,
      serves: true,
      birthdate,
      avatar: null,
    })),
    dropped: [],
    groupTypes: null,
    channels: [],
    memberships: [],
    leaders: [],
    ...changes,
  })
}

/**
 * The tables in a church's directory object. An object that never writes its storage ceases to
 * exist when it shuts down, so an empty list means a request left nothing behind.
 */
export function directoryTables(churchId: string): Promise<string[]> {
  return runInDurableObject(env.CHURCH_DIRECTORY.getByName(churchId), (_directory, state) =>
    state.storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'",
      )
      .toArray()
      .map((row) => row.name),
  )
}

/** A person's request to a channel route, as the given church member. */
export function asMember(churchId: string, personId: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('authorization', testIdentity(churchId, personId))
  return exports.default.fetch(`${ORIGIN}${path}`, { ...init, headers })
}

/** A person's JSON answer from a route. Fails when it does not answer 200, naming the route. */
async function readAs<T>(churchId: string, personId: string, path: string): Promise<T> {
  const response = await asMember(churchId, personId, path)
  if (response.status !== 200) throw new Error(`${path} answered ${response.status}`)
  return response.json()
}

/** Reads a channel's history as a member. Fails when the route does not answer 200. */
export function readHistory(
  churchId: string,
  personId: string,
  channelId: string,
): Promise<ChannelHistory> {
  return readAs(churchId, personId, `/channels/${channelId}/messages`)
}

/** Reads who the server says the signed-in member is. Fails when the route does not answer 200. */
export function readMe(churchId: string, personId: string): Promise<Member> {
  return readAs(churchId, personId, '/me')
}

/** Lists the channels a member may open. Fails when the route does not answer 200. */
export function listChannels(churchId: string, personId: string): Promise<ChannelList> {
  return readAs(churchId, personId, '/channels')
}

/** One channel's summary in a person's channel list. Fails when the list does not carry it. */
export async function summaryOf(
  churchId: string,
  personId: string,
  channelId: string,
): Promise<ChannelSummary> {
  const { channels } = await listChannels(churchId, personId)
  const summary = channels.find((channel) => channel.id === channelId)
  if (summary === undefined) throw new Error(`${personId} does not list ${channelId}`)
  return summary
}

/** The IDs of the channels of one kind a person lists, sorted. */
export async function listedOfKind(
  churchId: string,
  personId: string,
  kind: ChannelKind,
): Promise<string[]> {
  const { channels } = await listChannels(churchId, personId)
  return channels
    .filter((channel) => channel.kind === kind)
    .map((channel) => channel.id)
    .sort()
}

/** The status of a person's request for a channel's history. */
export async function historyStatus(churchId: string, personId: string, channelId: string) {
  return (await asMember(churchId, personId, `/channels/${channelId}/messages`)).status
}

/** The status of a person's request to open a channel's socket, which it closes again. */
export async function socketStatus(churchId: string, personId: string, channelId: string) {
  const response = await asMember(churchId, personId, `/channels/${channelId}/socket`, {
    headers: { upgrade: 'websocket' },
  })
  response.webSocket?.accept()
  response.webSocket?.close(1000, 'test done')
  return response.status
}

/** Sets a private channel's members as the caller, through `PUT /channels/:channelId/members`. */
export function setChannelMembers(
  churchId: string,
  callerId: string,
  channelId: string,
  personIds: unknown,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/members`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ personIds }),
  })
}

/** The Group types an admin lists. Fails when the route does not answer 200. */
export function listGroupTypes(churchId: string, personId: string): Promise<GroupTypeList> {
  return readAs(churchId, personId, '/group-types')
}

/** Sets a person's role as the caller, through `PUT /people/:personId/role`. */
export function setRole(churchId: string, callerId: string, personId: string, role: Role) {
  return asMember(churchId, callerId, `/people/${personId}/role`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role }),
  })
}

/** Deletes a message as the caller, through `DELETE /channels/:channelId/messages/:messageId`. */
export function deleteMessage(
  churchId: string,
  callerId: string,
  channelId: string,
  messageId: string,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/messages/${messageId}`, {
    method: 'DELETE',
  })
}

/** Removes a message as a moderator, through `POST /channels/:channelId/messages/:messageId/remove`. */
export function removeMessage(
  churchId: string,
  callerId: string,
  channelId: string,
  messageId: string,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/messages/${messageId}/remove`, {
    method: 'POST',
  })
}

/** Pins a message as the caller, through `PUT /channels/:channelId/messages/:messageId/pin`. */
export function pinMessage(
  churchId: string,
  callerId: string,
  channelId: string,
  messageId: string,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/messages/${messageId}/pin`, {
    method: 'PUT',
  })
}

/** Unpins a message as the caller, through `DELETE /channels/:channelId/messages/:messageId/pin`. */
export function unpinMessage(
  churchId: string,
  callerId: string,
  channelId: string,
  messageId: string,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/messages/${messageId}/pin`, {
    method: 'DELETE',
  })
}

/** Reports a message as the caller, through `POST /channels/:channelId/messages/:messageId/reports`. */
export function reportMessage(
  churchId: string,
  callerId: string,
  channelId: string,
  messageId: string,
) {
  return asMember(churchId, callerId, `/channels/${channelId}/messages/${messageId}/reports`, {
    method: 'POST',
  })
}

/** Reads the open reports as a moderator. Fails when the route does not answer 200. */
export function readReports(churchId: string, personId: string): Promise<ReportList> {
  return readAs(churchId, personId, '/reports')
}

/** Closes a report as the caller, through `POST /reports/:reportId/close`. */
export function closeReport(churchId: string, callerId: string, reportId: string) {
  return asMember(churchId, callerId, `/reports/${reportId}/close`, { method: 'POST' })
}

/** Reads the oversight log as an admin. Fails when the route does not answer 200. */
export function readOversightLog(churchId: string, personId: string): Promise<OversightLog> {
  return readAs(churchId, personId, '/oversight')
}

/** Reads whether a person has seen the oversight notice. Fails when it does not answer 200. */
export function readOversightNotice(churchId: string, personId: string): Promise<OversightNotice> {
  return readAs(churchId, personId, '/me/oversight-notice')
}

/** Records that a person saw the oversight notice, through `PUT /me/oversight-notice`. */
export function acknowledgeOversightNotice(churchId: string, personId: string) {
  return asMember(churchId, personId, '/me/oversight-notice', { method: 'PUT' })
}

/** Registers a device's Expo push token for a person, through `POST /devices`. */
export function registerDevice(churchId: string, personId: string, token: string) {
  return asMember(churchId, personId, '/devices', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  })
}

/** Reads a person's alert level for a channel. Fails when the route does not answer 200. */
export function readAlerts(
  churchId: string,
  personId: string,
  channelId: string,
): Promise<ChannelAlerts> {
  return readAs(churchId, personId, `/channels/${channelId}/alerts`)
}

/** Sets a person's alert level for a channel, through `PUT /channels/:channelId/alerts`. */
export function setAlertLevel(
  churchId: string,
  personId: string,
  channelId: string,
  level: AlertLevel | string,
) {
  return asMember(churchId, personId, `/channels/${channelId}/alerts`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level }),
  })
}

/** Moves a person's read marker in a channel, through `PUT /channels/:channelId/read`. */
export function markRead(churchId: string, personId: string, channelId: string, messageId: string) {
  return asMember(churchId, personId, `/channels/${channelId}/read`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messageId } satisfies ReadMarkerRequest),
  })
}

/** Reads a person's quiet hours. Fails when the route does not answer 200. */
export function readQuietHours(churchId: string, personId: string): Promise<QuietHoursSetting> {
  return readAs(churchId, personId, '/me/quiet-hours')
}

/** Sets a person's quiet hours, through `PUT /me/quiet-hours`, with any body. */
export function setQuietHours(churchId: string, personId: string, body: unknown) {
  return asMember(churchId, personId, '/me/quiet-hours', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** Reads a person's own birthdate status. Fails when the route does not answer 200. */
export function readBirthdate(churchId: string, personId: string): Promise<BirthdateStatus> {
  return readAs(churchId, personId, '/me/birthdate')
}

/** Enters a person's own birthdate, through `PUT /me/birthdate`, with any value. */
export function enterBirthdate(churchId: string, personId: string, birthdate: unknown) {
  return asMember(churchId, personId, '/me/birthdate', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ birthdate }),
  })
}

/** Reads the birthdates waiting for approval, as an admin. Fails unless it answers 200. */
export function readBirthdateRequests(
  churchId: string,
  personId: string,
): Promise<BirthdateRequestList> {
  return readAs(churchId, personId, '/birthdate-requests')
}

/** Approves a person's pending birthdate as the caller. */
export function approveBirthdate(churchId: string, callerId: string, personId: string) {
  return asMember(churchId, callerId, `/birthdate-requests/${personId}/approval`, {
    method: 'POST',
  })
}

/** Declines a person's pending birthdate as the caller. */
export function declineBirthdate(churchId: string, callerId: string, personId: string) {
  return asMember(churchId, callerId, `/birthdate-requests/${personId}`, { method: 'DELETE' })
}

/** Reads the people with no birthdate on file, as an admin. Fails unless it answers 200. */
export function readPeopleWithoutBirthdate(
  churchId: string,
  personId: string,
): Promise<PeopleWithoutBirthdate> {
  return readAs(churchId, personId, '/people/without-birthdate')
}

/** Reads who may be @mentioned in a channel. Fails when the route does not answer 200. */
export function readChannelPeople(
  churchId: string,
  personId: string,
  channelId: string,
): Promise<ChannelPeople> {
  return readAs(churchId, personId, `/channels/${channelId}/people`)
}

/** How long a socket waits for a frame, or for the server to close it. */
const SOCKET_TIMEOUT_MS = 2000

/** A member's open socket on a channel, with the frames it has received. */
export interface MemberSocket {
  send(frame: ClientFrame): void
  /** Sends text as is, for frames a well-behaved app would never send. */
  sendRaw(text: string): void
  /** Resolves with the next frame this socket receives that it has not handed out yet. */
  nextFrame(): Promise<ServerFrame>
  /** Every frame received so far. */
  received(): ServerFrame[]
  /** How many times the server sent its plain `pong`, which is not a frame. */
  pongs(): number
  /** Resolves with the close code and reason once the server closes this socket. */
  closed(): Promise<{ code: number; reason: string }>
  close(): void
}

/** Opens a channel's WebSocket as a member. Fails when the upgrade is refused. */
export async function openSocket(
  churchId: string,
  personId: string,
  channelId: string,
): Promise<MemberSocket> {
  const response = await asMember(churchId, personId, `/channels/${channelId}/socket`, {
    headers: { upgrade: 'websocket' },
  })
  return acceptSocket(response, channelId)
}

/**
 * Accepts the WebSocket of an answer to a channel's socket route, whichever entry answered it.
 * Fails when the upgrade was refused.
 */
export function acceptSocket(response: Response, channelId: string): MemberSocket {
  const socket = response.webSocket
  if (response.status !== 101 || socket === null) {
    throw new Error(`Socket for ${channelId} answered ${response.status}`)
  }
  socket.accept()

  const frames: ServerFrame[] = []
  let pongs = 0
  let handedOut = 0
  const closing = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener('close', (event) => resolve({ code: event.code, reason: event.reason }))
  })
  const waiters: Array<() => void> = []
  socket.addEventListener('message', (event) => {
    if (event.data === 'pong') {
      pongs += 1
      return
    }
    frames.push(JSON.parse(String(event.data)) as ServerFrame)
    for (const wake of waiters.splice(0)) wake()
  })

  return {
    send(frame) {
      socket.send(JSON.stringify(frame))
    },
    sendRaw(text) {
      socket.send(text)
    },
    async nextFrame() {
      const deadline = Date.now() + SOCKET_TIMEOUT_MS
      while (handedOut >= frames.length) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) throw new Error(`No frame arrived within ${SOCKET_TIMEOUT_MS}ms`)
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, remaining)
          waiters.push(() => {
            clearTimeout(timer)
            resolve()
          })
        })
      }
      const frame = frames[handedOut] as ServerFrame
      handedOut += 1
      return frame
    },
    received() {
      return [...frames]
    },
    pongs() {
      return pongs
    },
    closed() {
      return Promise.race([
        closing,
        new Promise<never>((_resolve, reject) =>
          setTimeout(
            () => reject(new Error(`The socket was not closed within ${SOCKET_TIMEOUT_MS}ms`)),
            SOCKET_TIMEOUT_MS,
          ),
        ),
      ])
    },
    close() {
      socket.close(1000, 'test done')
    },
  }
}

/** Sends a message on an open socket, and answers the stored copy the server sends back. */
export async function postOn(socket: MemberSocket, body: string): Promise<Message> {
  socket.send({ type: 'send', body })
  const frame = await socket.nextFrame()
  if (frame.type !== 'message') throw new Error(`Posting answered ${JSON.stringify(frame)}`)
  return frame.message
}

/**
 * Posts one message as a person: opens their socket on the channel, sends, and waits for the
 * message to come back stored. Fails when the channel answers anything else.
 */
export async function postMessage(
  churchId: string,
  personId: string,
  channelId: string,
  body: string,
  mentions?: unknown,
): Promise<Message> {
  const socket = await openSocket(churchId, personId, channelId)
  try {
    socket.sendRaw(
      JSON.stringify(
        mentions === undefined ? { type: 'send', body } : { type: 'send', body, mentions },
      ),
    )
    const frame = await socket.nextFrame()
    if (frame.type !== 'message') {
      throw new Error(`Posting in ${channelId} answered ${JSON.stringify(frame)}`)
    }
    return frame.message
  } finally {
    socket.close()
  }
}

/**
 * Sends one raw frame as a person on a fresh socket, and answers the first frame back: the stored
 * `message`, or an `error`.
 */
export async function postFrame(
  churchId: string,
  personId: string,
  channelId: string,
  frame: Record<string, unknown>,
): Promise<ServerFrame> {
  const socket = await openSocket(churchId, personId, channelId)
  try {
    socket.sendRaw(JSON.stringify(frame))
    return await socket.nextFrame()
  } finally {
    socket.close()
  }
}

/**
 * An image to upload: its bytes, the type its part declares, an optional caption, and the send
 * options, each sent as a `true` part when set.
 */
export interface ImageUpload {
  bytes: Uint8Array
  type: string
  caption?: string
  teamAnnouncement?: boolean
  urgent?: boolean
}

/** Uploads an image as a person, through `POST /channels/:channelId/images`. */
export function postImage(
  churchId: string,
  personId: string,
  channelId: string,
  upload: ImageUpload,
) {
  const form = new FormData()
  form.set('image', new File([upload.bytes], 'photo', { type: upload.type }))
  if (upload.caption !== undefined) form.set('body', upload.caption)
  if (upload.teamAnnouncement === true) form.set('teamAnnouncement', 'true')
  if (upload.urgent === true) form.set('urgent', 'true')
  return asMember(churchId, personId, `/channels/${channelId}/images`, {
    method: 'POST',
    body: form,
  })
}

/**
 * Makes a channel's summaries throw, as stored mentions the database cannot read would. No route
 * does this. The channel holds a message first.
 */
export async function breakSummaries(churchId: string, channelId: string): Promise<void> {
  await runInDurableObject(
    env.CHANNEL.getByName(channelObjectName(churchId, channelId)),
    (channel: Channel) => {
      const { sql } = (channel as unknown as { ctx: DurableObjectState }).ctx.storage
      sql.exec("UPDATE messages SET mentions = '{'")
    },
  )
}

/** Fetches an image as a person, through `GET /channels/:channelId/images/:imageId`. */
export function fetchImage(churchId: string, personId: string, channelId: string, imageId: string) {
  return asMember(churchId, personId, `/channels/${channelId}/images/${imageId}`)
}

/**
 * How each image type `imageBytes` makes begins and ends: its signature, then the head of one part
 * of picture data. A PNG's data chunk says its length, which `imageBytes` fills in.
 */
const IMAGE_FRAMES = {
  'image/png': {
    start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54],
    // The data chunk's checksum, then the end chunk.
    end: [0, 0, 0, 0, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82],
  },
  'image/jpeg': { start: [0xff, 0xd8, 0xff, 0xda, 0, 2], end: [0xff, 0xd9] },
  'image/gif': {
    start: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0],
    end: [0x3b],
  },
}

/**
 * An image of a type, padded to a length with picture data and holding no metadata, so the server
 * keeps it as it is. Not a viewable image.
 */
export function imageBytes(
  type: 'image/png' | 'image/jpeg' | 'image/gif',
  length = 64,
): Uint8Array<ArrayBuffer> {
  const { start, end } = IMAGE_FRAMES[type]
  const bytes = new Uint8Array(length)
  bytes.set(start)
  if (type === 'image/gif') {
    // One image: its descriptor and code size, then the smallest runs of data that fill it.
    bytes.set([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2], start.length)
    for (let at = start.length + 11; at < length - 2; ) {
      const run = Math.min(255, length - 3 - at)
      bytes[at] = run
      at += run + 1
    }
  } else {
    const fillEnd = Math.min(length - end.length, 256)
    for (let index = start.length; index < fillEnd; index += 1) bytes[index] = index % 251
  }
  if (type === 'image/png') {
    new DataView(bytes.buffer).setUint32(8, length - start.length - end.length)
  }
  bytes.set(end, length - end.length)
  return bytes
}
