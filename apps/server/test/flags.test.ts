import { describe, expect, it } from 'vitest'
import { readMe, seedChurch } from './support/church.ts'
import { setFlagVar, turnFlag } from './support/flags.ts'

const ben = { personId: 'ben', name: 'Ben Okafor' }

async function church() {
  return (await seedChurch({ people: [ben], channels: [] })).churchId
}

describe('sending flags to the app on GET /me', () => {
  it.each([
    ['on', true],
    ['off', false],
  ])('sends ops_gif_search %s while its var is %s', async (_label, on) => {
    const churchId = await church()
    turnFlag('ops_gif_search', on)

    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: on })
  })

  // A flip is a commit (eng-pipeline#87): the var is a JSON boolean in wrangler.jsonc, so text
  // set outside git, such as a dashboard variable, turns nothing on.
  it.each([
    ['missing', undefined],
    ['the text "true"', 'true'],
    ['a number', 1],
  ])(
    'sends ops_gif_search off, its registry default, while its var is %s',
    async (_label, value) => {
      const churchId = await church()
      setFlagVar('ops_gif_search', value)

      expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: false })
    },
  )
})
