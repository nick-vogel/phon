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
  const photos = photoQueue({
    kept: ({ id }) => (onPhone.includes(id) ? `kept/${id}` : null),
    download: ({ image }) => {
      asked.push(image.id)
      return new Promise((resolve, reject) => running.set(image.id, { resolve, reject }))
    },
    show: (uris) => shown.push([...uris.values()]),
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
    photos.onScreen(['m8'])
    photos.update(photoMessages(9), 'm2')
    assert.deepEqual(asked, ['p2', 'p8', 'p9', 'p7'])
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
