import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Message } from '@phon/api-types'
import { photoQueue } from '../src/photo-queue.ts'
import { message } from './fixtures.ts'

/** Messages `m1` to `m<count>`, oldest first, each with a photo `p<n>`. */
function photoMessages(count: number): Message[] {
  return Array.from({ length: count }, (_, index) =>
    message({ id: `m${index + 1}`, image: { id: `p${index + 1}`, contentType: 'image/jpeg' } }),
  )
}

/** A started queue whose downloads the test ends by hand, on a phone that keeps `onPhone`. */
function harness(onPhone: string[] = []) {
  const asked: string[] = []
  const running = new Map<string, { resolve: (uri: string) => void; reject: () => void }>()
  const shown: string[][] = []
  const waits: { run: () => void; cancelled: boolean }[] = []
  const photos = photoQueue({
    kept: ({ id }) => (onPhone.includes(id) ? `kept/${id}` : null),
    download: ({ image }) => {
      asked.push(image.id)
      return new Promise((resolve, reject) => running.set(image.id, { resolve, reject }))
    },
    show: (uris) => shown.push([...uris.values()]),
    schedule: (run) => {
      const wait = { run, cancelled: false }
      waits.push(wait)
      return () => {
        wait.cancelled = true
      }
    },
  })
  photos.start()
  const end = async (id: string, how: 'arrives' | 'fails') => {
    const download = running.get(id)
    assert.ok(download, `${id} is not downloading`)
    running.delete(id)
    if (how === 'arrives') download.resolve(`new/${id}`)
    else download.reject()
    await new Promise((resolve) => setImmediate(resolve))
  }
  return {
    photos,
    asked,
    running: () => [...running.keys()],
    shown,
    waits,
    arrives: (id: string) => end(id, 'arrives'),
    fails: (id: string) => end(id, 'fails'),
  }
}

