import type { Message } from '@phon/api-types'
import type { InterruptionLevel } from './alerts.ts'
import { REGISTRY_NAME } from './registry-name.ts'

/** Expo's push service. Every push Phon sends goes here. */
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

/** The most messages Expo takes in one request. */
const EXPO_BATCH_LIMIT = 100

/** The longest a push body's message text may be before it is cut, in UTF-16 units. */
const MAX_PUSH_TEXT = 180

/** The Android notification channel the app creates for message alerts. */
const ANDROID_MESSAGES_CHANNEL = 'messages'

/**
 * The Android notification channel the app creates for urgent messages, at the highest importance,
 * which the person may let through Do Not Disturb. Report alerts use it too.
 */
const ANDROID_URGENT_CHANNEL = 'urgent'

/**
 * One device to push to, with its person's unread mention total across every channel, which the
 * push carries as the app icon's badge.
 */
export interface BadgedDevice {
  token: string
  badge: number
}

/** One device to alert for a message, as the alert decision answered for its person. */
export type PushTarget = BadgedDevice & { interruptionLevel: InterruptionLevel }

/** Who and where a message came from, named for the push's title and body. */
export interface PushContext {
  channelName: string
  authorName: string
}

/** What a channel message's push carries for the app: the message it is for. */
interface MessagePushData {
  channelId: string
  messageId: string
}

/** What a birthdate request's push carries for the app: the person who entered the birthdate. */
interface BirthdateRequestPushData {
  birthdateRequestFor: string
}

/** What a new admin's push carries for the app: the person who became an admin. */
interface NewAdminPushData {
  type: 'new-admin'
  personId: string
}

/** What a report's push carries for the app: the report, and the message it is about. */
interface ReportPushData {
  type: 'report'
  reportId: string
  channelId: string
  messageId: string
}

/**
 * One message in Expo's push request format, carrying a message's data unless it says otherwise.
 * `badge` is the recipient's unread mention total, the number iOS shows on the app icon; zero
 * clears it.
 */
export interface ExpoPushMessage<Data extends object = MessagePushData> {
  to: string
  title: string
  body: string
  data: Data
  sound: 'default'
  priority: 'high'
  interruptionLevel: InterruptionLevel
  channelId: string
  badge: number
}

/**
 * One Expo push message per device: `#<channel>` as the title, `<author>: <text>` as the body. An
 * image with no caption reads `<author> posted an image`. An urgent message is titled
 * `Urgent in #<channel>` and a team announcement `Team announcement in #<channel>`. A long text is
 * cut (`cutText`).
 */
export function pushMessages(
  message: Message,
  context: PushContext,
  targets: PushTarget[],
): ExpoPushMessage[] {
  const text = cutText(message.body)
  const body =
    message.image !== null && message.body === ''
      ? `${context.authorName} posted an image`
      : `${context.authorName}: ${text}`
  const title =
    message.urgent === true
      ? `Urgent in #${context.channelName}`
      : message.teamAnnouncement === true
        ? `Team announcement in #${context.channelName}`
        : `#${context.channelName}`
  const data = { channelId: message.channelId, messageId: message.id }
  return targets.map((target) => pushTo(target, target.interruptionLevel, { title, body, data }))
}

/**
 * A message's text for a push: whole when it fits in `MAX_PUSH_TEXT`, and otherwise cut there with
 * an ellipsis, or before the character the limit falls inside. A character is what a reader sees as
 * one, so an emoji joined from several code points is kept whole or left out.
 */
function cutText(text: string): string {
  if (text.length <= MAX_PUSH_TEXT) return text
  const cutOff = new Intl.Segmenter().segment(text).containing(MAX_PUSH_TEXT)
  return `${text.slice(0, cutOff?.index)}…`
}

/**
 * One device's Expo push message at an interruption level. A Time Sensitive push goes to the
 * Android urgent channel, and every other to the messages channel.
 */
