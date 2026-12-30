import assert from 'node:assert/strict'
import { test } from 'node:test'
import { channelSocketEvents } from '../../../../apps/app/src/api/channel-socket-events.ts'

test('a pong queued before a second wake cannot keep a dead channel open', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const drops = []
  let pings = 0
  const socket = channelSocketEvents(
    {
      onOpen() {},
      onFrame() {},
      onClose: (opened, code) => drops.push({ opened, code }),
    },
    () => {},
    () => {
      pings += 1
    },
  )
  socket.opened()
  socket.message('pong')
  socket.wake()
  assert.equal(pings, 1)
  // The phone slept through the deadline. The first answer was queued before the network changed.
  t.mock.timers.setTime(Date.now() + 60_000)
  socket.wake()
  socket.message('pong')
  t.mock.timers.tick(0)
  t.mock.timers.tick(5000)
  assert.deepEqual(drops, [{ opened: true, code: undefined }])
})
