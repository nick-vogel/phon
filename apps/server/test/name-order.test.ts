import type { PeopleList } from '@phon/api-types'
import { expect, it } from 'vitest'
import {
  applyRoster,
  asMember,
  listChannels,
  listGroupTypes,
  readChannelPeople,
  readPeopleWithoutBirthdate,
  seedChurch,
} from './support/church.ts'

// phon#110, phon#111: SQLite's default order puts every lowercase and accented first letter after
// "Z". The IDs run against the names, so only a sort by name passes, except for the two rows of one
// name, which list in ID order.
const people = [
  { personId: '1', name: 'Zion Adeyemi', role: 'admin' as const },
  { personId: '2', name: 'Élodie Marchand' },
  { personId: '3', name: 'emma Quist' },
  { personId: '4', name: 'dara Lindqvist' },
  { personId: '6', name: 'Ana Ortiz' },
  { personId: '5', name: 'Ana Ortiz' },
]
const PEOPLE_IN_ORDER = ['5', '6', '4', '2', '3', '1']

it('lists channels in alphabetical order, whatever the case or accent of the first letter', async () => {
  const { churchId } = await seedChurch({
    people,
    channels: [
      { channelId: '1', name: 'Zebra', kind: 'open' },
      { channelId: '2', name: 'youth', kind: 'open' },
      { channelId: '3', name: 'Équipe', kind: 'open' },
      { channelId: '4', name: 'Band', kind: 'open' },
    ],
  })

  const { channels } = await listChannels(churchId, '1')

  expect(channels.map(({ name }) => name)).toEqual(['Band', 'Équipe', 'youth', 'Zebra'])
})

it('lists people in alphabetical order, whatever the case or accent of the first letter', async () => {
  const { churchId } = await seedChurch({
    people,
    channels: [{ channelId: 'general', name: 'general', kind: 'open' }],
  })

  const response = await asMember(churchId, '1', '/people')
  expect(response.status).toBe(200)
  const listed = (await response.json()) as PeopleList
  const reachable = await readChannelPeople(churchId, '1', 'general')

  expect(listed.people.map(({ personId }) => personId)).toEqual(PEOPLE_IN_ORDER)
  expect(reachable.people.map(({ personId }) => personId)).toEqual(PEOPLE_IN_ORDER)
})

it('lists the people without a birthdate in the same alphabetical order', async () => {
  const { churchId } = await seedChurch({
    people: people.map((person) => ({ ...person, birthdate: null })),
    channels: [],
  })

  const listed = await readPeopleWithoutBirthdate(churchId, '1')

  expect(listed.people.map(({ personId }) => personId)).toEqual(PEOPLE_IN_ORDER)
})

it('lists group types in alphabetical order, whatever the case or accent of the first letter', async () => {
  const { churchId } = await seedChurch({ people, channels: [] })
  await applyRoster(churchId, [], {
    groupTypes: [
      { groupTypeId: '1', name: 'Zone groups' },
      { groupTypeId: '2', name: 'small groups' },
      { groupTypeId: '3', name: 'Études bibliques' },
      { groupTypeId: '4', name: 'Classes' },
    ],
  })

  const { groupTypes } = await listGroupTypes(churchId, '1')

  expect(groupTypes.map(({ name }) => name)).toEqual([
    'Classes',
    'Études bibliques',
    'small groups',
    'Zone groups',
  ])
})