function pushTo<Data extends object>(
  device: BadgedDevice,
  interruptionLevel: InterruptionLevel,
  { title, body, data }: { title: string; body: string; data: Data },
): ExpoPushMessage<Data> {
  return {
    to: device.token,
    title,
    body,
    data,
    sound: 'default',
    priority: 'high',
    interruptionLevel,
    channelId:
      interruptionLevel === 'time-sensitive' ? ANDROID_URGENT_CHANNEL : ANDROID_MESSAGES_CHANNEL,
    badge: device.badge,
  }
}

/**
 * One Expo push message per device of an admin or team leader, telling them a person entered an
 * 18+ birthdate that an admin approves in Phon. It is not a channel message, so it alerts as an
 * ordinary message alert does. `birthdateEntry` leaves out anyone inside their quiet hours.
 */
export function birthdateRequestPushes(
  name: string,
  personId: string,
  devices: BadgedDevice[],
): ExpoPushMessage<BirthdateRequestPushData>[] {
  return devices.map((device) =>
    pushTo(device, 'active', {
      title: 'Birthdate to approve',
      body: `${name} entered a birthdate that makes them 18 or older. An admin approves it in Phon.`,
      data: { birthdateRequestFor: personId },
    }),
  )
}

/**
 * One Expo push message per device of a moderator, telling them a message in a channel was
 * reported. It names neither the reporter nor the author and carries no text, so a lock screen
 * never shows who reported whom. A report can be about someone's safety, so it alerts as an urgent
 * message does, and neither quiet hours nor a channel's alert level holds it.
 */
export function reportPushMessages(
  channelName: string,
  report: { reportId: string; channelId: string; messageId: string },
  devices: BadgedDevice[],
): ExpoPushMessage<ReportPushData>[] {
  return devices.map((device) =>
    pushTo(device, 'time-sensitive', {
      title: 'Message reported',
      body: `A message in #${channelName} was reported.`,
      data: {
        type: 'report',
        reportId: report.reportId,
        channelId: report.channelId,
        messageId: report.messageId,
      },
    }),
  )
}

/**
 * One Expo push message per device of an admin from before, telling them a Planning Center
 * administrator connected the church and so became an admin beside them. It names the new admin,
 * so every admin can see who can now read the church's chats. It is not a channel message, so it
 * alerts as an ordinary message alert does.
 */
export function newAdminPushes(
  name: string,
  personId: string,
  devices: BadgedDevice[],
): ExpoPushMessage<NewAdminPushData>[] {
  return devices.map((device) =>
    pushTo(device, 'active', {
      title: 'New admin',
      body: `${name} is now an admin. They connected your church to Phon as a Planning Center administrator.`,
      data: { type: 'new-admin', personId },
    }),
  )
}

/**
 * Sends a church's pushes to Expo, only to the devices the registry lists for that church: a row a
 * church still holds for a device that moved on reaches no one. When the registry cannot answer,
 * nothing is sent and the failure is logged, which keeps message text in its church. `stillDue` is
 * asked right before each request to Expo, and nothing more is sent once it says no, as for a
 * message deleted by then.
 */
export async function sendPushes(
  env: Env,
  churchId: string,
  messages: ExpoPushMessage<object>[],
  stillDue: () => boolean = () => true,
): Promise<void> {
  if (messages.length === 0) return
  let owned: Set<string>
  try {
    const tokens = [...new Set(messages.map((message) => message.to))]
    owned = new Set(await env.CHURCH_REGISTRY.getByName(REGISTRY_NAME).ownedBy(churchId, tokens))
  } catch (error) {
    console.error(`Reading ${churchId}'s devices from the registry failed; no push sent`, error)
    return
  }
  await sendToExpo(
    churchId,
    messages.filter((message) => owned.has(message.to)),
    stillDue,
  )
}

/**
 * Sends a church's pushes to Expo, at most 100 to a request. A request that fails on the network, a
 * refused one, or a ticket Expo answers with an error is logged and dropped, and the next request
 * still goes out: no retry and no receipts yet.
 *
 * Expo refuses a whole request whose tokens belong to more than one Expo project
 * (`PUSH_TOO_MANY_EXPERIENCE_IDS`), and its `details` map each project to its tokens from the
 * request. A token of another app registered by anyone in a church would then stop every push in its
 * batch, so the batch is sent again as one request per project, and the tokens `details` leaves out
 * as one more. Those requests are not split again. The log names counts only, never a token.
 */
