import { env, exports } from 'cloudflare:workers'
import type { ReportList } from '@phon/api-types'
import { describe, expect, it, vi } from 'vitest'
import { channelObjectName } from '../src/channel.ts'
import type { Identity } from '../src/identity.ts'
import {
  envWithChannel,
  envWithDirectory,
  envWithRegistry,
  envWithUnorderedDirectoryStubs,
  passThrough,
  requestWith,
} from './support/bindings.ts'
import {
  asMember,
  closeReport,
  deleteMessage,
  postMessage,
  readOversightLog,
  readReports,
  registerDevice,
  removeMessage,
  reportMessage,
  seedChurch,
  setAlertLevel,
  setQuietHours,
} from './support/church.ts'
import { type fakeExpoPush, seedWithDevices, tokenOf } from './support/expo-push.ts'
import { ana, ben, cy, dee, fay, general } from './support/fixtures.ts'
import { quietWindowAround, zoneAhead } from './support/time-zones.ts'

const gus = { personId: 'gus', name: 'Gus Lindqvist', role: 'chat-admin' as const }
const hal = { personId: 'hal', name: 'Hal Brook', role: 'admin' as const }

const staff = {
  channelId: 'staff',
  name: 'Staff',
  kind: 'private' as const,
  members: ['ben', 'cy', 'dee', 'fay'],
}

const EVERYONE = [ana, ben, cy, dee, fay, gus, hal]

/** Seeds a church of everyone, with every person's device registered. */
function churchWithDevices(channels: Parameters<typeof seedChurch>[0]['channels']) {
  return seedWithDevices({ people: EVERYONE, channels })
}

/**
 * The report pushes among everything Expo received. A private channel's message alerts its members
 * on its own, so a test there reads only these.
 */
function reportPushes(expo: ReturnType<typeof fakeExpoPush>) {
  return expo.pushes().filter((push) => (push.data as { type?: string }).type === 'report')
}

describe('reporting a message', () => {
  it('pushes every admin and chat admin of the church, and no one else', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')

    const response = await reportMessage(churchId, 'cy', 'general', message.id)

    expect(response.status).toBe(204)
    const [report] = (await readReports(churchId, 'ana')).reports
    const payload = (to: string) => ({
      to,
      title: 'Message reported',
      body: 'A message in #general was reported.',
      data: {
        type: 'report',
        reportId: report?.reportId,
        channelId: 'general',
        messageId: message.id,
      },
      sound: 'default',
      priority: 'high',
      interruptionLevel: 'time-sensitive',
      channelId: 'urgent',
      badge: 0,
    })
    expect(expo.pushes()).toEqual([
      payload(tokenOf('ana')),
      payload(tokenOf('fay')),
      payload(tokenOf('gus')),
      payload(tokenOf('hal')),
    ])
  })

  it('pushes a moderator inside their quiet hours, and one who turned the channel off, as urgent', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    const zone = zoneAhead(0)
    const quiet = { quietHours: { ...quietWindowAround(zone), timeZone: zone } }
    expect((await setQuietHours(churchId, 'ana', quiet)).status).toBe(204)
    expect((await setQuietHours(churchId, 'fay', quiet)).status).toBe(204)
    expect((await setAlertLevel(churchId, 'gus', 'general', 'off')).status).toBe(204)

    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect(expo.pushes().map((push) => [push.to, push.interruptionLevel, push.channelId])).toEqual(
      ['ana', 'fay', 'gus', 'hal'].map((personId) => [
        tokenOf(personId),
        'time-sensitive',
        'urgent',
      ]),
    )
  })

  it("pushes no device the registry now lists for another church, though this church's row of it is left", async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const other = await seedChurch({ people: [ana], channels: [general] })
    expect((await registerDevice(other.churchId, 'ana', tokenOf('ana'))).status).toBe(204)
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')

    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect(expo.pushes().map((push) => push.to)).toEqual([
      tokenOf('fay'),
      tokenOf('gus'),
      tokenOf('hal'),
    ])
  })

  it("pushes no one, and logs it, when the registry cannot say which devices are the church's, and still files the report", async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    const unreachable = envWithRegistry({
      ownedBy: async () => {
        throw new Error('Durable Object reset')
      },
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const response = await requestWith(
        unreachable,
        churchId,
        'cy',
        `/channels/general/messages/${message.id}/reports`,
        { method: 'POST' },
      )

      expect(response.status).toBe(204)
      expect(expo.pushes()).toEqual([])
      expect(logged).toHaveBeenCalled()
      expect((await readReports(churchId, 'ana')).reports).toHaveLength(1)
    } finally {
      logged.mockRestore()
    }
  })
})

