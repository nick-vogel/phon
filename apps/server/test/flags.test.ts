import { describe, expect, it } from 'vitest'
import { readFlag } from '../src/flags.ts'
import { readMe, seedChurch } from './support/church.ts'
import { turnFlag } from './support/flags.ts'

const ben = { personId: 'ben', name: 'Ben Okafor' }

function envWith(vars: Record<string, unknown>): Env {
  return vars as unknown as Env
}

describe('reading a flag', () => {
  it.each([
    ['a JSON true', true],
    ['the dashboard text "true"', 'true'],
  ])('reads %s as on', (_label, value) => {
    expect(readFlag(envWith({ FLAG_OPS_GIF_SEARCH: value }), 'ops_gif_search')).toBe(true)
  })

  it.each([
    ['a JSON false', false],
    ['the dashboard text "false"', 'false'],
    ['a missing var', undefined],
    ['any other text', 'yes'],
    ['a number', 1],
  ])('reads %s as off, the registry default of ops_gif_search', (_label, value) => {
    expect(readFlag(envWith({ FLAG_OPS_GIF_SEARCH: value }), 'ops_gif_search')).toBe(false)
  })
})

describe('sending flags to the app', () => {
  it('sends ops_gif_search off on GET /me at the registry default', async () => {
    const { churchId } = await seedChurch({ people: [ben], channels: [] })

    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: false })
  })

  it('sends ops_gif_search on on GET /me when its var is on', async () => {
    const { churchId } = await seedChurch({ people: [ben], channels: [] })
    turnFlag('ops_gif_search', true)

    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: true })
  })
})
