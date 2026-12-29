import { describe, expect, it } from 'vitest'
import { readMe, seedChurch } from './support/church.ts'
import { setFlagVar, turnFlag } from './support/flags.ts'

// Pure `readFlag` coercion rules live in `test/unit/pure.test.ts`. This verifies `GET /me` wires
// the flag registry vars through the Worker bindings.

describe('sending flags to the app on GET /me', () => {
  it('sends each flag from its wrangler boolean var', async () => {
    const { churchId } = await seedChurch({
      people: [{ personId: 'ben', name: 'Ben Okafor' }],
      channels: [],
    })

    turnFlag('ops_gif_search', true)
    expect((await readMe(churchId, 'ben')).flags).toEqual({
      ops_gif_search: true,
      release_push_taps: false,
    })

    turnFlag('ops_gif_search', false)
    turnFlag('release_push_taps', true)
    expect((await readMe(churchId, 'ben')).flags).toEqual({
      ops_gif_search: false,
      release_push_taps: true,
    })
  })

  // A flip is a commit (eng-pipeline#87): the var is a JSON boolean in wrangler.jsonc, so a
  // missing var or text set outside git, such as a dashboard variable, turns nothing on.
  it('sends the registry default when the var is missing or not a JSON boolean', async () => {
    const { churchId } = await seedChurch({
      people: [{ personId: 'ben', name: 'Ben Okafor' }],
      channels: [],
    })

    for (const value of [undefined, 'true']) {
      setFlagVar('ops_gif_search', value)
      expect((await readMe(churchId, 'ben')).flags, String(value)).toMatchObject({
        ops_gif_search: false,
      })
    }
  })
})