describe('who a report alerts', () => {
  it('pushes an admin or chat admin who wrote the message, and never the reporter', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'fay', 'general', 'A chat admin can slip too')

    expect((await reportMessage(churchId, 'ana', 'general', message.id)).status).toBe(204)

    expect(expo.pushes().map((push) => push.to)).toEqual([
      tokenOf('fay'),
      tokenOf('gus'),
      tokenOf('hal'),
    ])
  })

  it("never pushes another church's admins of the same person IDs", async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const other = await seedChurch({ people: EVERYONE, channels: [general] })
    for (const { personId } of EVERYONE) {
      const token = `ExponentPushToken[other-${personId}]`
      expect((await registerDevice(other.churchId, personId, token)).status).toBe(204)
    }
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')

    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect(expo.pushes().map((push) => push.to)).toEqual([
      tokenOf('ana'),
      tokenOf('fay'),
      tokenOf('gus'),
      tokenOf('hal'),
    ])
    expect((await readReports(other.churchId, 'ana')).reports).toEqual([])
  })

  it('files a repeat by the same reporter as nothing, and pushes no one again', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)
    const first = expo.pushes()

    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect(expo.pushes()).toEqual(first)
    expect((await readReports(churchId, 'ana')).reports).toHaveLength(1)
  })

  it('pushes every admin, and only the chat admins in a private channel', async () => {
    const { expo, churchId } = await churchWithDevices([staff])
    const message = await postMessage(churchId, 'ben', 'staff', 'Staff only, and unkind')
    // Its own alert, to Cy, Dee and Fay, the members but the author.
    await expo.waitForPushes(3)

    expect((await reportMessage(churchId, 'cy', 'staff', message.id)).status).toBe(204)

    expect(reportPushes(expo).map((push) => push.to)).toEqual([
      tokenOf('ana'),
      tokenOf('fay'),
      tokenOf('hal'),
    ])
    expect(reportPushes(expo)[0]?.body).toBe('A message in #Staff was reported.')
    expect((await readReports(churchId, 'fay')).reports).toHaveLength(1)
    expect((await readReports(churchId, 'ana')).reports).toHaveLength(1)
    expect((await readReports(churchId, 'gus')).reports).toEqual([])
  })
})

