import type { ChannelHistory, ChannelList, ChannelPeople } from '@phon/api-types'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { member } from '../fixtures'
import { answerServer } from './fakes'

/** The person a router test signs in, unless it names another. */
export const MEMBER = member()

/** The one channel in their list. */
export const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}

const HISTORY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }

/**
 * Has the fake server answer what the app asks once someone is signed in, up to an open channel.
 * A test that wants a route to fail, or to wait, answers it again after this.
 */
export function answerSignedIn({
  me = MEMBER,
  channels = CHANNELS,
  history = HISTORY,
  people = PEOPLE,
} = {}): void {
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: me })
  answerServer('GET', '/channels', { status: 200, body: channels })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: people })
}

/** Signs in before the app starts, on a phone that has seen the urgent setup, with those answers. */
export async function signIn(answers?: Parameters<typeof answerSignedIn>[0]): Promise<void> {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerSignedIn(answers)
}
