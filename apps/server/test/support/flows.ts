import type {
  ChannelList,
  Member,
  Role,
  ServerFrame,
  SignInRequest,
  SignInSession,
} from '@phon/api-types'
import { expect } from 'vitest'
import { acceptSocket, json, type MemberSocket } from './church.ts'
import { fetchDeployed } from './deployed.ts'
import {
  type FakeSignIn,
  fakePlanningCenter,
  newOrganizationId,
  PLANNING_CENTER,
  pkce,
  randomPart,
  TEST_CLIENT,
} from './planning-center.ts'
import { type FakeServicesOptions, fakeServices } from './services.ts'

type FakePlanningCenter = ReturnType<typeof fakePlanningCenter>

/** What the app sees across one sign-in or connect, played the way the app plays it. */
export interface AppRun {
  start: Response
  callback: Response
  /** The answer to the final `POST`. */
  session: Response
  /** The final answer's body as text, read once. */
  sessionBody: string
}

/**
 * Plays the app through a whole sign-in: start, Planning Center's authorize page (the fake), the
 * callback, and the session exchange. `spoil` changes what the app sends to `/auth/session`.
 */
export function signIn(
  planningCenter: FakePlanningCenter,
  person: FakeSignIn,
  spoil: (request: SignInRequest) => SignInRequest = (request) => request,
): Promise<AppRun> {
  return playAuthorization(planningCenter, person, spoil, {
    start: '/auth/start',
    final: '/auth/session',
    appReturnUrl: 'phon://sign-in',
  })
}

/**
 * Plays the app through connecting a church's sync account: `/connect/start`, the authorize page,
 * `/connect/callback` and `POST /connect`.
 */
export function connectSyncAccount(
  planningCenter: FakePlanningCenter,
  person: FakeSignIn,
  spoil: (request: SignInRequest) => SignInRequest = (request) => request,
): Promise<AppRun> {
  return playAuthorization(planningCenter, person, spoil, {
    start: '/connect/start',
    final: '/connect',
    appReturnUrl: 'phon://connect',
  })
}

/**
 * Plays the app through connecting a church, which names its first admin: `/auth/connect/start`,
 * the authorize page, the sign-in callback and `POST /auth/connect`.
 */
export function connectChurch(
  planningCenter: FakePlanningCenter,
  person: FakeSignIn,
  spoil: (request: SignInRequest) => SignInRequest = (request) => request,
): Promise<AppRun> {
  return playAuthorization(planningCenter, person, spoil, {
    start: '/auth/connect/start',
    final: '/auth/connect',
    appReturnUrl: 'phon://sign-in',
  })
}

async function playAuthorization(
  planningCenter: FakePlanningCenter,
  person: FakeSignIn,
  spoil: (request: SignInRequest) => SignInRequest,
  routes: { start: string; final: string; appReturnUrl: string },
): Promise<AppRun> {
  const { verifier, challenge } = await pkce()
  const state = randomPart()
  const nonce = randomPart()
  const start = await fetchDeployed(
    `${routes.start}?code_challenge=${challenge}&state=${state}&nonce=${nonce}`,
  )
  const returned = planningCenter.authorize(start.headers.get('location'), person)
  const callback = await fetchDeployed(`${returned.pathname}${returned.search}`)
  const back = new URL(callback.headers.get('location') ?? '')
  expect(`${back.protocol}//${back.host}${back.pathname}`).toBe(routes.appReturnUrl)
  expect(back.searchParams.get('state')).toBe(state)

  const request: SignInRequest = {
    code: back.searchParams.get('code') ?? '',
    codeVerifier: verifier,
    nonce,
  }
  const session = await fetchDeployed(routes.final, json('POST', spoil(request)))
  return { start, callback, session, sessionBody: await session.text() }
}

