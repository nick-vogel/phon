import type { ChannelSummary, Member } from '@phon/api-types'
import { type ChannelRouteParams, channelRouteParams } from './channel-route.ts'

/** What a push is about, read from the data it carries. */
export type PushSubject =
  | { kind: 'message'; channelId: string; messageId: string }
  | { kind: 'report' }
  | { kind: 'birthdate-request' }
  | { kind: 'new-admin' }

/**
 * Reads what a push is about from its data, whose shapes are in `apps/server/src/expo-push.ts`.
 * Answers null for anything else, such as a push from a newer server.
 */
export function pushSubject(data: unknown): PushSubject | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, birthdateRequestFor, channelId, messageId } = data as Record<string, unknown>
  if (type === 'report') return { kind: 'report' }
  if (type === 'new-admin') return { kind: 'new-admin' }
  if (type !== undefined) return null
  if (typeof birthdateRequestFor === 'string') return { kind: 'birthdate-request' }
  if (typeof channelId === 'string' && typeof messageId === 'string') {
    return { kind: 'message', channelId, messageId }
  }
  return null
}

/** The screen a tapped push opens. */
export type PushDestination =
  | '/'
  | '/reports'
  | '/birthdate-requests'
  | '/roles'
  | { pathname: '/channels/[channelId]'; params: ChannelRouteParams }

/**
 * Where a tap on a push leads, by what the server lets this person open now. The push may be old,
 * or for someone who was signed in here before, so a channel or a screen the server does not give
 * them leads to the channel list, which says nothing about it.
 */
export function pushDestination(
  subject: PushSubject,
  me: Member,
  channels: ChannelSummary[],
): PushDestination {
  switch (subject.kind) {
    case 'message': {
      const channel = channels.find(({ id }) => id === subject.channelId)
      if (channel === undefined) return '/'
      const params = { ...channelRouteParams(channel), messageId: subject.messageId }
      return { pathname: '/channels/[channelId]', params }
    }
    case 'report':
      return me.canModerate ? '/reports' : '/'
    case 'birthdate-request':
      return me.canManageBirthdates ? '/birthdate-requests' : '/'
    case 'new-admin':
      return me.canAssignRoles ? '/roles' : '/'
  }
}