describe("the channel screen's photo queue", () => {
  it('downloads every photo from newest to oldest, four at once', async () => {
    const { photos, asked, running, shown, arrives } = harness()
    photos.update(photoMessages(7))
    assert.deepEqual(running(), ['p7', 'p6', 'p5', 'p4'])

    while (running().length > 0) {
      assert.ok(running().length <= 4)
      await arrives(running()[0] ?? '')
    }

    assert.deepEqual(asked, ['p7', 'p6', 'p5', 'p4', 'p3', 'p2', 'p1'])
    assert.deepEqual(
      shown.flat(),
      asked.map((id) => `new/${id}`),
    )
  })

  it('takes the photos on screen next, newest first, as the person scrolls', async () => {
    const { photos, asked, arrives } = harness()
    photos.update(photoMessages(12))

    photos.onScreen(['m2', 'm3'])
    await arrives('p12')
    await arrives('p11')
    photos.onScreen(['m6'])
    await arrives('p10')
    await arrives('p9')

    assert.deepEqual(asked.slice(4), ['p3', 'p2', 'p6', 'p8'])
  })

  it('takes the photo of the message a notification opened first', () => {
    const { photos, asked } = harness()
    photos.onScreen(['m2', 'm3'])
    photos.update(photoMessages(9), 'm2')
    assert.deepEqual(asked, ['p2', 'p3', 'p9', 'p8'])
  })

  it('holds the other photos until the list reports the rows around that message', () => {
    const { photos, asked, waits } = harness()
    photos.update(photoMessages(9), 'm3')
    photos.onScreen([])
    photos.onScreen(['m8', 'm9'])
    assert.deepEqual(asked, ['p3'])

    photos.onScreen(['m2', 'm3', 'm4'])
    assert.deepEqual(asked, ['p3', 'p4', 'p2', 'p9'])
    assert.deepEqual(
      waits.map(({ cancelled }) => cancelled),
      [true],
    )
  })

  for (const [what, onPhone, image] of [
    ['has no photo', [], null],
    ['has its photo on the phone', ['p3'], { id: 'p3', contentType: 'image/jpeg' }],
  ] as const) {
    it(`holds the photos too when that message ${what}, and shows those on the phone`, () => {
      const { photos, asked, shown } = harness([...onPhone, 'p9'])
      const messages = photoMessages(9).map((m) => (m.id === 'm3' ? { ...m, image } : m))
      photos.update(messages, 'm3')
      assert.deepEqual(asked, [])
      assert.deepEqual(shown, [[...onPhone, 'p9'].map((id) => `kept/${id}`)])

      photos.onScreen(['m3', 'm4'])
      assert.deepEqual(asked, ['p4', 'p8', 'p7', 'p6'])
    })
  }

  it('holds nothing when that message is the newest, or not in the channel', () => {
    for (const openedAt of ['m9', 'gone']) {
      const { photos, asked, waits } = harness()
      photos.update(photoMessages(9), openedAt)
      assert.deepEqual(asked, ['p9', 'p8', 'p7', 'p6'])
      assert.deepEqual(waits, [])
    }
  })

  it('goes on from the newest when no rows are reported, and still follows a later report', async () => {
    const { photos, asked, waits, arrives } = harness()
    const messages = photoMessages(9)
    photos.update(messages, 'm3')
    photos.update([...messages], 'm3')
    assert.equal(waits.length, 1)

    waits[0]?.run()
    assert.deepEqual(asked, ['p3', 'p9', 'p8', 'p7'])
    photos.update([...messages], 'm3')
    assert.equal(waits.length, 1)

    photos.onScreen(['m2', 'm3'])
    await arrives('p9')
    assert.deepEqual(asked.slice(4), ['p2'])
  })

  it('drops the wait when the screen leaves, and a late one starts nothing', () => {
    const { photos, asked, waits } = harness()
    const messages = photoMessages(9)
    photos.update(messages, 'm3')
    photos.stop()
    assert.equal(waits[0]?.cancelled, true)
    waits[0]?.run()

    photos.start()
    photos.update([...messages], 'm2')
    waits[0]?.run()
    assert.deepEqual(asked, ['p3', 'p2'])
  })

  it('waits anew for the rows around a second message, and drops the wait for the first', async () => {
    const { photos, asked, waits } = harness()
    const messages = photoMessages(9)
    photos.update(messages, 'm3')
    photos.update([...messages], 'm5')
    assert.deepEqual(
      waits.map(({ cancelled }) => cancelled),
      [true, false],
    )
    waits[0]?.run()
    assert.deepEqual(asked, ['p3', 'p5'])

    photos.onScreen(['m5', 'm6'])
    assert.deepEqual(asked, ['p3', 'p5', 'p6', 'p9'])
  })

  it('drops the wait when that message is removed', () => {
    const { photos, asked, waits } = harness()
    const messages = photoMessages(9)
    photos.update(messages, 'm3')
    photos.update(
      messages.filter(({ id }) => id !== 'm3'),
      'm3',
    )
    assert.equal(waits[0]?.cancelled, true)
    assert.deepEqual(asked, ['p3', 'p9', 'p8', 'p7'])
  })

  it('gives that photo no second turn at the front after it fails', async () => {
    const { photos, asked, arrives, fails } = harness()
    const messages = photoMessages(12)
    photos.onScreen(['m8'])
    photos.update(messages, 'm8')
    await fails('p8')
    photos.onScreen(['m2', 'm1'])
    photos.update([...messages], 'm8')

    await arrives('p12')
    await arrives('p11')
    await arrives('p10')
    assert.deepEqual(asked, ['p8', 'p12', 'p11', 'p10', 'p9', 'p2', 'p1', 'p8'])
  })

  it('gives no turn at the front to a photo that was downloading when the notification came', async () => {
    const { photos, asked, arrives, fails } = harness()
    const messages = photoMessages(9)
    photos.update(messages)
    photos.onScreen(['m8'])
    photos.update([...messages], 'm8')
    await fails('p8')
    photos.onScreen(['m1'])
    photos.update([...messages], 'm8')

    await arrives('p9')
    assert.deepEqual(asked.slice(4), ['p5', 'p1'])
  })

  it('keeps the front for that photo while it waits for a download to end, and for the next one named', async () => {
    const { photos, asked, arrives } = harness()
    const messages = photoMessages(12)
    photos.update(messages)
    photos.onScreen(['m1', 'm2', 'm3'])
    photos.update([...messages], 'm2')
    photos.update([...messages], 'm2')
    await arrives('p12')
    photos.update([...messages], 'm1')
    await arrives('p11')
    assert.deepEqual(asked.slice(4), ['p2', 'p1'])
  })

  it('shows the photos already on the phone at once, while downloads fill the queue', () => {
    const { photos, asked, shown } = harness(['p1', 'p3'])
    photos.update(photoMessages(9))
    assert.deepEqual(shown, [['kept/p1', 'kept/p3']])
    assert.deepEqual(asked, ['p9', 'p8', 'p7', 'p6'])
  })

  it('goes on after a failed photo, and asks for it again only when the messages change', async () => {
    const { photos, asked, running, arrives, fails } = harness()
    const messages = photoMessages(5)
    photos.update(messages)

    await fails('p5')
    assert.deepEqual(asked, ['p5', 'p4', 'p3', 'p2', 'p1'])
    for (const id of running()) await arrives(id)
    assert.equal(asked.length, 5)

    photos.update([...messages])
    assert.deepEqual(asked.slice(5), ['p5'])
  })

  it('asks once for a photo that waits, downloads or is shown, however often messages change', async () => {
    const { photos, asked, running, arrives } = harness()
    const messages = photoMessages(6)
    photos.update(messages)
    photos.update([...messages])
    await arrives('p6')
    photos.update([...messages])
    while (running().length > 0) await arrives(running()[0] ?? '')
    assert.deepEqual([...asked].sort(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'])
  })

  it('starts nothing after it stops, still shows what was downloading, and goes on after a start', async () => {
    const { photos, asked, shown, arrives, fails } = harness()
    const messages = photoMessages(8)
    photos.update(messages)

    photos.stop()
    photos.update([...messages])
    await arrives('p8')
    await fails('p7')
    assert.equal(asked.length, 4)
    assert.deepEqual(shown, [['new/p8']])

    photos.start()
    photos.update([...messages])
    assert.deepEqual(asked.slice(4), ['p7', 'p4'])
  })

  it('takes the newest first on a new opening, whatever was on screen before it', async () => {
    const { photos, asked, running, arrives } = harness()
    const messages = photoMessages(12)
    photos.update(messages)
    photos.onScreen(['m1'])

    photos.stop()
    photos.onScreen(['m2'])
    for (const id of running()) await arrives(id)
    photos.start()
    photos.update([...messages])

    assert.deepEqual(asked.slice(4), ['p8', 'p7', 'p6', 'p5'])
  })
})