describe('a report the server refuses', () => {
  it('answers 404 for an unknown, deleted or removed message, and pushes no one', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const deleted = await postMessage(churchId, 'ben', 'general', 'Deleted by Ben')
    const removed = await postMessage(churchId, 'ben', 'general', 'Removed by Fay')
    expect((await deleteMessage(churchId, 'ben', 'general', deleted.id)).status).toBe(204)
    expect((await removeMessage(churchId, 'fay', 'general', removed.id)).status).toBe(204)

    expect((await reportMessage(churchId, 'cy', 'general', 'no-such-message')).status).toBe(404)
    expect((await reportMessage(churchId, 'cy', 'general', deleted.id)).status).toBe(404)
    expect((await reportMessage(churchId, 'cy', 'general', removed.id)).status).toBe(404)

    expect(expo.pushes()).toEqual([])
    expect((await readReports(churchId, 'ana')).reports).toEqual([])
  })

  it('answers 404 to a person outside a private channel, and pushes no one', async () => {
    const { expo, churchId } = await churchWithDevices([staff])
    const message = await postMessage(churchId, 'ben', 'staff', 'Staff only')
    await expo.waitForPushes(3)

    expect((await reportMessage(churchId, 'gus', 'staff', message.id)).status).toBe(404)

    expect(reportPushes(expo)).toEqual([])
    expect((await readReports(churchId, 'ana')).reports).toEqual([])
  })

  it("answers 404 for another church's message of the same IDs", async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const other = await seedChurch({ people: EVERYONE, channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Church A')

    expect((await reportMessage(other.churchId, 'cy', 'general', message.id)).status).toBe(404)

    expect(expo.pushes()).toEqual([])
  })

  it('answers 401 without an identity, and 405 for a method other than POST', async () => {
    const { churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Still here')
    const path = `/channels/general/messages/${message.id}/reports`

    expect(
      (await exports.default.fetch(`https://phon.test${path}`, { method: 'POST' })).status,
    ).toBe(401)
    expect((await asMember(churchId, 'cy', path, { method: 'GET' })).status).toBe(405)
    expect((await asMember(churchId, 'ana', '/reports', { method: 'POST' })).status).toBe(405)
  })
})

describe('the open reports list', () => {
  it('lists open reports newest first, with names and the message', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const first = await postMessage(churchId, 'ben', 'general', 'First unkind thing')
    const second = await postMessage(churchId, 'dee', 'general', 'Second unkind thing')
    expect((await reportMessage(churchId, 'cy', 'general', first.id)).status).toBe(204)
    expect((await reportMessage(churchId, 'ben', 'general', second.id)).status).toBe(204)

    const { reports } = await readReports(churchId, 'fay')

    expect(reports).toEqual([
      {
        reportId: expect.any(String),
        channelId: 'general',
        channelName: 'general',
        reporterName: 'Ben Okafor',
        reportedAt: expect.any(String),
        authorId: 'dee',
        authorName: 'Dee Mensah',
        message: second,
      },
      {
        reportId: expect.any(String),
        channelId: 'general',
        channelName: 'general',
        reporterName: 'Cy Park',
        reportedAt: expect.any(String),
        authorId: 'ben',
        authorName: 'Ben Okafor',
        message: first,
      },
    ])
    expect(await readReports(churchId, 'ana')).toEqual({ reports })
  })

  it('shows an admin a message removed since, marked, and a chat admin none', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect((await removeMessage(churchId, 'fay', 'general', message.id)).status).toBe(204)

    expect((await readReports(churchId, 'ana')).reports).toMatchObject([
      { authorId: 'ben', message: { ...message, deleted: { by: 'fay' } } },
    ])
    expect((await readReports(churchId, 'fay')).reports).toMatchObject([
      { authorId: 'ben', message: null },
    ])
  })

  it('records an admin reading a report from a private channel they are not in', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [staff, general] })
    const staffOnly = await postMessage(churchId, 'ben', 'staff', 'Staff only, and unkind')
    const open = await postMessage(churchId, 'ben', 'general', 'Open, and unkind')
    expect((await reportMessage(churchId, 'cy', 'staff', staffOnly.id)).status).toBe(204)
    expect((await reportMessage(churchId, 'cy', 'general', open.id)).status).toBe(204)
    expect((await readOversightLog(churchId, 'hal')).views).toEqual([])

    const before = new Date().toISOString()
    const { reports } = await readReports(churchId, 'ana')
    const after = new Date().toISOString()

    expect(reports.map((report) => report.message?.body)).toEqual([
      'Open, and unkind',
      'Staff only, and unkind',
    ])
    const { views } = await readOversightLog(churchId, 'hal')
    expect(views).toEqual([
      {
        viewId: expect.any(String),
        adminName: 'Ana Ortiz',
        channelId: 'staff',
        channelName: 'Staff',
        openedAt: expect.any(String),
      },
    ])
    const openedAt = views[0]?.openedAt ?? ''
    expect(openedAt >= before && openedAt <= after).toBe(true)
  })

  it('records nothing for a chat admin in the private channel, or a list with none from it', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [staff, general] })
    const staffOnly = await postMessage(churchId, 'ben', 'staff', 'Staff only, and unkind')
    const open = await postMessage(churchId, 'ben', 'general', 'Open, and unkind')
    expect((await reportMessage(churchId, 'cy', 'general', open.id)).status).toBe(204)

    expect((await readReports(churchId, 'ana')).reports).toHaveLength(1)

    expect((await reportMessage(churchId, 'cy', 'staff', staffOnly.id)).status).toBe(204)
    expect((await readReports(churchId, 'fay')).reports).toHaveLength(2)

    expect((await readOversightLog(churchId, 'hal')).views).toEqual([])
  })

  it('reads a channel while another waits, and none before its own look is recorded', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [staff, general] })
    for (const channelId of ['staff', 'general']) {
      const message = await postMessage(churchId, 'ben', channelId, 'Something unkind')
      expect((await reportMessage(churchId, 'cy', channelId, message.id)).status).toBe(204)
    }
    const expected = await readReports(churchId, 'ana')
    const { promise: opened, resolve: open } = Promise.withResolvers<void>()
    const directory = env.CHURCH_DIRECTORY.getByName(churchId)
    // The newest report is general's, so its channel comes first.
    let bindings = envWithDirectory(
      churchId,
      passThrough(directory, {
        openChannel: async (identity: Identity, channelId: string) => {
          if (channelId === 'general') await opened
          return directory.openChannel(identity, channelId)
        },
      }),
    )
    const read: string[] = []
    for (const channelId of ['staff', 'general']) {
      const objectName = channelObjectName(churchId, channelId)
      const channel = env.CHANNEL.getByName(objectName)
      const watched = passThrough(channel, {
        messagesById: async (...args: Parameters<typeof channel.messagesById>) => {
          read.push(channelId)
          return channel.messagesById(...args)
        },
      })
      bindings = envWithChannel(objectName, watched, bindings)
    }

    const response = requestWith(bindings, churchId, 'ana', '/reports')
    try {
      await vi.waitFor(() => expect(read).toEqual(['staff']), { timeout: 3000 })
    } finally {
      open()
      await response
    }

    expect(read).toEqual(['staff', 'general'])
    expect(await (await response).json()).toEqual(expected)
  })

  it("records the looks at several private channels in the list's order", async () => {
    const ids = ['staff', 'elders', 'care']
    const { churchId } = await seedChurch({
      people: EVERYONE,
      channels: ids.map((channelId) => ({ ...staff, channelId, name: channelId })),
    })
    for (const channelId of ids) {
      const message = await postMessage(churchId, 'ben', channelId, 'Something unkind')
      expect((await reportMessage(churchId, 'cy', channelId, message.id)).status).toBe(204)
    }

    const bindings = envWithUnorderedDirectoryStubs(churchId)
    const response = await requestWith(bindings, churchId, 'ana', '/reports')

    const { reports } = (await response.json()) as ReportList
    expect(reports.map(({ channelId }) => channelId)).toEqual(['care', 'elders', 'staff'])
    // The log is newest first, so the first channel looked at comes last.
    const { views } = await readOversightLog(churchId, 'hal')
    expect(views.map(({ channelId }) => channelId)).toEqual(['staff', 'elders', 'care'])
  })

  it('answers 403 to a member', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })

    expect((await asMember(churchId, 'cy', '/reports')).status).toBe(403)
  })
})