/** Sends a request to the deployed entry with a Phon session, on the Worker's bindings or others. */
export function asSession(token: string, path: string, init: RequestInit = {}, bindings?: Env) {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${token}`)
  return fetchDeployed(path, { ...init, headers }, bindings)
}

/** Signs a person in with Planning Center and answers their Phon session token. */
export async function signInAs(
  planningCenter: FakePlanningCenter,
  organizationId: number,
  personId: string,
): Promise<string> {
  const run = await signIn(planningCenter, { organizationId, personId })
  expect(run.session.status).toBe(200)
  return (JSON.parse(run.sessionBody) as SignInSession).token
}

/** Opens a channel's WebSocket through the deployed entry with a Phon session. */
export async function openSessionSocket(token: string, channelId: string): Promise<MemberSocket> {
  const response = await asSession(token, `/channels/${channelId}/socket`, {
    headers: { upgrade: 'websocket' },
  })
  return acceptSocket(response, channelId)
}

/** Connects a church as a Planning Center administrator, and answers their Phon session token. */
export async function connectAs(
  planningCenter: FakePlanningCenter,
  organizationId: number,
  personId: string,
  claims?: FakeSignIn['claims'],
): Promise<string> {
  const run = await connectChurch(planningCenter, {
    organizationId,
    personId,
    administrator: true,
    claims,
  })
  expect(run.session.status).toBe(200)
  return (JSON.parse(run.sessionBody) as SignInSession).token
}

/** A fresh organization with these Services teams, whose sync account, `sync`, is connected. */
export async function connectedOrganization(
  servicesOptions: Omit<FakeServicesOptions, 'syncPersonId'>,
  planningCenter = fakePlanningCenter(),
) {
  const organizationId = newOrganizationId()
  const services = fakeServices(planningCenter, { syncPersonId: 'sync', ...servicesOptions })
  const connect = await connectSyncAccount(planningCenter, {
    organizationId,
    personId: 'sync',
    administrator: true,
  })
  expect(connect.session.status).toBe(204)
  return { planningCenter, services, organizationId, churchId: pcoChurchId(organizationId) }
}

/**
 * Expects a start route to send the browser to Planning Center's authorize page with the app's PKCE
 * challenge, asking for exactly this scope and coming back to exactly this callback.
 */
export async function expectAuthorizePage(
  path: string,
  { redirectUri, scope }: { redirectUri: string; scope: string },
): Promise<void> {
  const { challenge } = await pkce()
  const state = randomPart()
  const nonce = randomPart()

  const response = await fetchDeployed(
    `${path}?code_challenge=${challenge}&state=${state}&nonce=${nonce}`,
  )

  expect(response.status).toBe(302)
  const location = new URL(response.headers.get('location') ?? '')
  expect(`${location.origin}${location.pathname}`).toBe(`${PLANNING_CENTER}/oauth/authorize`)
  expect(Object.fromEntries(location.searchParams)).toEqual({
    client_id: TEST_CLIENT.id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    prompt: 'select_account',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    nonce,
  })
}

/** A person's own `/me` with a session. */
export async function meWith(token: string): Promise<Member> {
  const response = await asSession(token, '/me')
  expect(response.status).toBe(200)
  return response.json()
}

/** Every channel a person lists with a session. */
export async function channelsOf(token: string): Promise<ChannelList['channels']> {
  const response = await asSession(token, '/channels')
  expect(response.status).toBe(200)
  return ((await response.json()) as ChannelList).channels
}

/** The church-wide channels a person lists with a session: the `open` and `announcements` kinds. */
export async function churchWideOf(token: string): Promise<ChannelList['channels']> {
  return (await channelsOf(token)).filter(
    (channel) => channel.kind === 'open' || channel.kind === 'announcements',
  )
}

/** The church-wide channels, each as a person who may post in all four lists it. */
export const CHURCH_WIDE_POSTING = [
  {
    id: 'announcements',
    name: 'announcements',
    kind: 'announcements',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'every-message',
  },
  {
    id: 'general',
    name: 'general',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
  {
    id: 'off-topic',
    name: 'off-topic',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
  {
    id: 'prayer-requests',
    name: 'prayer-requests',
    kind: 'open',
    canPost: true,
    unread: false,
    mentions: 0,
    lastMessage: null,
    alertLevel: 'mentions',
  },
]

/** Sets a person's role with an admin's session. */
export async function assignRole(adminToken: string, personId: string, role: Role): Promise<void> {
  const response = await asSession(adminToken, `/people/${personId}/role`, json('PUT', { role }))
  expect(response.status).toBe(204)
}

/** Sends one message with a session on a fresh socket, and answers the first frame back. */
export async function sendWith(
  token: string,
  channelId: string,
  body: string,
): Promise<ServerFrame> {
  const socket = await openSessionSocket(token, channelId)
  try {
    socket.send({ type: 'send', body })
    return await socket.nextFrame()
  } finally {
    socket.close()
  }
}

/** Everything the app saw: both redirects, and the final response's headers and body. */
export function seenByApp(run: AppRun): string {
  return [run.start, run.callback, run.session]
    .flatMap((response) => [...response.headers].map(([name, value]) => `${name}: ${value}`))
    .concat(run.sessionBody)
    .join('\n')
}

/**
 * The church ID Phon gives a Planning Center organization, written out here rather than taken from
 * the code under test, so a broken mapping cannot also make the expectation.
 */
export function pcoChurchId(organizationId: number | string): string {
  return `pco-${organizationId}`
}
