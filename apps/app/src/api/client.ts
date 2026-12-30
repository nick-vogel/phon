import type {
  AlertLevel,
  BirthdateDecision,
  BirthdateRequest,
  BirthdateRequestList,
  BirthdateStatus,
  ChannelAlerts,
  ChannelHistory,
  ChannelList,
  ChannelPeople,
  ChannelSummary,
  CreateChannelRequest,
  GifSearchResults,
  GroupTypeList,
  ImagePosted,
  Member,
  OversightLog,
  OversightNotice,
  PeopleList,
  PeopleWithoutBirthdate,
  QuietHours,
  QuietHoursSetting,
  ReadMarkerRequest,
  RegisterDeviceRequest,
  ReportList,
  Role,
  SetAlertLevelRequest,
  SetBirthdateRequest,
  SetGroupTypeSyncRequest,
  SetRoleRequest,
  SignInRequest,
  SignOutRequest,
} from '@phon/api-types'
import { fetch as expoFetch } from 'expo/fetch'
import { File } from 'expo-file-system'
import { noteUpdateRequired, serverFetch, serverHeaders } from './app-version'
import { jsonInParts } from './body-parts'
import { apiOrigin } from './config'
import { imagePart } from './image-part'
import {
  authorizationHeader,
  bearerToken,
  churchOf,
  clearSession,
  forgetStoredSession,
  signOutsToFinish,
  subscribeSession,
} from './session'
import {
  MEMBER_LIMIT_MS,
  NOTICE_LIMIT_MS,
  PUSH_TOKEN_LIMIT_MS,
  SIGN_OUT_LIMIT_MS,
  withinLimit,
} from './time-limit'

/**
 * What went wrong with a server call, as the server said it. The app shows it and decides nothing
 * from it: a 401 is "not signed in", a 403 "not allowed", a 404 "not found", a 400 "invalid", a
 * 409 "conflict", a 413 "too large", a 415 "unsupported", a 503 `{ problem: 'turned-off' }` "turned
 * off" (a feature behind a flag the server turned off, phon#49), a 409
 * `{ problem: 'birthdate-changed' }` "birthdate changed" (an approval or a decline of a birthdate
 * the person has changed since), and anything else "unavailable".
 */
export type ServerProblem =
  | 'not-signed-in'
  | 'not-allowed'
  | 'not-found'
  | 'invalid'
  | 'conflict'
  | 'birthdate-changed'
  | 'too-large'
  | 'unsupported'
  | 'turned-off'
  | 'unavailable'

export class ServerError extends Error {
  constructor(
    readonly problem: ServerProblem,
    message: string,
  ) {
    super(message)
    this.name = 'ServerError'
  }
}

/** The problem for each status the server refuses with. */
const REFUSALS: Record<number, ServerProblem> = {
  400: 'invalid',
  403: 'not-allowed',
  404: 'not-found',
  409: 'conflict',
  413: 'too-large',
  415: 'unsupported',
}

/**
 * One authenticated call. A 401 clears the session; any other refusal becomes a `ServerError`.
 * Answers the response, for the caller to read.
 */
async function call(
  path: string,
  init: { method: string; body?: unknown; signal?: AbortSignal },
): Promise<Response> {
  const token = bearerToken()
  let response: Response
  try {
    response = await serverFetch(`${apiOrigin()}${path}`, {
      method: init.method,
      headers:
        init.body === undefined
          ? authorizationHeader()
          : { ...authorizationHeader(), 'Content-Type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      ...(init.signal === undefined ? {} : { signal: init.signal }),
    })
  } catch (error) {
    throw new ServerError('unavailable', `${path} could not be reached: ${String(error)}`)
  }
  if (response.status === 503 && (await problemOf(response)) === 'turned-off') {
    throw new ServerError('turned-off', `${path} is turned off`)
  }
  if (response.status === 409 && (await problemOf(response)) === 'birthdate-changed') {
    throw new ServerError('birthdate-changed', `${path} names a birthdate that has changed`)
  }
  return checked(path, token, response)
}

/** The `problem` of a refusal's JSON body, or null when the body has none. */
async function problemOf(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.clone().json()
    return typeof body === 'object' && body !== null && 'problem' in body ? body.problem : null
  } catch {
    return null
  }
}