/** Reads the closed reports as the caller, through `GET /reports/closed`. */
function closedReports(churchId: string, callerId: string) {
  return asMember(churchId, callerId, '/reports/closed')
}

describe('who reported a message', () => {
  it.each([
    ['a chat admin', 'fay'],
    ['an admin', 'hal'],
  ])(
    'is kept from %s who wrote it, and shown to every other moderator',
    async (_label, authorId) => {
      const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
      const message = await postMessage(churchId, authorId, 'general', 'Something unkind')
      expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

      const answer = await asMember(churchId, authorId, '/reports')
      const body = await answer.text()

      expect((JSON.parse(body) as ReportList).reports).toMatchObject([
        { authorId, reporterName: 'a member', message: { id: message.id } },
      ])
      expect(body).not.toMatch(/"cy"|Cy Park/)
      for (const moderator of ['ana', 'fay', 'gus', 'hal'].filter((id) => id !== authorId)) {
        expect((await readReports(churchId, moderator)).reports, moderator).toMatchObject([
          { reporterName: 'Cy Park' },
        ])
      }
    },
  )

  it('is kept from an admin who wrote it once the report is closed, on that report alone', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const halsMessage = await postMessage(churchId, 'hal', 'general', 'Something unkind')
    const bensMessage = await postMessage(churchId, 'ben', 'general', 'Something else')
    for (const { id } of [halsMessage, bensMessage]) {
      expect((await reportMessage(churchId, 'cy', 'general', id)).status).toBe(204)
    }
    for (const { reportId } of (await readReports(churchId, 'ana')).reports) {
      expect((await closeReport(churchId, 'ana', reportId)).status).toBe(204)
    }

    const reporters = async (callerId: string) => {
      const { reports } = (await (await closedReports(churchId, callerId)).json()) as ReportList
      return Object.fromEntries(reports.map((report) => [report.authorId, report.reporterName]))
    }

    expect(await reporters('hal')).toEqual({ hal: 'a member', ben: 'Cy Park' })
    expect(await reporters('ana')).toEqual({ hal: 'Cy Park', ben: 'Cy Park' })
  })
})

