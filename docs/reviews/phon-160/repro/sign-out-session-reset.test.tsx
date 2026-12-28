import type { ChannelList, Member } from '@phon/api-types'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { clearSession, saveSession } from '../../../../apps/app/src/api/session'
import { signOutOnThisPhone, useSigningOut } from '../../../../apps/app/src/sign-out'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { alertAnswers, answerServer, holdServer } from '../../../../apps/app/test/router/fakes'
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

test('useSigningOut updates to false when clearSession ends the active session while mounted', async () => {
  jest.useFakeTimers()
  await saveSession('token-1')
  const request = holdServer('POST', '/me/sign-out')

  function Probe() {
    return <Text testID="busy">{String(useSigningOut())}</Text>
  }

  await render(<Probe />)
  expect(screen.getByTestId('busy').props.children).toBe('false')

  await act(async () => {
    void signOutOnThisPhone()
  })
  expect(screen.getByTestId('busy').props.children).toBe('true')

  await act(async () => {
    await clearSession('token-1')
  })
  try {
    expect(screen.getByTestId('busy').props.children).toBe('false')
  } finally {
    await request.answer(0, { status: 204 })
  }
})

describe('reset.ts clearSession isolates signOutOnThisPhone across tests', () => {
  test('first test leaves a sign-out request in flight', async () => {
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
    answerServer('GET', '/me', { status: 200, body: MEMBER })
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    holdServer('POST', '/me/sign-out')
    await startApp({ initialUrl: '/' })
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
    alertAnswers('Sign out')
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeBusy()
  })

  test('second test with the same fixture token starts with Sign out enabled', async () => {
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
    answerServer('GET', '/me', { status: 200, body: MEMBER })
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    const request = holdServer('POST', '/me/sign-out')
    await startApp({ initialUrl: '/' })
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

    const row = await screen.findByRole('button', { name: 'Sign out' })
    expect(row).toBeEnabled()
    alertAnswers('Sign out')
    await fireEvent.press(row)
    expect(request.count).toBe(1)
    await request.answer(0, { status: 204 })
  })
})