/** A response the server answered, once checked: a 401 clears the session as `call` says. */
function checked<R extends { status: number; ok: boolean }>(
  path: string,
  token: string | null,
  response: R,
): R {
  if (response.status === 401) {
    // The server no longer takes this session, so the app shows sign-in again.
    if (token !== null) void clearSession(token)
    throw new ServerError('not-signed-in', `${path} answered 401`)
  }
  const refusal = REFUSALS[response.status]
  if (refusal !== undefined) throw new ServerError(refusal, `${path} answered ${response.status}`)
  if (!response.ok) throw new ServerError('unavailable', `${path} answered ${response.status}`)
  return response
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return (await (await call(path, { method: 'GET', signal })).json()) as T
}

let me: Promise<Member> | null = null

// A new session is a new member, so the cached one goes whenever the session changes.
subscribeSession(() => {
  me = null
})

/** Forgets the loaded member, so the next `getMe()` asks the server again, after a role change. */
export function forgetMe(): void {
  me = null
}

/**
 * The signed-in member, loaded once and kept for the session. Everyone who asks while it loads
 * waits for the same request, so it fails once nothing has arrived for `MEMBER_LIMIT_MS`: an answer
 * that is still coming in is not cut off. A failed load is not kept: the next call asks again.
 */
export function getMe(): Promise<Member> {
  if (me === null) {
    const loading = loadMe()
    me = loading
    loading.catch(() => {
      if (me === loading) me = null
    })
  }
  return me
}

/**
 * The signed-in member as the server has them now. The answer replaces the kept one only once it
 * is here, so a load that fails leaves `getMe()` as it was, and not after a sign-out or a
 * `forgetMe()` in between.
 */
export async function readMeAgain(): Promise<Member> {
  const kept = me
  const loading = loadMe()
  const member = await loading
  if (kept !== null && me === kept) me = loading
  return member
}

function loadMe(): Promise<Member> {
  return withinLimit(MEMBER_LIMIT_MS, async (signal, restart) =>
    jsonInParts<Member>(await call('/me', { method: 'GET', signal }), signal, restart),
  )
}

let channelRequests = 0

/** The channels the server says the signed-in member may open, in the server's order. */
export function getChannels(): Promise<ChannelList> {
  channelRequests += 1
  return get<ChannelList>('/channels')
}

/** How many times the app has asked for the channels, to tell whether an answer is the newest. */
export function channelRequestCount(): number {
  return channelRequests
}

type ChannelsListener = (fresh?: ChannelList) => void

const channelListeners = new Set<ChannelsListener>()

/**
 * Listens for a change to the signed-in member's channels that the app learned of, such as a
 * channel they created or read, so the channel list can load them again, or take the ones
 * handed to it. Answers the unsubscribe.
 */
export function subscribeChannelsChanged(listener: ChannelsListener): () => void {
  channelListeners.add(listener)
  return () => {
    channelListeners.delete(listener)
  }
}

/**
 * Tells the channel list of a change to the signed-in member's channels that the app learned of,
 * such as a channel created here, a read marker the server took, or a channel the server took
 * them out of. `fresh` is the server's newest answer, when the app already has it.
 */
export function channelsChanged(fresh?: ChannelList): void {
  for (const listener of channelListeners) listener(fresh)
}

/** Every person of the church with their role, for an admin. */
export function getPeople(): Promise<PeopleList> {
  return get<PeopleList>('/people')
}

/** Sets a person's role, as an admin. A refusal comes back as a `ServerError`. */
export async function setRole(personId: string, role: Role): Promise<void> {
  await call(`/people/${encodeURIComponent(personId)}/role`, {
    method: 'PUT',
    body: { role } satisfies SetRoleRequest,
  })
  forgetMe()
}

/**
 * Signs a person out on every phone, as an admin: the server ends all their sessions and stops
 * their phones' alerts. A refusal comes back as a `ServerError`.
 */
export async function endSessions(personId: string): Promise<void> {
  await call(`/people/${encodeURIComponent(personId)}/sign-out`, { method: 'POST' })
}

/** The church's Planning Center Group types and whether each one syncs, for an admin. */
export function getGroupTypes(): Promise<GroupTypeList> {
  return get<GroupTypeList>('/group-types')
}

/**
 * Turns a Group type's sync on or off, as an admin. The server applies it at its next roster sync.
 * A refusal comes back as a `ServerError`.
 */
export async function setGroupTypeSync(groupTypeId: string, enabled: boolean): Promise<void> {
  await call(`/group-types/${encodeURIComponent(groupTypeId)}/sync`, {
    method: 'PUT',
    body: { enabled } satisfies SetGroupTypeSyncRequest,
  })
}