describe('closing a report about your own message', () => {
  it.each([
    ['a chat admin', 'fay'],
    ['an admin', 'hal'],
  ])('is refused to %s, and the report stays open for everyone', async (_label, authorId) => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const message = await postMessage(churchId, authorId, 'general', 'Something unkind')
    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)
    const [report] = (await readReports(churchId, authorId)).reports

    expect((await closeReport(churchId, authorId, report?.reportId ?? '')).status).toBe(403)

    for (const moderator of ['ana', 'fay', 'gus', 'hal']) {
      const { reports } = await readReports(churchId, moderator)
      expect(
        reports.map(({ reportId }) => reportId),
        moderator,
      ).toEqual([report?.reportId])
    }
  })
})

describe('the closed reports list', () => {
  it('lets an admin read each closed report and who closed it, newest closed first', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const first = await postMessage(churchId, 'ben', 'general', 'First unkind thing')
    const second = await postMessage(churchId, 'dee', 'general', 'Second unkind thing')
    expect((await reportMessage(churchId, 'cy', 'general', first.id)).status).toBe(204)
    expect((await reportMessage(churchId, 'cy', 'general', second.id)).status).toBe(204)
    const [newest, oldest] = (await readReports(churchId, 'ana')).reports
    // Closed in the other order from how they were filed, so the list's order is the closes'.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const start = Date.now()
      vi.setSystemTime(start)
      expect((await closeReport(churchId, 'fay', newest?.reportId ?? '')).status).toBe(204)
      vi.setSystemTime(start + 1000)
      expect((await closeReport(churchId, 'gus', oldest?.reportId ?? '')).status).toBe(204)
    } finally {
      vi.useRealTimers()
    }

    const response = await closedReports(churchId, 'hal')

    expect(response.status).toBe(200)
    const { reports } = (await response.json()) as {
      reports: Array<{ reportId: string; closedById: string; closedByName: string }>
    }
    expect(reports).toEqual([
      {
        ...oldest,
        closedAt: expect.any(String),
        closedById: 'gus',
        closedByName: 'Gus Lindqvist',
      },
      {
        ...newest,
        closedAt: expect.any(String),
        closedById: 'fay',
        closedByName: 'Fay Okafor',
      },
    ])
  })

  it("shows an admin a private channel's message removed since, marked, and records the look", async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [staff, general] })
    const message = await postMessage(churchId, 'ben', 'staff', 'Staff only, and unkind')
    expect((await reportMessage(churchId, 'cy', 'staff', message.id)).status).toBe(204)
    const [report] = (await readReports(churchId, 'fay')).reports
    expect((await removeMessage(churchId, 'fay', 'staff', message.id)).status).toBe(204)
    expect((await closeReport(churchId, 'fay', report?.reportId ?? '')).status).toBe(204)
    expect((await readOversightLog(churchId, 'hal')).views).toEqual([])

    const { reports } = (await (await closedReports(churchId, 'hal')).json()) as {
      reports: unknown[]
    }

    expect(reports).toMatchObject([
      { channelId: 'staff', message: { ...message, deleted: { by: 'fay' } }, closedById: 'fay' },
    ])
    expect((await readOversightLog(churchId, 'hal')).views).toMatchObject([
      { adminName: 'Hal Brook', channelId: 'staff' },
    ])
  })

  it('answers 403 to a chat admin and a member, and lists no open report', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect((await closedReports(churchId, 'fay')).status).toBe(403)
    expect((await closedReports(churchId, 'cy')).status).toBe(403)
    expect(await (await closedReports(churchId, 'ana')).json()).toEqual({ reports: [] })
  })
})

