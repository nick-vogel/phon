import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import type { ServerFrame } from '@phon/api-types'
import { channelSocketEvents } from '../src/api/channel-socket-events.ts'
import { isUpdateRequired } from '../src/update-required.ts'

/** A socket's events wired to handlers that record what reaches the screen. */
function harness() {
  const seen: string[] = []
  const dropsWhileChecking: boolean[] = []
  let platformCloses = 0
  let pings = 0
  const events = channelSocketEvents(
    {
      onOpen: () => seen.push('open'),
      onFrame: (frame) => seen.push(`frame ${frame.type}`),
      onClose(opened, code, checkingReturn) {
        seen.push(`close ${opened} ${code}`)
        dropsWhileChecking.push(checkingReturn)
      },
    },
    () => {
      platformCloses += 1
    },
    () => {
      pings += 1
    },
  )
  return { events, seen, dropsWhileChecking, closes: () => platformCloses, pings: () => pings }
}

/** An open socket on a mocked clock, whose server greeted it. */
function greeted(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const socket = harness()
  socket.events.opened()
  socket.events.message('pong')
  return { ...socket, tick: (ms: number) => t.mock.timers.tick(ms) }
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

// The app comes back to a channel whose connection may have died without closing (phon#219).
describe('a channel connection as the app comes back', () => {
  const dropped = 'close true undefined'

  it('is pinged at once, and closed as a drop once, 5 seconds later, with no answer', (t) => {
    const { events, seen, closes, pings, tick } = greeted(t)
    tick(3000)
    events.wake()
    assert.equal(pings(), 1)
    tick(4999)
    assert.deepEqual(seen, ['open'])
    tick(1)
    assert.deepEqual(seen, ['open', dropped])
    events.wake()
    tick(120_000)
    assert.deepEqual(seen, ['open', dropped])
    assert.equal(closes(), 1)
    assert.equal(pings(), 1)
  })

  it('stays open when the ping is answered, and is checked again the next time', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    for (let wake = 1; wake <= 3; wake += 1) {
      events.wake()
      assert.equal(pings(), wake)
      tick(4000)
      events.message('pong')
      tick(10_000)
    }
    assert.deepEqual(seen, ['open'])
  })

  it('is not kept by a frame that was already waiting on the phone', (t) => {
    const { events, seen, tick } = greeted(t)
    events.wake()
    events.message(JSON.stringify(frame))
    tick(5000)
    assert.deepEqual(seen, ['open', 'frame removed', dropped])
  })

  it('is not kept by the pong to a ping from before, and is closed only once', (t) => {
    const { events, seen, closes, pings, tick } = greeted(t)
    tick(20_000)
    assert.equal(pings(), 1)
    tick(1000)
    events.wake()
    assert.equal(pings(), 2)
    events.message('pong')
    tick(5000)
    assert.deepEqual(seen, ['open', dropped])
    tick(120_000)
    assert.equal(closes(), 1)
    assert.deepEqual(seen, ['open', dropped])
  })

  it('stays open when a ping from before and its own are both answered', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    tick(20_000)
    events.wake()
    events.message('pong')
    events.message('pong')
    tick(19_000)
    assert.equal(pings(), 2)
    assert.deepEqual(seen, ['open'])
  })

  it('is closed by the regular ping when that one gives up first, and only once', (t) => {
    const { events, seen, closes, pings, tick } = greeted(t)
    tick(20_000)
    tick(13_000)
    events.wake()
    assert.equal(pings(), 2)
    tick(2000)
    assert.deepEqual(seen, ['open', dropped])
    tick(120_000)
    assert.equal(closes(), 1)
    assert.deepEqual(seen, ['open', dropped])
  })

  it('says a drop came during the check, whichever ping gave up, and not when the platform closed it', (t) => {
    const drops = [
      { drop: 'no answer to the ping of the return', quiet: 0, wake: true, checking: true },
      { drop: 'no answer to an earlier regular ping', quiet: 13_000, wake: true, checking: true },
      { drop: 'no answer, with no return', quiet: 13_000, wake: false, checking: false },
      { drop: 'closed by the platform', quiet: 0, wake: true, code: 1006, checking: false },
    ]
    for (const { drop, quiet, wake, code, checking } of drops) {
      const { events, seen, dropsWhileChecking, tick } = greeted(t)
      if (quiet > 0) tick(20_000)
      tick(quiet)
      if (wake) events.wake()
      if (code !== undefined) events.closed(code)
      for (let second = 0; second < 5; second += 1) tick(1000)
      assert.deepEqual(seen, ['open', `close true ${code}`], drop)
      assert.deepEqual(dropsWhileChecking, [checking], drop)
      t.mock.timers.reset()
    }
  })

  it('keeps its first deadline however often the app comes back', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    for (let second = 0; second < 5; second += 1) {
      events.wake()
      tick(1000)
    }
    assert.deepEqual(seen, ['open', dropped])
    assert.equal(pings(), 1)
  })

  // The phone can sleep again during the check, and the answer may be waiting when it wakes. The
  // stopped timer, the answer and the return can then come in any order.
  const returns = {
    'the return, the answer, the timer': ['wake', 'answer', 'timer'],
    'the answer, the return, the timer': ['answer', 'wake', 'timer'],
    'the timer, the return, the answer': ['timer', 'wake', 'answer'],
  } as const

  for (const [order, steps] of Object.entries(returns)) {
    const sleptThroughTheCheck = (t: TestContext) => {
      const socket = greeted(t)
      const { events, pings, tick } = socket
      events.wake()
      t.mock.timers.setTime(Date.now() + 10_000)
      for (const step of steps) {
        if (step === 'wake') events.wake()
        else if (step === 'answer') events.message('pong')
        else tick(0)
      }
      assert.equal(pings(), 2)
      return socket
    }

    it(`is asked again after a sleep, and an answer from before it does not count: ${order}`, (t) => {
      const { seen, closes, pings, tick } = sleptThroughTheCheck(t)
      tick(4999)
      assert.deepEqual(seen, ['open'])
      tick(1)
      assert.deepEqual(seen, ['open', dropped])
      tick(120_000)
      assert.deepEqual(seen, ['open', dropped])
      assert.equal(closes(), 1)
      assert.equal(pings(), 2)
    })

    it(`stays open after a sleep when the second ping is answered too: ${order}`, (t) => {
      const { events, seen, pings, tick } = sleptThroughTheCheck(t)
      tick(4000)
      events.message('pong')
      tick(19_999)
      assert.equal(pings(), 2)
      assert.deepEqual(seen, ['open'])
    })
  }

  it('is not checked when its server never sent a pong', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const { events, seen, pings } = harness()
    events.opened()
    events.wake()
    t.mock.timers.tick(600_000)
    assert.equal(pings(), 0)
    assert.deepEqual(seen, ['open'])

    events.message('pong')
    events.wake()
    assert.equal(pings(), 1)
  })

  it('is left alone once the app closed it', (t) => {
    const { events, seen, closes, pings, tick } = greeted(t)
    events.wake()
    events.close()
    events.wake()
    tick(120_000)
    assert.equal(pings(), 1)
    assert.equal(closes(), 1)
    assert.deepEqual(seen, ['open'])
  })

  it('waits for a message without an answer for as long as the message waits', (t) => {
    const { events, seen, tick } = greeted(t)
    events.wake()
    tick(2000)
    events.sent('client-0001')
    tick(3000)
    tick(11_999)
    assert.deepEqual(seen, ['open'])
    tick(1)
    assert.deepEqual(seen, ['open', dropped])
  })

  it('does not wait for a message the server answered', (t) => {
    const { events, seen, tick } = greeted(t)
    events.sent('client-0001')
    events.message(JSON.stringify({ ...frame, clientId: 'client-0001' }))
    events.wake()
    tick(5000)
    assert.deepEqual(seen, ['open', 'frame removed', dropped])
  })

  it('never outlasts the regular ping, however many messages are sent', (t) => {
    const { events, seen, pings, tick } = greeted(t)
    events.wake()
    assert.equal(pings(), 1)
    for (let second = 0; second < 35; second += 1) {
      events.sent(`client-${second}`)
      tick(1000)
    }
    assert.deepEqual(seen, ['open', dropped])
  })
})