/** Creates a channel, and tells the channel list. Answers the new channel as the server made it. */
export async function createChannel(request: CreateChannelRequest): Promise<ChannelSummary> {
  const response = await call('/channels', { method: 'POST', body: request })
  const created = (await response.json()) as ChannelSummary
  channelsChanged()
  return created
}

/** A channel's history, oldest message first. */
export function getHistory(channelId: string): Promise<ChannelHistory> {
  return get<ChannelHistory>(`/channels/${encodeURIComponent(channelId)}/messages`)
}

/**
 * Deletes one of the signed-in person's own messages. Nothing changes on screen here: the channel's
 * socket tells every open screen, this one included, once the server has deleted it.
 */
export async function deleteMessage(channelId: string, messageId: string): Promise<void> {
  await call(messagePath(channelId, messageId), { method: 'DELETE' })
}

/** The path of one message, or of a moderation action on it. */
function messagePath(channelId: string, messageId: string, action?: string): string {
  const path = `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`
  return action === undefined ? path : `${path}/${action}`
}

/**
 * Removes a message, as an admin or chat admin. Nothing changes on screen here: the channel's
 * socket tells every open screen once the server has removed it.
 */
export async function removeMessage(channelId: string, messageId: string): Promise<void> {
  await call(messagePath(channelId, messageId, 'remove'), { method: 'POST' })
}

/**
 * Pins a message, as an admin or chat admin. The channel's socket sends the pinned message to every
 * open screen.
 */
export async function pinMessage(channelId: string, messageId: string): Promise<void> {
  await call(messagePath(channelId, messageId, 'pin'), { method: 'PUT' })
}

/** Unpins a message, as an admin or chat admin. The channel's socket sends it to every screen. */
export async function unpinMessage(channelId: string, messageId: string): Promise<void> {
  await call(messagePath(channelId, messageId, 'pin'), { method: 'DELETE' })
}

/**
 * Reports a message to the church's admins and chat admins. A refusal comes back as a
 * `ServerError`.
 */
export async function reportMessage(channelId: string, messageId: string): Promise<void> {
  await call(messagePath(channelId, messageId, 'reports'), { method: 'POST' })
}

/** The open reports the signed-in admin or chat admin may see, newest first. */
export function getReports(): Promise<ReportList> {
  return get<ReportList>('/reports')
}

/** Closes an open report, as an admin or chat admin. A refusal comes back as a `ServerError`. */
export async function closeReport(reportId: string): Promise<void> {
  await call(`/reports/${encodeURIComponent(reportId)}/close`, { method: 'POST' })
}

/**
 * Posts an image the person picked, with its caption, as one message, marked a team announcement
 * or urgent when asked; the server decides whether either is allowed. Nothing changes on screen
 * here: the message shows when the server's `message` frame for it arrives. The file goes as a
 * `multipart/form-data` part through `expo/fetch`, typed by its bytes rather than its extension.
 */
export async function postImage(
  channelId: string,
  image: { uri: string },
  caption: string,
  { teamAnnouncement, urgent }: { teamAnnouncement: boolean; urgent: boolean },
): Promise<ImagePosted> {
  const path = `/channels/${encodeURIComponent(channelId)}/images`
  const token = bearerToken()
  const form = new FormData()
  form.append('image', await imagePart(new File(image.uri)))
  if (caption !== '') form.append('body', caption)
  if (teamAnnouncement) form.append('teamAnnouncement', 'true')
  if (urgent) form.append('urgent', 'true')
  let response: Awaited<ReturnType<typeof expoFetch>>
  try {
    response = noteUpdateRequired(
      await expoFetch(`${apiOrigin()}${path}`, {
        method: 'POST',
        headers: serverHeaders(),
        body: form,
      }),
    )
  } catch (error) {
    throw new ServerError('unavailable', `${path} could not be reached: ${String(error)}`)
  }
  return (await checked(path, token, response).json()) as ImagePosted
}

/**
 * One page of a GIF search, `page` counted from 1. The server searches KLIPY with its own key and
 * decides what is sent; the app shows the answer.
 */
export function searchGifs(q: string, page: number): Promise<GifSearchResults> {
  return get(`/gifs?q=${encodeURIComponent(q)}&page=${page}`)
}

/**
 * One page of KLIPY's trending GIFs, `page` counted from 1, for a search field that is still empty
 * (phon#130). A server from before it answers 404, a `not-found` `ServerError`.
 */
export function trendingGifs(page: number): Promise<GifSearchResults> {
  return get(`/gifs/trending?page=${page}`)
}

