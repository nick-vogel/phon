import { fireEvent, screen } from 'expo-router/testing-library'
import { member } from '../../../../apps/app/test/fixtures'
import { answerServer, holdServer } from '../../../../apps/app/test/router/fakes'
import { signIn } from '../../../../apps/app/test/router/signed-in'
import { startApp } from '../../../../apps/app/test/router/start-app'

const notice = '/me/oversight-notice'

test.each([
  ['unseen', { status: 200, body: { seen: false } }],
  ['failed', { status: 500 }],
] as const)(
  'a promotion during a notice (%s) is visible after acknowledgement',
  async (_, result) => {
    await signIn()
    const check = holdServer('GET', notice)
    await startApp({ initialUrl: '/' })
    await check.answer(0, result)
    const acknowledge = await screen.findByRole('button', { name: 'I understand' })

    answerServer('GET', '/me', {
      status: 200,
      body: member({
        role: 'chat-admin',
        canCreate: ['open'],
        canModerate: true,
        canMarkUrgent: true,
      }),
    })
    answerServer('PUT', notice, { status: 204 })
    await fireEvent.press(acknowledge)

    expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
    expect(await screen.findByRole('button', { name: 'New channel' })).toBeOnTheScreen()
  },
)