async function sendToExpo(
  churchId: string,
  messages: ExpoPushMessage<object>[],
  stillDue: () => boolean,
): Promise<void> {
  for (let start = 0; start < messages.length; start += EXPO_BATCH_LIMIT) {
    if (!stillDue()) return
    const batch = messages.slice(start, start + EXPO_BATCH_LIMIT)
    const refusal = await postToExpo(churchId, batch)
    if (refusal === null) continue
    const groups = projectGroups(batch, refusal)
    if (groups === null) {
      console.error(`Expo push refused ${batch.length} messages with ${refusal.status}`)
      continue
    }
    console.error(
      `Expo push refused ${batch.length} messages for holding tokens of ${groups.length} Expo projects; sending each apart`,
    )
    for (const group of groups) {
      if (!stillDue()) return
      const again = await postToExpo(churchId, group)
      if (again !== null) {
        console.error(`Expo push refused ${group.length} messages with ${again.status}`)
      }
    }
  }
}

/** What Expo answered a request it refused whole. */
interface ExpoRefusal {
  status: number
  errors: Array<{ code?: unknown; details?: unknown } | null>
}

/**
 * Posts one request to Expo and logs each ticket it answers with an error, by Expo's error code
 * alone: a ticket's message can hold the push token. A request that fails on the network is logged
 * by its error's name alone, for the same reason. Answers what Expo said when it refused the
 * request whole, and `null` otherwise. An entry that is null is passed over.
 */
async function postToExpo(
  churchId: string,
  batch: ExpoPushMessage<object>[],
): Promise<ExpoRefusal | null> {
  let response: Response
  try {
    response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(batch),
    })
  } catch (error) {
    const kind = error instanceof Error && /^\w+$/.test(error.name) ? error.name : 'unknown error'
    console.error(`Sending ${batch.length} of ${churchId}'s pushes to Expo failed (${kind})`)
    return null
  }
  const answer = (await response.json().catch(() => null)) as {
    data?: Array<{ status?: string; details?: { error?: unknown } | null } | null>
    errors?: unknown
  } | null
  if (!response.ok) {
    return { status: response.status, errors: Array.isArray(answer?.errors) ? answer.errors : [] }
  }
  for (const ticket of Array.isArray(answer?.data) ? answer.data : []) {
    if (ticket?.status === 'error') {
      console.error(`Expo push ticket error: ${errorCode(ticket.details?.error)}`)
    }
  }
  return null
}

/** Expo's error code for a ticket, such as `DeviceNotRegistered`, when it is a plain word. */
function errorCode(code: unknown): string {
  return typeof code === 'string' && /^\w+$/.test(code) ? code : 'no error code'
}

/**
 * The batch's messages grouped by Expo project, when Expo refused it for mixing projects: one group
 * per project its `details` name, in the batch's order, then one of the messages it names under no
 * project. `null` for any other refusal, or `details` not shaped as Expo documents them.
 */
function projectGroups(
  batch: ExpoPushMessage<object>[],
  refusal: ExpoRefusal,
): ExpoPushMessage<object>[][] | null {
  const mixed = refusal.errors.find((error) => error?.code === 'PUSH_TOO_MANY_EXPERIENCE_IDS')
  const details = mixed?.details
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return null
  const projectOf = new Map<string, string>()
  for (const [project, tokens] of Object.entries(details)) {
    if (!Array.isArray(tokens)) return null
    for (const token of tokens) {
      if (typeof token === 'string' && !projectOf.has(token)) projectOf.set(token, project)
    }
  }
  const groups = new Map<string | null, ExpoPushMessage<object>[]>()
  for (const message of batch) {
    const project = projectOf.get(message.to) ?? null
    const group = groups.get(project) ?? []
    group.push(message)
    groups.set(project, group)
  }
  const unnamed = groups.get(null)
  groups.delete(null)
  const split = [...groups.values()]
  if (unnamed !== undefined) split.push(unnamed)
  return split.length > 1 ? split : null
}
