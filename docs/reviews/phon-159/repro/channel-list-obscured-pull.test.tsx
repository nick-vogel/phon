import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { act } from 'react'
import { AccessibilityInfo } from 'react-native'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { answerServer, holdServer } from '../../../../apps/app/test/router/fakes'
import { startApp } from '../../../../apps/app/test/router/start-app'

const MEMBER: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}
const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}
const HISTORY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }
const NOTICE_PATH = '/me/oversight-notice'
const failure = { status: 500, body: { error: 'transient' } }

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

beforeEach(() => {
  announce.mockClear()
})

test('a channel-list pull that fails after the member opens a channel does not announce over the channel', async () => {
  installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  const welcome = await screen.findByRole('button', { name: /^Welcome/ })

  const pullReq = holdServer('GET', '/channels')
  await act(async () => {
    const [list] = screen.container.queryAll((element) => element.type === 'RCTScrollView')
    list?.props.refreshControl.props.onRefresh()
  })
  await fireEvent.press(welcome)
  await screen.findByRole('button', { name: 'Send' })
  expect(announce).not.toHaveBeenCalled()

  await pullReq.answer(0, failure)
  expect(announce).not.toHaveBeenCalled()
})

test('a channel-list pull that fails after the member opens Settings does not announce over Settings', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })

  const pullReq = holdServer('GET', '/channels')
  await act(async () => {
    const [list] = screen.container.queryAll((element) => element.type === 'RCTScrollView')
    list?.props.refreshControl.props.onRefresh()
  })
  await testRouter.push('/settings')
  expect(announce).not.toHaveBeenCalled()

  await pullReq.answer(0, failure)
  expect(announce).not.toHaveBeenCalled()
})
