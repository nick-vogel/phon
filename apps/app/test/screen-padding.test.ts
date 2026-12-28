import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { headerlessPadding } from '../src/ui/screen-padding.ts'

// A headerless screen draws from the very top of the phone to the very bottom, so it has to keep
// its scrolling content out of the status bar and the home indicator itself. Whether the sign-in
// screen then reads clear at AX5 is for the Simulator walk; a Node test cannot see it.
describe('the padding of a headerless screen', () => {
  it('keeps the scroll view below the status bar and its content clear of the home indicator', () => {
    assert.deepEqual(headerlessPadding(24, { top: 59, bottom: 34 }), {
      frame: { paddingTop: 59 },
      content: { paddingTop: 24, paddingBottom: 58, paddingHorizontal: 24 },
    })
  })
})
