import { DurableObject } from 'cloudflare:workers'
import {
  type ChannelHistory,
  type ChannelSummary,
  type LastMessage,
  MAX_MESSAGE_LENGTH,
  type Message,
  type MessageImage,
  type Reaction,
  type ServerFrame,
} from '@phon/api-types'
import type { ChannelOpener, PostAccess, PostFlags } from './church-directory.ts'
import { pushMessages, sendPushes } from './expo-push.ts'
import { notFound } from './http.ts'
import type { Identity } from './identity.ts'

/**
 * A channel's newest live message as this object knows it: the author's ID in place of their first
 * name, which only the church directory holds.
 */
export type LastPost = Omit<LastMessage, 'authorFirstName'> & { authorId: string }

/** Who holds a socket, kept on the socket so it survives hibernation. */
export interface SocketHolder {
  churchId: string
  channelId: string
  personId: string
  /**
   * Whether the Worker opened the socket for an admin reading by oversight, a look the directory
   * recorded. A socket opened as a member, or before this was kept, is closed to open again once
   * its holder may open the channel only by oversight, so that look is recorded too.
   */
  overseeing?: boolean
  /**
   * The hash of the session the socket was opened with, so the socket ends with it. A test
   * identity has none, and neither does a socket from before this was kept.
   */
  sessionHash?: string
}

interface MessageRow extends Record<string, SqlStorageValue> {
  seq: number
  id: string
  church_id: string
  channel_id: string
  author_id: string
  body: string
  sent_at: string
  mentions: string
  deleted_at: string | null
  deleted_by: string | null
  image_id: string | null
  image_type: string | null
  team_announcement: number
  urgent: number
  client_id: string | null
}

/** The columns a `MessageRow` reads. */
const MESSAGE_COLUMNS = `seq, id, church_id, channel_id, author_id, body, sent_at, mentions, deleted_at,
  deleted_by, image_id, image_type, team_announcement, urgent, client_id`

/** The headers the Worker uses to hand a verified socket holder to the channel. */
export const HOLDER_HEADERS = {
  churchId: 'x-phon-church-id',
  channelId: 'x-phon-channel-id',
  personId: 'x-phon-person-id',
  overseeing: 'x-phon-overseeing',
  sessionHash: 'x-phon-session-hash',
} as const

/** Whom a socket acts for: its holder, with the session it was opened with. */
function identityOf({ churchId, personId, sessionHash }: SocketHolder): Identity {
  return { churchId, personId, ...(sessionHash === undefined ? {} : { sessionHash }) }
}

/** Whether the session a socket was opened with has ended, by what the directory answered. */
function hasEnded({ sessionHash }: SocketHolder, opener: ChannelOpener): boolean {
  return sessionHash !== undefined && opener.endedSessions.includes(sessionHash)
}

/** Two churches' channels never share an object, even when their channel IDs match. */
export function channelObjectName(churchId: string, channelId: string): string {
  return `${churchId}:${channelId}`
}

/**
 * What the app sends to ask whether its connection still works, and the answer
 * (`apps/app/src/api/socket-heartbeat.ts`). Neither is a frame, and an app from before the ping
 * drops text that is not JSON, so it takes no notice of a pong.
 */
const PING = 'ping'
const PONG = 'pong'

/** The close code a socket gets when its holder may no longer open the channel. */
export const NO_LONGER_A_MEMBER = 4403

/**
 * The close code a socket opened as a member gets when its holder may now open the channel only by
 * oversight. The app opens a socket again after any close but `NO_LONGER_A_MEMBER`, through the
 * Worker's read gate, which records the look.
 */
const OPEN_AGAIN = 4409

/**
 * One church channel: its stored messages and its open sockets. One object per church channel,
 * named `<churchId>:<channelId>`. Sockets use the Hibernation API, so an idle channel sleeps
 * without dropping anyone.
 */
export class Channel extends DurableObject<Env> {
  /**
   * The sends still being handled, in arrival order. Each send waits for the church directory's
   * post check, so they are chained to keep two quick sends from being stored out of order.
   */
  private sending: Promise<void> = Promise.resolve()

  /**
   * The pushes still to be sent, in message order. They run after each message is broadcast, on
   * their own chain, so a slow push service never holds up the next message.
   */
  private alerting: Promise<void> = Promise.resolve()

