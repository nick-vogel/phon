import type { ClosedReport, ClosedReportList, Report, ReportList } from '@phon/api-types'
import { channelObjectName } from './channel.ts'
import { reportPushMessages, sendPushes } from './expo-push.ts'
import { forbidden, noContent, notFound } from './http.ts'
import type { Identity } from './identity.ts'

/**
 * The moderation routes: a moderator removes and pins messages, anyone who may open a channel
 * reports a message in it, and a moderator reads and closes the open reports. The Worker only dispatches here,
 * once it has authenticated the caller and checked the method, so no request that reads nothing
 * leaves an oversight row.
 *
 * A channel the caller may not open answers 404, the same as a message that is not there, never
 * 403: a 403 would confirm that a private channel exists. A caller who may open the channel but
 * does not moderate gets 403.
 */

/** `POST /channels/:channelId/messages/:messageId/remove`: a moderator removes a message. */
export async function removeMessage(
  env: Env,
  identity: Identity,
  channelId: string,
  messageId: string,
): Promise<Response> {
  const access = await env.CHURCH_DIRECTORY.getByName(identity.churchId).moderationAccess(
    identity,
    channelId,
  )
  if (access !== 'granted') return refusedModeration(access)
  const removed = await env.CHANNEL.getByName(
    channelObjectName(identity.churchId, channelId),
  ).removeMessage(identity.churchId, channelId, messageId, identity.personId)
  return removed === 'removed' ? noContent() : notFound()
}

/**
 * `PUT` (pin) and `DELETE` (unpin) `/channels/:channelId/messages/:messageId/pin`: a moderator
 * pins or unpins a message. Both are idempotent.
 */
export async function setPin(
  env: Env,
  identity: Identity,
  channelId: string,
  messageId: string,
  pinned: boolean,
): Promise<Response> {
  const access = await env.CHURCH_DIRECTORY.getByName(identity.churchId).moderationAccess(
    identity,
    channelId,
  )
  if (access !== 'granted') return refusedModeration(access)
  const channel = env.CHANNEL.getByName(channelObjectName(identity.churchId, channelId))
  const set = pinned
    ? await channel.pin(identity.churchId, channelId, messageId, identity.personId)
    : await channel.unpin(identity.churchId, channelId, messageId)
  return set === 'done' ? noContent() : notFound()
}

/**
 * `POST /channels/:channelId/messages/:messageId/reports`: a person reports a message in a channel
 * they may open, and every admin and chat admin who may open it is pushed. The pushes are sent
 * before the answer, and a failed push is logged and dropped: the report is already stored.
 */
export async function reportMessage(
  env: Env,
  identity: Identity,
  channelId: string,
  messageId: string,
): Promise<Response> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  if ((await directory.channelAccess(identity, channelId)) !== 'granted') return notFound()
  const message = await env.CHANNEL.getByName(
    channelObjectName(identity.churchId, channelId),
  ).message(identity.churchId, channelId, messageId)
  if (message === null) return notFound()
  const filed = await directory.fileReport(identity, channelId, {
    messageId,
    authorId: message.authorId,
  })
  if (typeof filed === 'string') return notFound()
  try {
    await sendPushes(
      env,
      identity.churchId,
      reportPushMessages(
        filed.channelName,
        { reportId: filed.reportId, channelId, messageId },
        filed.devices,
      ),
    )
  } catch (error) {
    console.error(`Alerting about report ${filed.reportId} failed`, error)
  }
  return noContent()
}

/**
 * `GET /reports`: the open reports a moderator may see, newest first, each with the reported
 * message as they may see it now. An admin sees one deleted since, marked; a chat admin gets null.
 * Each reported channel is opened through `openChannel` before its messages are read, so an admin
 * reading reports from a private channel they are not in leaves an oversight record.
 */
export async function listReports(env: Env, identity: Identity): Promise<Response> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  const open = await directory.openReports(identity)
  if (open === 'forbidden') return forbidden()
  if (typeof open === 'string') return notFound()

  const messages = await reportedMessages(env, identity, open)
  const reports: Report[] = open.reports.map(({ messageId, ...report }) => ({
    ...report,
    message: messages.get(report.channelId)?.[messageId] ?? null,
  }))
  return Response.json({ reports } satisfies ReportList)
}

/**
 * `GET /reports/closed`: every closed report an admin may see, newest closed first, with who closed
 * it and the message as they may see it now. Each reported channel is opened through `openChannel`
 * first, as the open list does, so a private channel the admin is not in leaves an oversight record.
 */
export async function listClosedReports(env: Env, identity: Identity): Promise<Response> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  const closed = await directory.closedReports(identity)
  if (closed === 'forbidden') return forbidden()
  if (typeof closed === 'string') return notFound()
  const messages = await reportedMessages(env, identity, closed)
  const reports: ClosedReport[] = closed.reports.map(({ messageId, ...report }) => ({
    ...report,
    message: messages.get(report.channelId)?.[messageId] ?? null,
  }))
  return Response.json({ reports } satisfies ClosedReportList)
}

/**
 * The reported messages of a list of reports, by channel and message ID, as the reader may see them
 * now. The channels are read at the same time, each opened through `openChannel` before its messages
 * are read. Every `openChannel` goes through one stub, in the list's order: calls on one stub arrive
 * in the order they were made, so the oversight log keeps that order.
 */
async function reportedMessages(
  env: Env,
  identity: Identity,
  list: { seesDeleted: boolean; reports: Array<{ channelId: string; messageId: string }> },
): Promise<Map<string, Record<string, Report['message']>>> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  const idsByChannel = new Map<string, string[]>()
  for (const report of list.reports) {
    idsByChannel.set(report.channelId, [
      ...(idsByChannel.get(report.channelId) ?? []),
      report.messageId,
    ])
  }
  const messages = new Map<string, Record<string, Report['message']>>()
  await Promise.all(
    [...idsByChannel].map(async ([channelId, messageIds]) => {
      if ((await directory.openChannel(identity, channelId)) === 'denied') return
      messages.set(
        channelId,
        await env.CHANNEL.getByName(channelObjectName(identity.churchId, channelId)).messagesById(
          identity.churchId,
          channelId,
          messageIds,
          { withDeleted: list.seesDeleted },
        ),
      )
    }),
  )
  return messages
}

/**
 * `POST /reports/:reportId/close`: a moderator who may see a report closes it, unless they wrote
 * the reported message (403).
 */
export async function closeReport(
  env: Env,
  identity: Identity,
  reportId: string,
): Promise<Response> {
  const closed = await env.CHURCH_DIRECTORY.getByName(identity.churchId).closeReport(
    identity,
    reportId,
  )
  if (closed === 'closed') return noContent()
  return closed === 'forbidden' ? forbidden() : notFound()
}

/** The status for a moderation gate that refused: 404 when denied, 403 when forbidden. */
function refusedModeration(access: 'forbidden' | 'denied'): Response {
  return access === 'denied' ? notFound() : forbidden()
}