describe('closing a report', () => {
  it('takes it off the list for every moderator', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [general] })
    const first = await postMessage(churchId, 'ben', 'general', 'First unkind thing')
    const second = await postMessage(churchId, 'dee', 'general', 'Second unkind thing')
    expect((await reportMessage(churchId, 'cy', 'general', first.id)).status).toBe(204)
    expect((await reportMessage(churchId, 'cy', 'general', second.id)).status).toBe(204)
    const [newest, oldest] = (await readReports(churchId, 'ana')).reports

    expect((await closeReport(churchId, 'fay', newest?.reportId ?? '')).status).toBe(204)

    expect(await readReports(churchId, 'ana')).toEqual({ reports: [oldest] })
    expect(await readReports(churchId, 'gus')).toEqual({ reports: [oldest] })
    expect((await closeReport(churchId, 'ana', newest?.reportId ?? '')).status).toBe(404)
  })

  it('lets the reporter report the message again once their report is closed', async () => {
    const { expo, churchId } = await churchWithDevices([general])
    const message = await postMessage(churchId, 'ben', 'general', 'Something unkind')
    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)
    const [report] = (await readReports(churchId, 'ana')).reports
    expect((await closeReport(churchId, 'ana', report?.reportId ?? '')).status).toBe(204)

    expect((await reportMessage(churchId, 'cy', 'general', message.id)).status).toBe(204)

    expect(expo.pushes()).toHaveLength(8)
    expect((await readReports(churchId, 'ana')).reports).toHaveLength(1)
  })

  it('answers 403 to a member, 404 for an unknown report or one a chat admin cannot see', async () => {
    const { churchId } = await seedChurch({ people: EVERYONE, channels: [staff] })
    const message = await postMessage(churchId, 'ben', 'staff', 'Staff only')
    expect((await reportMessage(churchId, 'cy', 'staff', message.id)).status).toBe(204)
    const [report] = (await readReports(churchId, 'ana')).reports
    const reportId = report?.reportId ?? ''

    expect((await closeReport(churchId, 'cy', reportId)).status).toBe(403)
    expect((await closeReport(churchId, 'gus', reportId)).status).toBe(404)
    expect((await closeReport(churchId, 'ana', 'no-such-report')).status).toBe(404)
    expect((await asMember(churchId, 'ana', `/reports/${reportId}/close`)).status).toBe(405)

    expect((await readReports(churchId, 'ana')).reports).toEqual([report])
  })
})