/** The URL of a posted image. It needs the same headers as every call. */
export function imageUrl(channelId: string, imageId: string): string {
  return `${apiOrigin()}/channels/${encodeURIComponent(channelId)}/images/${encodeURIComponent(imageId)}`
}

/** Registers this device's Expo push token for the signed-in person's alerts. */
export async function registerDevice(token: string): Promise<void> {
  await call('/devices', { method: 'POST', body: { token } satisfies RegisterDeviceRequest })
}

/** The signed-in person's alert level for a channel, and the levels the server lets them pick. */
export function getChannelAlerts(channelId: string): Promise<ChannelAlerts> {
  return get<ChannelAlerts>(`/channels/${encodeURIComponent(channelId)}/alerts`)
}

/** Sets the signed-in person's alert level for a channel. A refusal comes back as a `ServerError`. */
export async function setChannelAlertLevel(channelId: string, level: AlertLevel): Promise<void> {
  await call(`/channels/${encodeURIComponent(channelId)}/alerts`, {
    method: 'PUT',
    body: { level } satisfies SetAlertLevelRequest,
  })
}

/**
 * Moves the signed-in person's read marker in a channel to a message they have seen. The server
 * keeps the marker only moving forward. A refusal comes back as a `ServerError`.
 */
export async function markRead(channelId: string, messageId: string): Promise<void> {
  await call(`/channels/${encodeURIComponent(channelId)}/read`, {
    method: 'PUT',
    body: { messageId } satisfies ReadMarkerRequest,
  })
}

/** The people who may be @mentioned in a channel, sorted by name. */
export function getChannelPeople(channelId: string): Promise<ChannelPeople> {
  return get<ChannelPeople>(`/channels/${encodeURIComponent(channelId)}/people`)
}

/** Every time an admin opened a private channel they are not in, newest first, for an admin. */
export function getOversightLog(): Promise<OversightLog> {
  return get<OversightLog>('/oversight')
}

/**
 * Whether the signed-in person has seen the oversight notice. The launch waits for it, so it fails
 * when no answer comes within `NOTICE_LIMIT_MS`.
 */
export function getOversightNotice(): Promise<OversightNotice> {
  return withinLimit(NOTICE_LIMIT_MS, (signal) =>
    get<OversightNotice>('/me/oversight-notice', signal),
  )
}

/**
 * Records that the signed-in person saw the oversight notice. It fails within `NOTICE_LIMIT_MS`
 * too, so the notice's button can be tapped again. A repeat records nothing twice.
 */
export async function acknowledgeOversightNotice(): Promise<void> {
  await withinLimit(NOTICE_LIMIT_MS, (signal) =>
    call('/me/oversight-notice', { method: 'PUT', signal }),
  )
}

/** The signed-in person's quiet hours, or null for none. */
export function getQuietHours(): Promise<QuietHoursSetting> {
  return get<QuietHoursSetting>('/me/quiet-hours')
}

/**
 * Sets the signed-in person's quiet hours, or clears them with null. A refusal comes back as a
 * `ServerError`.
 */
export async function setQuietHours(quietHours: QuietHours | null): Promise<void> {
  await call('/me/quiet-hours', {
    method: 'PUT',
    body: { quietHours } satisfies QuietHoursSetting,
  })
}

/** The signed-in person's birthdate on file, any pending one, and their age group. */
export function getBirthdate(): Promise<BirthdateStatus> {
  return get<BirthdateStatus>('/me/birthdate')
}

/**
 * Enters the signed-in person's own birthdate, `YYYY-MM-DD`. Answers what the server made of it:
 * on file, waiting for an admin, or under 13. A refusal comes back as a `ServerError`.
 */
export async function setBirthdate(birthdate: string): Promise<BirthdateStatus> {
  const response = await call('/me/birthdate', {
    method: 'PUT',
    body: { birthdate } satisfies SetBirthdateRequest,
  })
  return (await response.json()) as BirthdateStatus
}

/** Every birthdate waiting for an admin's approval, oldest first, for an admin. */
export function getBirthdateRequests(): Promise<BirthdateRequestList> {
  return get<BirthdateRequestList>('/birthdate-requests')
}

/**
 * Approves a person's pending birthdate, as an admin: the one the admin saw, and no other. A
 * refusal comes back as a `ServerError`, `birthdate-changed` when the person entered another since.
 */
export async function approveBirthdate({ personId, birthdate }: BirthdateRequest): Promise<void> {
  await call(`/birthdate-requests/${encodeURIComponent(personId)}/approval`, {
    method: 'POST',
    body: { birthdate } satisfies BirthdateDecision,
  })
}

