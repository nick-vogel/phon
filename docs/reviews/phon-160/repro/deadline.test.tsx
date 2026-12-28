import { ReadableStream } from 'node:stream/web'
import { TextEncoder } from 'node:util'
import { getMe } from '../../../../apps/app/src/api/client'
import { saveSession } from '../../../../apps/app/src/api/session'

// This exercises the client's response reader. It does not measure native network timing.
test('a member body still arriving across ten seconds reaches both readers', async () => {
  jest.useFakeTimers()
  await saveSession('example-session')
  const member = {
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
  const bytes = new TextEncoder().encode(JSON.stringify(member))
  const arrivals: number[] = []
  const start = Date.now()
  const server = jest.mocked(globalThis.fetch)
  server.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 8500))
    const body = new ReadableStream({
      start(controller) {
        const send = (part: Uint8Array) => {
          arrivals.push(Date.now() - start)
          controller.enqueue(part)
        }
        send(bytes.slice(0, 64))
        setTimeout(() => send(bytes.slice(64, 128)), 1200)
        setTimeout(() => {
          send(bytes.slice(128))
          controller.close()
        }, 2100)
      },
    })
    return new Response(body, { headers: { 'Content-Type': 'application/json' } })
  })
  const result = Promise.allSettled([getMe(), getMe()])
  await jest.advanceTimersByTimeAsync(10_600)
  expect(arrivals).toEqual([8500, 9700, 10600])
  expect(server).toHaveBeenCalledTimes(1)
  expect(await result).toEqual([
    { status: 'fulfilled', value: member },
    { status: 'fulfilled', value: member },
  ])
})
