import { describe, expect, it } from 'vitest'
import { readMe, seedChurch } from './support/church.ts'
import { setFlagVar, turnFlag } from './support/flags.ts'

// Pure `readFlag` coercion rules live in `test/unit/pure.test.ts`. This verifies `GET /me` wires
// the flag registry vars through the Worker bindings.

describe('sending flags to the app on GET /me', () => {
  it('sends each flag from its wrangler var and falls back to default for non-booleans', async () => {
    const { churchId } = await seedChurch({
      people: [{ personId: 'ben', name: 'Ben Okafor' }],
      channels: [],
    })

    turnFlag('ops_gif_search', true)
    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: true })

    turnFlag('ops_gif_search', false)
    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: false })

    setFlagVar('ops_gif_search', 'true')
    expect((await readMe(churchId, 'ben')).flags).toEqual({ ops_gif_search: false })
  })
})