/** Declines a person's pending birthdate, as an admin, with `approveBirthdate`'s rule. */
export async function declineBirthdate({ personId, birthdate }: BirthdateRequest): Promise<void> {
  await call(`/birthdate-requests/${encodeURIComponent(personId)}`, {
    method: 'DELETE',
    body: { birthdate } satisfies BirthdateDecision,
  })
}

/** Every person of the church with no birthdate on file, sorted by name, for an admin. */
export function getPeopleWithoutBirthdate(): Promise<PeopleWithoutBirthdate> {
  return get<PeopleWithoutBirthdate>('/people/without-birthdate')
}

/**
 * Signs out on this phone: asks the server to end this session and, given this phone's Expo push
 * token, to stop alerting it, then forgets the session whatever the server answered or whether it
 * was reached at all, so a phone offline still signs out here. The session is on the list of
 * sign-outs to finish (`finishSignOuts`) from the start until the server says it is over and the
 * phone has deleted it.
 *
 * `readDeviceToken` reads the push token. A read that fails, or takes longer than
 * `PUSH_TOKEN_LIMIT_MS`, counts as no token. The read and the request together end within
 * `SIGN_OUT_LIMIT_MS`. Both are for the session held when this was called, so one that starts
 * meanwhile stays.
 */
export async function signOut(readDeviceToken: () => Promise<string | null>): Promise<void> {
  const token = bearerToken()
  if (token === null) return
  // Not waited for, so a stuck store cannot hold the sign-out up. With no list, the sign-out is as
  // good as this one try.
  void signOutsToFinish.add(token).catch(() => {})
  const over = await endSession(token, readDeviceToken)
  try {
    await clearSession(token)
    // A refusal of another request may have cleared it first, and failed to delete it.
    if (over && (await forgetStoredSession(token))) await signOutsToFinish.remove(token)
  } catch {
    // The phone is signed out in memory, and the list keeps the session from coming back.
  }
}

/**
 * Tries again to end each session a sign-out on this phone left to finish, and to delete it from the
 * phone. One the current sign-out is still ending is left to it. This phone's push token goes along,
 * so the server stops alerting it for that church, unless someone is signed in at the same church by
 * the time it is read: that may be the same person, whose alerts would stop.
 */
export async function finishSignOuts(readDeviceToken: () => Promise<string | null>): Promise<void> {
  for (const token of await signOutsToFinish.list()) {
    if (token === bearerToken()) continue
    const over = await endSession(token, async () => {
      const deviceToken = await readDeviceToken()
      const current = bearerToken()
      return current !== null && churchOf(current) === churchOf(token) ? null : deviceToken
    })
    const gone = await forgetStoredSession(token)
    if (over && gone) await signOutsToFinish.remove(token)
  }
}

/**
 * Asks the server to end a session, as `signOut` says. Answers whether the session is over: the
 * server ended it now, or no longer takes it.
 */
async function endSession(
  token: string,
  readDeviceToken: () => Promise<string | null>,
): Promise<boolean> {
  const authorization = { Authorization: `Bearer ${token}` }
  try {
    return await withinLimit(SIGN_OUT_LIMIT_MS, async (signal) => {
      const deviceToken = await withinLimit(PUSH_TOKEN_LIMIT_MS, readDeviceToken).catch(() => null)
      const response = await serverFetch(`${apiOrigin()}/me/sign-out`, {
        method: 'POST',
        headers:
          deviceToken === null
            ? authorization
            : { ...authorization, 'Content-Type': 'application/json' },
        ...(deviceToken === null
          ? {}
          : { body: JSON.stringify({ deviceToken } satisfies SignOutRequest) }),
        signal,
      })
      return response.ok || response.status === 401
    })
  } catch {
    // The server could not be reached in time.
    return false
  }
}

/**
 * Sends a finished Planning Center sign-in to the server: to `/auth/session` to sign in, or to
 * `/auth/connect` to connect a church. Answers the status and the JSON body as the server sent
 * them, or status 0 when the server could not be reached.
 */
export async function createSession(
  request: SignInRequest,
  path: '/auth/session' | '/auth/connect' = '/auth/session',
): Promise<{ status: number; body: unknown }> {
  try {
    const response = await serverFetch(`${apiOrigin()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      // A body that is not JSON says nothing more than its status.
    }
    return { status: response.status, body }
  } catch {
    return { status: 0, body: null }
  }
}
