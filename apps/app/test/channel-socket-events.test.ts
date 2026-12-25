import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import type { ServerFrame } from '@phon/api-types'
import { channelSocketEvents } from '../src/api/channel-socket-events.ts'
import { isUpdateRequired } from '../src/update-required.ts'

/** A socket's events wired to handlers that record what reaches the screen. */
function harness() {
  const seen: string[] = []
  let platformCloses = 0
  let pings = 0
  const events = channelSocketEvents(
    {
      onOpen: () => seen.push('open'),
      onFrame: (frame) => seen.push(`frame ${frame.type}`),
      onClose: (opened, code) => seen.push(`close ${opened} ${code}`),
    },
    () => {
      platformCloses += 1
    },
    () => {
      pings += 1
    },
  )
  return { events, seen, closes: () => platformCloses, pings: () => pings }
}

const frame: ServerFrame = { type: 'removed', messageId: 'm1' }

describe("a channel socket's events", () => {
  it('passes on the open, each frame, and a close the app did not ask for', () => {
    const { events, seen } = harness()
    events.opened()
    events.message(JSON.stringify(frame))
    events.closed(1006)
    assert.deepEqual(seen, ['open', 'frame removed', 'close true 1006'])
  })

  // Android cannot cancel an upgrade still connecting, so a socket the app closed then can open
  // after all. It must not tell the screen it is live, and it must not stay connected.
  it('closes, and passes on nothing from, a socket that opens after the app closed it', () => {
    const { events, seen, closes } = harness()
    events.close()
    events.opened()
    events.message(JSON.stringify(frame))
    events.closed(1000)
    assert.deepEqual(seen, [])
    assert.equal(closes(), 2)
  })

  it('passes on no frame once the app closed an open socket', () => {
    const { events, seen } = harness()
    events.opened()
    events.close()
    events.message(JSON.stringify(frame))
    assert.deepEqual(seen, ['open'])
  })

  // The update-required state lasts for the rest of the run, so the socket that leaves it unset is
  // checked first.
  it('leaves the app as it is when an open socket drops with any reason', () => {
    const { events, seen } = harness()
    events.opened()
    events.closed(1006, 'Received bad response code from server: 426.')
    assert.equal(isUpdateRequired(), false)
    assert.deepEqual(seen, ['open', 'close true 1006'])
  })

  it('puts the app in the update-required state when the server refuses the upgrade with 426', () => {
    const { events, seen } = harness()
    events.closed(1006, 'Received bad response code from server: 426.')
    assert.equal(isUpdateRequired(), true)
    assert.deepEqual(seen, ['close false 1006'])
  })
})

// A connection that dies without closing (phon#95): the server greets each socket with a `pong` and
// answers each `ping` with one.
describe('a channel connection that goes silent', () => {
  /** An open socket on a mocked clock, whose server greeted it. */
  function greeted(t: TestContext) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const socket = harness()
    socket.events.opened()
    socket.events.message('pong')
    return { ...socket, tick: (ms: number) => t.mock.timers.tick(ms) }
  }

  it('is closed as a drop within 35 seconds of the last thing heard, and only once', (t) => {
    const { events, seen, closes, pings, tick } = greeted(t)
    tick(20_000)
    assert.equal(pings(), 1)
    tick(15_000)
    assert.deepEqual(seen, ['open', 'close true undefined'])
    assert.equal(closes(), 1)

    // The platform reports the close, or a late message, long after the app gave the socket up.
    events.message(JSON.stringify(frame))
    events.closed(1006)
    tick(120_000)
    assert.deepEqual(seen, ['open', 'close true undefined'])
    assert.equal(pings(), 1)
  })

  it('is pinged until it closes or the app closes it', (t) => {
    for (const end of ['closed', 'close'] as const) {
      const { events, pings, tick } = greeted(t)
      tick(20_000)
      events.message('pong')
      if (end === 'closed') events.closed(1006)
      else events.close()
      tick(120_000)
      assert.equal(pings(), 1, end)
      t.mock.timers.reset()
    }
  })

  it('stays open while pings are answered, or while frames arrive', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    tick(20_000)
    events.message('pong')
    tick(20_000)
    assert.equal(pings(), 2)
    tick(14_000)
    events.message(JSON.stringify(frame))
    tick(19_000)
    events.message(JSON.stringify(frame))
    tick(19_000)
    assert.equal(pings(), 2)
    assert.deepEqual(seen, ['open', 'frame removed', 'frame removed'])
  })

  // A server from before the ping sends no greeting and would answer a ping with an error.
  it('is not pinged or given up before its server greets it', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const { events, seen, pings } = harness()
    events.opened()
    events.message(JSON.stringify(frame))
    t.mock.timers.tick(600_000)
    assert.equal(pings(), 0)
    assert.deepEqual(seen, ['open', 'frame removed'])

    events.message('pong')
    t.mock.timers.tick(20_000)
    assert.equal(pings(), 1)
  })

  // A phone that sleeps stops the app's timers, and the answer may be waiting when it wakes.
  it('is asked again, not given up, when the phone slept through the wait', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    tick(20_000)
    t.mock.timers.setTime(Date.now() + 600_000)
    tick(15_000)
    assert.equal(pings(), 2)
    events.message('pong')
    tick(15_000)
    assert.deepEqual(seen, ['open'])
  })
})