  /**
   * The images given up on (`abandonImage`), which no message may be stored with any more. Memory is
   * enough: a post still running when this object stops, stops with it.
   */
  private readonly abandonedImages = new Set<string>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // The runtime answers each ping itself, so a sleeping channel is not woken for one.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        church_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        body TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        -- The person IDs it @mentions, as a JSON array.
        mentions TEXT NOT NULL DEFAULT '[]',
        -- Set when the author deletes it. The row is kept: admins still see it, marked.
        deleted_at TEXT,
        deleted_by TEXT,
        -- The image posted with it, kept in R2 under <churchId>/<channelId>/<image_id>. Both are
        -- NULL on a text message.
        image_id TEXT UNIQUE,
        image_type TEXT,
        -- 1 on a team announcement or an urgent message, as the post gate allowed it.
        team_announcement INTEGER NOT NULL DEFAULT 0,
        urgent INTEGER NOT NULL DEFAULT 0,
        -- The ID the author's app gave the send, or NULL when it gave none. The index below keeps
        -- one message per author and ID, so a send repeated after a lost answer is stored once.
        client_id TEXT
      );
      -- One row per person, emoji and message. seq keeps the order people reacted in.
      CREATE TABLE IF NOT EXISTS reactions (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        church_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        reacted_at TEXT NOT NULL,
        UNIQUE (message_id, person_id, emoji)
      );
      -- One row per pinned message: who pinned it and when. Removing the message drops its row.
      CREATE TABLE IF NOT EXISTS pins (
        message_id TEXT PRIMARY KEY,
        church_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        pinned_at TEXT NOT NULL,
        pinned_by TEXT NOT NULL
      );
      -- One row per person: the newest message they have seen here, by its seq, so a message
      -- deleted since keeps the marker's place. A marker only moves forward.
      CREATE TABLE IF NOT EXISTS read_markers (
        church_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        message_id TEXT NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (church_id, channel_id, person_id)
      );
    `)
    // A channel made before client IDs has a messages table without the column. Durable Object
    // SQLite has no PRAGMA user_version, so the column itself says whether the table has it.
    const columns = ctx.storage.sql
      .exec<{ name: string }>('PRAGMA table_info(messages)')
      .toArray()
      .map(({ name }) => name)
    if (!columns.includes('client_id')) {
      ctx.storage.sql.exec('ALTER TABLE messages ADD COLUMN client_id TEXT')
    }
    ctx.storage.sql.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS messages_by_client_id
        ON messages (church_id, channel_id, author_id, client_id)
        WHERE client_id IS NOT NULL
    `)
  }

  /**
   * Accepts a socket for a holder the Worker has already authenticated and checked. Only the
   * Worker can reach this object, so the holder headers are trusted here. Access is checked again
   * once the socket is accepted: a roster sync that takes the channel from the holder, or a
   * sign-out that ends their session, after the Worker's check either lands before this check or
   * finds the socket to close. A holder let in is
   * greeted with a pong, which tells their app that this server answers a ping.
   */
  override async fetch(request: Request): Promise<Response> {
    const sessionHash = request.headers.get(HOLDER_HEADERS.sessionHash)
    const holder: SocketHolder = {
      churchId: request.headers.get(HOLDER_HEADERS.churchId) ?? '',
      channelId: request.headers.get(HOLDER_HEADERS.channelId) ?? '',
      personId: request.headers.get(HOLDER_HEADERS.personId) ?? '',
      overseeing: request.headers.get(HOLDER_HEADERS.overseeing) === '1',
      ...(sessionHash === null ? {} : { sessionHash }),
    }
    if (request.headers.get('upgrade') !== 'websocket' || Object.values(holder).includes('')) {
      return new Response('Expected a WebSocket upgrade from the Worker', { status: 400 })
    }
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(holder)
    const access = await this.env.CHURCH_DIRECTORY.getByName(holder.churchId).readAccess(
      identityOf(holder),
      holder.channelId,
    )
    if (access === 'denied') {
      closeLost(server)
      return notFound()
    }
    if (access.overseeing && holder.overseeing !== true) {
      closeToOpenAgain(server)
      return notFound()
    }
    sendText(server, PONG)
    return new Response(null, { status: 101, webSocket: client })
  }

  /**
   * The channel's messages, oldest first. A deleted message is left out, unless the reader sees
   * deleted messages, who gets it marked as deleted. The reader's own messages carry the client ID
   * their app sent, and no one else's does. The Worker adds the authors' names, which the church
   * directory holds. With `ids`, only those messages are read.
   */
  history(
    churchId: string,
    channelId: string,
    {
      withDeleted = false,
      readerId,
      ids,
    }: { withDeleted?: boolean; readerId?: string; ids?: string[] } = {},
  ): Pick<ChannelHistory, 'messages'> {
    const rows = this.ctx.storage.sql
      .exec<MessageRow>(
        `SELECT ${MESSAGE_COLUMNS} FROM messages
         WHERE church_id = ? AND channel_id = ? ${withDeleted ? '' : 'AND deleted_at IS NULL'}
           ${ids === undefined ? '' : 'AND id IN (SELECT value FROM json_each(?))'}
         ORDER BY seq`,
        churchId,
        channelId,
        ...(ids === undefined ? [] : [JSON.stringify(ids)]),
      )
      .toArray()
    const reactions = this.reactionsByMessage(churchId, channelId)
    const pins = this.pinsByMessage(churchId, channelId)
    return {
      messages: rows.map((row) => {
        const message = toMessage(row, reactions.get(row.id) ?? [], pins.get(row.id))
        return row.author_id === readerId ? withClientId(message, row.client_id) : message
      }),
    }
  }

  /**
   * Moves a person's read marker to a message of this channel, deleted or not, as the Worker has
   * already checked they read it as a member. A message older than the marker answers `marked` and
   * leaves the marker where it is. A message not in this channel is `not-found`. The @mentions of
   * them the move passes, in messages someone else wrote that are not deleted, are taken out of
   * their unread mention total in the church directory; a failed take is logged, and the next
   * channel list load corrects the total.
   */
  async markRead(
    churchId: string,
    channelId: string,
    personId: string,
    messageId: string,
  ): Promise<'marked' | 'not-found'> {
    const sql = this.ctx.storage.sql
    const row = sql
      .exec<{ seq: number }>(
        'SELECT seq FROM messages WHERE church_id = ? AND channel_id = ? AND id = ?',
        churchId,
        channelId,
        messageId,
      )
      .toArray()[0]
    if (row === undefined) return 'not-found'
    const before =
      sql
        .exec<{ seq: number }>(
          'SELECT seq FROM read_markers WHERE church_id = ? AND channel_id = ? AND person_id = ?',
          churchId,
          channelId,
          personId,
        )
        .toArray()[0]?.seq ?? 0
    const passed =
      row.seq > before
        ? sql
            .exec<{ mentions: number }>(
              `SELECT COUNT(*) AS mentions FROM messages m
               WHERE m.church_id = ? AND m.channel_id = ? AND m.deleted_at IS NULL
                 AND m.author_id != ? AND m.seq > ? AND m.seq <= ?
                 AND EXISTS (SELECT 1 FROM json_each(m.mentions) WHERE value = ?)`,
              churchId,
              channelId,
              personId,
              before,
              row.seq,
              personId,
            )
            .one().mentions
        : 0
    sql.exec(
      `INSERT INTO read_markers (church_id, channel_id, person_id, seq, message_id, read_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (church_id, channel_id, person_id) DO UPDATE
         SET seq = excluded.seq, message_id = excluded.message_id, read_at = excluded.read_at
         WHERE excluded.seq > read_markers.seq`,
      churchId,
      channelId,
      personId,
      row.seq,
      messageId,
      new Date().toISOString(),
    )
    if (passed > 0) await this.takeMentions(churchId, channelId, [{ personId, count: passed }])
    return 'marked'
  }

  /**
   * Takes unread mentions out of people's totals in the church directory. A failed call is logged
   * and never fails the caller: the next channel list load corrects the totals.
   */
  private async takeMentions(
    churchId: string,
    channelId: string,
    taken: Array<{ personId: string; count: number }>,
  ): Promise<void> {
    try {
      await this.env.CHURCH_DIRECTORY.getByName(churchId).takeMentions(churchId, channelId, taken)
    } catch (error) {
      console.error(`Taking unread mentions in ${channelId} of ${churchId} failed`, error)
    }
  }

  /**
   * A member's summary here: whether any message after their read marker is someone else's and not
   * deleted, how many of those @mention them, and the newest message that is not deleted, whoever
   * wrote it, or null when there is none. With no marker, every such message is unread.
   */
  summaryFor(
    churchId: string,
    channelId: string,
    personId: string,
  ): Required<Pick<ChannelSummary, 'unread' | 'mentions'>> & { lastMessage: LastPost | null } {
    const sql = this.ctx.storage.sql
    const row = sql
      .exec<{ unread: number; mentions: number }>(
        `SELECT COUNT(*) AS unread,
                COALESCE(SUM(EXISTS (SELECT 1 FROM json_each(m.mentions) WHERE value = ?)), 0)
                  AS mentions
         FROM messages m
         WHERE m.church_id = ? AND m.channel_id = ? AND m.deleted_at IS NULL
           AND m.author_id != ?
           AND m.seq > COALESCE(
             (SELECT seq FROM read_markers
              WHERE church_id = ? AND channel_id = ? AND person_id = ?),
             0)`,
        personId,
        churchId,
        channelId,
        personId,
        churchId,
        channelId,
        personId,
      )
      .one()
    const last = sql
      .exec<{
        author_id: string
        body: string
        sent_at: string
        image_id: string | null
        image_type: string | null
      }>(
        `SELECT author_id, body, sent_at, image_id, image_type FROM messages
         WHERE church_id = ? AND channel_id = ? AND deleted_at IS NULL
         ORDER BY seq DESC LIMIT 1`,
        churchId,
        channelId,
      )
      .toArray()[0]
    return {
      unread: row.unread > 0,
      mentions: row.mentions,
      lastMessage:
        last === undefined
          ? null
          : {
              authorId: last.author_id,
              body: last.body,
              image: imageKind(last.image_id, last.image_type),
              sentAt: last.sent_at,
            },
    }
  }

  /**
   * Deletes a message, as its author: the row is marked and kept. Every open socket is told at
   * once: an admin's gets the marked message, and everyone else's is told to take it out of view.
   * An unknown or already deleted message is `not-found`, and anyone but its author `forbidden`.
   */
  async deleteMessage(
    churchId: string,
    channelId: string,
    messageId: string,
    personId: string,
  ): Promise<'deleted' | 'not-found' | 'forbidden'> {
    const row = this.liveRow(churchId, channelId, messageId)
    if (row === null) return 'not-found'
    if (row.author_id !== personId) return 'forbidden'
    await this.markDeleted(row, personId)
    return 'deleted'
  }

  /**
   * Removes a message, as a moderator the Worker has already checked: marked and kept, and sent to
   * every open socket as a delete is, with the remover as `deleted.by`. An unknown or already
   * deleted message is `not-found`.
   */
  async removeMessage(
    churchId: string,
    channelId: string,
    messageId: string,
    personId: string,
  ): Promise<'removed' | 'not-found'> {
    const row = this.liveRow(churchId, channelId, messageId)
    if (row === null) return 'not-found'
    await this.markDeleted(row, personId)
    return 'removed'
  }

  /**
   * Pins a message, as a moderator the Worker has already checked, and sends it to every open
   * socket as an update. A message already pinned keeps its first pin. An unknown or deleted message
   * is `not-found`.
   */
  async pin(
    churchId: string,
    channelId: string,
    messageId: string,
    personId: string,
  ): Promise<'done' | 'not-found'> {
    const row = this.liveRow(churchId, channelId, messageId)
    if (row === null) return 'not-found'
    this.ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO pins (message_id, church_id, channel_id, pinned_at, pinned_by)
       VALUES (?, ?, ?, ?, ?)`,
      messageId,
      churchId,
      channelId,
      new Date().toISOString(),
      personId,
    )
    await this.broadcastUpdate(row)
    return 'done'
  }

  /**
   * Unpins a message, as a moderator the Worker has already checked, and sends it to every open
   * socket as an update. Unpinning a message that is not pinned changes nothing and is `done`. An
   * unknown or deleted message is `not-found`.
   */
  async unpin(
    churchId: string,
    channelId: string,
    messageId: string,
  ): Promise<'done' | 'not-found'> {
    const row = this.liveRow(churchId, channelId, messageId)
    if (row === null) return 'not-found'
    this.ctx.storage.sql.exec('DELETE FROM pins WHERE message_id = ?', messageId)
    await this.broadcastUpdate(row)
    return 'done'
  }

  /**
   * Sends a live message, as it now stands, to every socket the church directory lets it reach as
   * an update, its author's with its client ID. One deleted while the directory answers is not sent:
   * the delete tells every socket itself. When the directory cannot answer it is logged and sent to
   * no one: the change is stored, and the next history read shows it.
   */
  private async broadcastUpdate({
    church_id: churchId,
    channel_id: channelId,
    id,
  }: MessageRow): Promise<void> {
    let reachable: () => Reader[]
    try {
      reachable = await this.audience(churchId, channelId)
    } catch (error) {
      console.error(`Sending an update in ${channelId} of ${churchId} failed`, error)
      return
    }
    const row = this.liveRow(churchId, channelId, id)
    if (row === null) return
    const message = this.asItStands(row)
    const authorsCopy = withClientId(message, row.client_id)
    for (const { socket, holder } of reachable()) {
      send(socket, {
        type: 'updated',
        message: holder.personId === row.author_id ? authorsCopy : message,
      })
    }
  }

  /**
   * Asks the church directory who among the holders of this channel's open sockets may still open
   * it, and answers the function that picks the sockets to send to, called once the frame is ready.
   * It answers each socket whose holder may, and each one accepted since the directory was asked,
   * which its own access check covers. It closes every other socket with 4403, so a person whose
   * eviction failed gets nothing more here, and neither does a socket whose session has ended or is
   * past its lifetime, while the same person's other sockets go on. It also closes a socket opened as a member whose holder may
   * now open the channel only by oversight to open again (`OPEN_AGAIN`), so that look is recorded.
   * Throws when the directory cannot answer.
   */
  private async audience(churchId: string, channelId: string): Promise<() => Reader[]> {
    const holders = this.ctx
      .getWebSockets()
      .map((socket) => socket.deserializeAttachment() as SocketHolder)
    const asked = new Set(holders.map(({ personId }) => personId))
    const openers = await this.openers(churchId, channelId, holders)
    return () =>
      this.ctx.getWebSockets().flatMap((socket) => {
        const holder = socket.deserializeAttachment() as SocketHolder
        if (!asked.has(holder.personId)) return [{ socket, holder }]
        const opener = openers.get(holder.personId)
        if (opener === undefined || hasEnded(holder, opener)) {
          closeLost(socket)
          return []
        }
        if (!opener.asMember && holder.overseeing !== true) {
          closeToOpenAgain(socket)
          return []
        }
        return [{ socket, holder }]
      })
  }

  /** What the church directory says of the holders who may still open the channel, by person. */
  private async openers(
    churchId: string,
    channelId: string,
    holders: SocketHolder[],
  ): Promise<Map<string, ChannelOpener>> {
    if (holders.length === 0) return new Map()
    const openers = await this.env.CHURCH_DIRECTORY.getByName(churchId).openersOf(
      churchId,
      channelId,
      holders.map(({ personId }) => personId),
      holders.flatMap(({ personId, sessionHash }) =>
        sessionHash === undefined ? [] : [{ personId, sessionHash }],
      ),
    )
    return new Map(openers.map((opener) => [opener.personId, opener]))
  }

  /** Every pinned message's pin in a channel, by message ID. */
  private pinsByMessage(churchId: string, channelId: string): Map<string, Pin> {
    const rows = this.ctx.storage.sql
      .exec<{ message_id: string; pinned_at: string; pinned_by: string }>(
        'SELECT message_id, pinned_at, pinned_by FROM pins WHERE church_id = ? AND channel_id = ?',
        churchId,
        channelId,
      )
      .toArray()
    return new Map(rows.map((row) => [row.message_id, { at: row.pinned_at, by: row.pinned_by }]))
  }

  /** A message of this channel that is not deleted, or null, as a report reads it. */
  message(churchId: string, channelId: string, messageId: string): Message | null {
    const row = this.liveRow(churchId, channelId, messageId)
    return row === null ? null : this.asItStands(row)
  }

  /** A stored message as it now stands, with its reactions and its pin. */
  private asItStands(row: MessageRow): Message {
    return toMessage(
      row,
      this.reactionsByMessage(row.church_id, row.channel_id, row.id).get(row.id) ?? [],
      this.pinsByMessage(row.church_id, row.channel_id).get(row.id),
    )
  }

  /**
   * The listed messages of this channel, by ID, for the reports list. A deleted message is left
   * out, unless the reader sees deleted messages, who gets it marked as deleted.
   */
  messagesById(
    churchId: string,
    channelId: string,
    messageIds: string[],
    { withDeleted = false }: { withDeleted?: boolean } = {},
  ): Record<string, Message> {
    const { messages } = this.history(churchId, channelId, { withDeleted, ids: messageIds })
    return Object.fromEntries(messages.map((message) => [message.id, message]))
  }

  /** A message of this channel that is not deleted, as stored, or null. */
  private liveRow(churchId: string, channelId: string, messageId: string): MessageRow | null {
    const row = this.ctx.storage.sql
      .exec<MessageRow>(
        `SELECT ${MESSAGE_COLUMNS} FROM messages
         WHERE church_id = ? AND channel_id = ? AND id = ?`,
        churchId,
        channelId,
        messageId,
      )
      .toArray()[0]
    return row === undefined || row.deleted_at !== null ? null : row
  }

  /**
   * Marks a message deleted by a person, clears any pin it had, so no one sees a pin on a message
   * they cannot see, and tells every open socket at once: an admin's gets the marked message, and
   * everyone else's is told to take it out of view. Each person it @mentions who had not read it
   * yet has the mention taken out of their unread mention total. When the directory cannot answer
   * it is logged and sent to no one: the deletion is stored, and the next history read shows it.
   */
  private async markDeleted(row: MessageRow, personId: string): Promise<void> {
    const deletedAt = new Date().toISOString()
    const sql = this.ctx.storage.sql
    const readers = new Map(
      sql
        .exec<{ person_id: string; seq: number }>(
          'SELECT person_id, seq FROM read_markers WHERE church_id = ? AND channel_id = ?',
          row.church_id,
          row.channel_id,
        )
        .toArray()
        .map((marker) => [marker.person_id, marker.seq]),
    )
    const unreadBy = [...new Set(JSON.parse(row.mentions) as string[])].filter(
      (mentioned) => mentioned !== row.author_id && (readers.get(mentioned) ?? 0) < row.seq,
    )
    this.ctx.storage.transactionSync(() => {
      sql.exec(
        'UPDATE messages SET deleted_at = ?, deleted_by = ? WHERE id = ?',
        deletedAt,
        personId,
        row.id,
      )
      sql.exec('DELETE FROM pins WHERE message_id = ?', row.id)
    })
    const marked = this.asItStands({ ...row, deleted_at: deletedAt, deleted_by: personId })

    const holders = this.ctx
      .getWebSockets()
      .map((socket) => (socket.deserializeAttachment() as SocketHolder).personId)
    const lowered =
      unreadBy.length === 0
        ? undefined
        : this.takeMentions(
            row.church_id,
            row.channel_id,
            unreadBy.map((mentioned) => ({ personId: mentioned, count: 1 })),
          )
    let reachable: () => Reader[]
    let overseers: Set<string>
    try {
      // Asked once per delete, so a role changed while a socket was open is the current one.
      const [audience, overseerIds] = await Promise.all([
        this.audience(row.church_id, row.channel_id),
        this.env.CHURCH_DIRECTORY.getByName(row.church_id).overseers(row.church_id, holders),
      ])
      reachable = audience
      overseers = new Set(overseerIds)
    } catch (error) {
      console.error(`Sending a deletion in ${row.channel_id} of ${row.church_id} failed`, error)
      return
    } finally {
      await lowered
    }
    const markedForAuthor = withClientId(marked, row.client_id)
    for (const { socket, holder } of reachable()) {
      send(
        socket,
        overseers.has(holder.personId)
          ? {
              type: 'updated',
              message: holder.personId === row.author_id ? markedForAuthor : marked,
            }
          : { type: 'removed', messageId: row.id },
      )
    }
  }

  /**
   * Closes every socket a person holds on this channel, once they may no longer open it. For a
   * person whose sessions ended and who may still open it, `ended` names the channel, and the
   * sockets they opened with a session that is live, as after a new sign-in, stay.
   */
  async evict(personId: string, ended?: { churchId: string; channelId: string }): Promise<void> {
    const held = () =>
      this.ctx
        .getWebSockets()
        .map((socket) => ({ socket, holder: socket.deserializeAttachment() as SocketHolder }))
        .filter(({ holder }) => holder.personId === personId)
    const asked = held()
    const opener =
      ended === undefined
        ? undefined
        : (
            await this.openers(
              ended.churchId,
              ended.channelId,
              asked.map(({ holder }) => holder),
            )
          ).get(personId)
    for (const { socket, holder } of asked) {
      if (opener !== undefined && holder.sessionHash !== undefined && !hasEnded(holder, opener)) {
        continue
      }
      closeLost(socket)
    }
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const frame = readClientFrame(data)
    const handled = this.sending.then(() => {
      if (frame?.type === 'react' || frame?.type === 'unreact')
        return this.handleReaction(ws, frame)
      return this.handleSend(ws, frame)
    })
    this.sending = handled.catch(() => {})
    return handled
  }

  /**
   * Adds or takes off the holder's reaction, then sends the message's whole set to everyone. Anyone
   * who may open the channel as a member reacts, in announcements too, where only some may post. An
   * admin who reads it only by oversight may not: oversight is read only. The directory is asked on
   * every reaction, so a role change takes effect on the next one, and before the message is looked
   * for, so a holder who lost the channel is not told whether it is there. A message deleted while
   * its set is about to go out has none sent: the delete sent it to the admins who still see it.
   */
  private async handleReaction(ws: WebSocket, frame: ReactionFrame): Promise<void> {
    const holder = ws.deserializeAttachment() as SocketHolder
    if (!isSingleEmoji(frame.emoji)) {
      send(ws, { type: 'error', reason: 'A reaction is a single emoji.' })
      return
    }
    let post: PostAccess
    try {
      post = await this.env.CHURCH_DIRECTORY.getByName(holder.churchId).postAccess(
        identityOf(holder),
        holder.channelId,
      )
    } catch (error) {
      console.error(
        `Checking a reaction in ${holder.channelId} of ${holder.churchId} failed`,
        error,
      )
      send(ws, { type: 'error', reason: 'The reaction was not saved. Try again.' })
      return
    }
    if (post.access === 'overseeing') {
      send(ws, {
        type: 'error',
        reason: 'You read this channel as an admin. Only its members react here.',
      })
      return
    }
    if (post.access === 'denied') {
      send(ws, { type: 'error', reason: 'You can no longer react in this channel.' })
      closeLost(ws)
      return
    }
    const sql = this.ctx.storage.sql
    const shown = sql
      .exec(
        `SELECT 1 FROM messages
         WHERE church_id = ? AND channel_id = ? AND id = ? AND deleted_at IS NULL`,
        holder.churchId,
        holder.channelId,
        frame.messageId,
      )
      .toArray()
    if (shown.length === 0) {
      send(ws, { type: 'error', reason: 'That message is not in this channel.' })
      return
    }
    if (frame.type === 'react') {
      sql.exec(
        `INSERT OR IGNORE INTO reactions
           (church_id, channel_id, message_id, person_id, emoji, reacted_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        holder.churchId,
        holder.channelId,
        frame.messageId,
        holder.personId,
        frame.emoji,
        new Date().toISOString(),
      )
    } else {
      sql.exec(
        'DELETE FROM reactions WHERE message_id = ? AND person_id = ? AND emoji = ?',
        frame.messageId,
        holder.personId,
        frame.emoji,
      )
    }
    let reachable: () => Reader[]
    try {
      reachable = await this.audience(holder.churchId, holder.channelId)
    } catch (error) {
      console.error(`Sending a reaction in ${holder.channelId} of ${holder.churchId} failed`, error)
      return
    }
    if (this.liveRow(holder.churchId, holder.channelId, frame.messageId) === null) return
    const reactions = this.reactionsByMessage(
      holder.churchId,
      holder.channelId,
      frame.messageId,
    ).get(frame.messageId)
    for (const { socket } of reachable()) {
      send(socket, { type: 'reactions', messageId: frame.messageId, reactions: reactions ?? [] })
    }
  }

  /**
   * Every message's reactions in a channel, or only one message's, by message ID. A message with
   * none is left out.
   */
  private reactionsByMessage(
    churchId: string,
    channelId: string,
    messageId?: string,
  ): Map<string, Reaction[]> {
    const rows = this.ctx.storage.sql
      .exec<{ message_id: string; person_id: string; emoji: string }>(
        `SELECT message_id, person_id, emoji FROM reactions
         WHERE church_id = ? AND channel_id = ? ${messageId === undefined ? '' : 'AND message_id = ?'}
         ORDER BY seq`,
        churchId,
        channelId,
        ...(messageId === undefined ? [] : [messageId]),
      )
      .toArray()
    const byMessage = new Map<string, Reaction[]>()
    for (const row of rows) {
      const reactions = byMessage.get(row.message_id) ?? []
      byMessage.set(row.message_id, reactions)
      const reaction = reactions.find(({ emoji }) => emoji === row.emoji)
      if (reaction === undefined) reactions.push({ emoji: row.emoji, personIds: [row.person_id] })
      else reaction.personIds.push(row.person_id)
    }
    return byMessage
  }

  /**
   * Stores and broadcasts one send, once the church directory says its holder may post here, then
   * hands it to the alerts. The directory is asked on every send, so a role change takes effect on
   * the next message, and it keeps only the @mentions the channel's members can receive. A send
   * that asks to be a team announcement or urgent, and may not be, is refused whole, and so is a
   * text longer than `MAX_MESSAGE_LENGTH`, before the directory is asked.
   *
   * A send whose client ID its holder already used here is not posted again, so its @mentions are
   * not counted twice: the holder's socket gets the stored message again, or a `removed` frame when
   * it has been deleted since. A send that fails, as when the church directory cannot be reached,
   * is logged without its text, and its sender is told it was not sent. It is not tried again here,
   * since the directory's post check also counts the @mentions: the sender sends it again.
   */
  private async handleSend(ws: WebSocket, frame: ClientFrameRead): Promise<void> {
    const holder = ws.deserializeAttachment() as SocketHolder
    if (frame?.type !== 'send') {
      send(ws, { type: 'error', reason: 'A message needs a non-empty text body.' })
      return
    }
    const answer = (reason: string) =>
      send(
        ws,
        frame.clientId === null
          ? { type: 'error', reason }
          : { type: 'error', reason, clientId: frame.clientId },
      )
    if (frame.clientId !== null) {
      if (this.sentBefore(holder, frame.clientId) !== null) {
        // The stored copy carries its pins and reactions since, so it goes only to a socket that
        // may still read the channel, as every other frame does.
        let reachable: () => Reader[]
        try {
          reachable = await this.audience(holder.churchId, holder.channelId)
        } catch (error) {
          console.error(`A send in ${holder.channelId} of ${holder.churchId} failed`, error)
          answer('The message was not sent. Try again.')
          return
        }
        if (!reachable().some((reader) => reader.socket === ws)) return
        // Read after the wait, since it may have been deleted during it. The row itself is kept.
        const sent = this.sentBefore(holder, frame.clientId)
        if (sent === null) return
        send(
          ws,
          sent.deleted_at === null
            ? { type: 'message', message: this.ownCopy(sent) }
            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
        )
        return
      }
    }
    // Before the post gate, which counts the @mentions of a message it lets through. After the
    // repeated send, so a longer message stored before the limit is still answered as stored.
    if (frame.body.length > MAX_MESSAGE_LENGTH) {
      answer(TOO_LONG)
      return
    }
    let posted: Awaited<ReturnType<Channel['post']>>
    try {
      posted = await this.post(holder, {
        body: frame.body,
        mentions: frame.mentions,
        image: null,
        flags: { teamAnnouncement: frame.teamAnnouncement, urgent: frame.urgent },
        clientId: frame.clientId,
      })
    } catch (error) {
      console.error(`A send in ${holder.channelId} of ${holder.churchId} failed`, error)
      answer('The message was not sent. Try again.')
      return
    }
    if (posted.access !== 'granted') answer(POST_REFUSALS[posted.access])
    // They may not open the channel any more, or their session has ended.
    if (posted.access === 'denied') closeLost(ws)
  }

  /** The message its holder already sent here with this client ID, deleted or not, or null. */
  private sentBefore(holder: SocketHolder, clientId: string): MessageRow | null {
    return (
      this.ctx.storage.sql
        .exec<MessageRow>(
          `SELECT ${MESSAGE_COLUMNS} FROM messages
           WHERE church_id = ? AND channel_id = ? AND author_id = ? AND client_id = ?`,
          holder.churchId,
          holder.channelId,
          holder.personId,
          clientId,
        )
        .toArray()[0] ?? null
    )
  }

  /** A stored message as its author receives it: as it now stands, with its client ID. */
  private ownCopy(row: MessageRow): Message {
    return withClientId(this.asItStands(row), row.client_id)
  }

  /**
   * Posts a message with an image the Worker has already checked and stored in R2, in turn with the
   * channel's text sends. The body is its caption, and may be empty. The post gate is asked again
   * here, as for a send, so a role changed or a session ended since the Worker's check counts.
   */
  postImage(
    holder: SocketHolder,
    caption: string,
    image: MessageImage,
    flags: PostFlags,
  ): Promise<{ access: 'granted'; message: Message } | { access: PostRefusal }> {
    const posted = this.sending.then(() =>
      this.post(holder, {
        body: caption.trim() === '' ? '' : caption,
        mentions: [],
        image,
        flags,
        clientId: null,
      }),
    )
    this.sending = posted.then(
      () => {},
      () => {},
    )
    return posted
  }

  /**
   * The one way a message is posted, a text send's and an image's alike: once the church directory
   * says its holder may post here, it is stored, broadcast to every socket, and handed to the
   * alerts. The directory is asked on every post, so a role change takes effect on the next
   * message, and it keeps only the @mentions the channel's members can receive. Its answer has the
   * author's photo, which goes with the broadcast: every reader of it may read the channel's
   * history, which carries the same photo. The client ID, when the send had one, is stored with it
   * and goes on its author's copies only.
   */
  private async post(
    holder: SocketHolder,
    content: {
      body: string
      mentions: unknown
      image: MessageImage | null
      flags: PostFlags
      clientId: string | null
    },
  ): Promise<{ access: 'granted'; message: Message } | { access: PostRefusal }> {
    // Asked before the post gate, which counts the @mentions, so a directory that cannot answer
    // fails the send before anything is counted or stored.
    const reachable = await this.audience(holder.churchId, holder.channelId)
    const post = await this.env.CHURCH_DIRECTORY.getByName(holder.churchId).postAccess(
      identityOf(holder),
      holder.channelId,
      content.mentions,
      content.flags,
    )
    if (post.access !== 'granted') return { access: post.access }
    // Nothing is awaited from here until the message is stored, so an image cannot be given up on
    // in between.
    if (content.image !== null && this.abandonedImages.delete(content.image.id)) {
      throw new Error(`Image ${content.image.id} was given up on before it was posted`)
    }

    const message: Message = {
      id: crypto.randomUUID(),
      churchId: holder.churchId,
      channelId: holder.channelId,
      authorId: holder.personId,
      body: content.body,
      sentAt: new Date().toISOString(),
      mentions: post.mentions,
      image: content.image,
      reactions: [],
    }
    if (post.teamAnnouncement) message.teamAnnouncement = true
    if (post.urgent) message.urgent = true
    // Stored before it is broadcast, so a member who sees it live also finds it in history.
    this.ctx.storage.sql.exec(
      `INSERT INTO messages
         (id, church_id, channel_id, author_id, body, sent_at, mentions, image_id, image_type,
          team_announcement, urgent, client_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      message.id,
      message.churchId,
      message.channelId,
      message.authorId,
      message.body,
      message.sentAt,
      JSON.stringify(message.mentions),
      message.image?.id ?? null,
      message.image?.contentType ?? null,
      post.teamAnnouncement ? 1 : 0,
      post.urgent ? 1 : 0,
      content.clientId,
    )

    const authorsCopy = withClientId(message, content.clientId)
    for (const { socket, holder: reader } of reachable()) {
      send(socket, {
        type: 'message',
        message: reader.personId === message.authorId ? authorsCopy : message,
        ...(post.avatar ? { authorAvatar: post.avatar } : {}),
      })
    }

    // A pending fetch keeps this object running, so the pushes need no waitUntil.
    this.alerting = this.alerting
      .then(() => this.alert(message))
      .catch((error: unknown) => {
        console.error(`Alerting for message ${message.id} failed`, error)
      })
    return { access: 'granted', message }
  }

  /**
   * The type of an image posted on a message of this channel, or null when no message here has
   * it. A deleted message's image is null too, unless the reader sees deleted messages.
   */
  image(
    churchId: string,
    channelId: string,
    imageId: string,
    { withDeleted = false }: { withDeleted?: boolean } = {},
  ): { contentType: string } | null {
    const row = this.ctx.storage.sql
      .exec<{ image_type: string }>(
        `SELECT image_type FROM messages
         WHERE church_id = ? AND channel_id = ? AND image_id = ? AND image_type IS NOT NULL
           ${withDeleted ? '' : 'AND deleted_at IS NULL'}`,
        churchId,
        channelId,
        imageId,
      )
      .toArray()[0]
    return row === undefined ? null : { contentType: row.image_type }
  }

  /**
   * Gives up on an image whose post failed as the Worker sees it. Answers false when a message here
   * has the image, deleted or not. Otherwise no message ever will, since a post of it that is still
   * running is refused before it is stored, and the answer is true: its file may be deleted.
   */
  abandonImage(churchId: string, channelId: string, imageId: string): boolean {
    if (this.image(churchId, channelId, imageId, { withDeleted: true }) !== null) return false
    this.abandonedImages.add(imageId)
    return true
  }

  /**
   * Sends the pushes the church directory's alert decision answers for one stored message. A
   * message deleted or removed before its pushes leave, while it waits in the queue or while the
   * directory or the registry answers, is not pushed. One deleted while it waits is not handed to
   * the directory either. One deleted while Expo answers is in no later request, and a request
   * already sent is not taken back.
   */
  private async alert(message: Message): Promise<void> {
    const live = () => this.liveRow(message.churchId, message.channelId, message.id) !== null
    if (!live()) return
    const targets = await this.env.CHURCH_DIRECTORY.getByName(message.churchId).alertTargets(
      message.churchId,
      message.channelId,
      {
        authorId: message.authorId,
        mentions: message.mentions,
        teamAnnouncement: message.teamAnnouncement === true,
        urgent: message.urgent === true,
      },
    )
    await sendPushes(
      this.env,
      message.churchId,
      pushMessages(message, targets, targets.pushes),
      live,
    )
  }
}

/** Exactly one emoji, such as 👍, 👍🏽, 🇬🇭 or 👨‍👩‍👧: never text, and never two. */
const SINGLE_EMOJI = /^\p{RGI_Emoji}$/v

function isSingleEmoji(text: string): boolean {
  return SINGLE_EMOJI.test(text)
}

/** Why the post gate refused a post. */
export type PostRefusal = Exclude<PostAccess['access'], 'granted'>

/** The error frame each refused post gets. */
const POST_REFUSALS: Record<PostRefusal, string> = {
  'read-only': 'Only admins and chat admins post in this channel.',
  overseeing: 'You read this channel as an admin. Only its members post here.',
  denied: 'You can no longer post in this channel.',
  'not-team-leader': "Only this team's leaders post team announcements here.",
  'not-urgent-sender': 'Only admins and chat admins mark a message urgent.',
}

/** The error frame a text over the limit gets. An installed app shows it word for word. */
const TOO_LONG = `The message was not sent. It is longer than ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters.`

/** A well-formed `react` or `unreact` frame. */
interface ReactionFrame {
  type: 'react' | 'unreact'
  messageId: string
  emoji: string
}

/** A well-formed client frame, as read, or null for anything else. */
type ClientFrameRead =
  | {
      type: 'send'
      body: string
      mentions: unknown
      teamAnnouncement: boolean
      urgent: boolean
      clientId: string | null
    }
  | ReactionFrame
  | null

/**
 * The shape of a send's client ID: 8 to 64 letters, digits, hyphens and underscores, such as the
 * UUID the app makes. It is untrusted input: it is matched only against its own sender's messages
 * in this channel.
 */
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/

/**
 * A well-formed `send`, `react` or `unreact` frame, or null for anything else. A send's mentions
 * are left for the church directory to check. Only `true` asks for a team announcement or an
 * urgent message; any other value is a plain send. A send may leave out its client ID, as an app
 * from before client IDs does, but one that sends an ID of another shape is not well formed.
 */
function readClientFrame(data: string | ArrayBuffer): ClientFrameRead {
  if (typeof data !== 'string') return null
  let frame: unknown
  try {
    frame = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof frame !== 'object' || frame === null) return null
  const { type, body, mentions, messageId, emoji, teamAnnouncement, urgent, clientId } =
    frame as Record<string, unknown>
  if (type === 'send') {
    if (typeof body !== 'string' || body.trim() === '') return null
    if (clientId !== undefined && (typeof clientId !== 'string' || !CLIENT_ID.test(clientId))) {
      return null
    }
    return {
      type,
      body,
      mentions: mentions ?? [],
      teamAnnouncement: teamAnnouncement === true,
      urgent: urgent === true,
      clientId: clientId ?? null,
    }
  }
  if (type === 'react' || type === 'unreact') {
    if (typeof messageId !== 'string' || typeof emoji !== 'string') return null
    return { type, messageId, emoji }
  }
  return null
}

/** An open socket the church directory lets a frame reach, with who holds it. */
interface Reader {
  socket: WebSocket
  holder: SocketHolder
}

/** Closes a socket whose holder may no longer open the channel. */
function closeLost(socket: WebSocket): void {
  closeWith(socket, NO_LONGER_A_MEMBER, 'No longer a member')
}

function closeToOpenAgain(socket: WebSocket): void {
  closeWith(socket, OPEN_AGAIN, 'Open the channel again')
}

function closeWith(socket: WebSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason)
  } catch {
    // Already closed.
  }
}

function send(ws: WebSocket, frame: ServerFrame): void {
  sendText(ws, JSON.stringify(frame))
}

function sendText(ws: WebSocket, text: string): void {
  try {
    ws.send(text)
  } catch {
    // The socket closed before this send, as between getWebSockets() and it; it gets nothing more.
  }
}

/** Who pinned a message, and when. */
type Pin = NonNullable<Message['pinned']>

function toMessage(row: MessageRow, reactions: Reaction[], pin?: Pin): Message {
  const message: Message = {
    id: row.id,
    churchId: row.church_id,
    channelId: row.channel_id,
    authorId: row.author_id,
    body: row.body,
    sentAt: row.sent_at,
    mentions: JSON.parse(row.mentions) as string[],
    image:
      row.image_id !== null && row.image_type !== null
        ? { id: row.image_id, contentType: row.image_type }
        : null,
    reactions,
  }
  if (row.deleted_at !== null && row.deleted_by !== null) {
    message.deleted = { at: row.deleted_at, by: row.deleted_by }
  }
  if (row.team_announcement === 1) message.teamAnnouncement = true
  if (row.urgent === 1) message.urgent = true
  if (pin !== undefined) message.pinned = pin
  return message
}

/** A message with its author's client ID on it, when the send had one. */
function withClientId(message: Message, clientId: string | null): Message {
  return clientId === null ? message : { ...message, clientId }
}

/** How the channel list previews a stored image: `gif` for `image/gif`, `photo` for any other. */
function imageKind(id: string | null, type: string | null): LastMessage['image'] {
  if (id === null || type === null) return null
  return type === 'image/gif' ? 'gif' : 'photo'
}
