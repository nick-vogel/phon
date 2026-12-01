import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_THEME, type ResolvedTheme, resolveTheme } from '../src/theme/theme.ts'
import { REACTION_PILL_COLOURS } from '../src/ui/reaction-pill-colours.ts'

// What this test cannot observe, and the Simulator walk that covers it: it holds each pill
// state's token pair to the theme's contrast report, not the colours a finger sees. The pressed
// colour while a finger is down, the pills at the largest accessibility text size, and the row's
// alignment and wrapping are for the Simulator walk, in light and dark mode.

/** WCAG 1.4.11: an edge that carries meaning needs 3:1 against what is around it. */
const NON_TEXT = 3

/** The contrast report's entry for one pair, failing when the theme module does not check it. */
function pair(theme: ResolvedTheme, foreground: string, background: string) {
  const found = theme.contrast.find(
    (entry) => entry.foreground === foreground && entry.background === background,
  )
  assert.ok(found, `${foreground} on ${background} is not in the ${theme.mode} contrast report`)
  return found
}

for (const choice of ['light', 'dark'] as const) {
  const theme = resolveTheme({ church: DEFAULT_THEME, choice, scheme: null })

  describe(`the reaction pills in ${choice} mode`, () => {
    for (const state of ['unchosen', 'chosen', 'pressed'] as const) {
      it(`draws the count on a ${state} pill at AA on its surface`, () => {
        const { count, surface } = REACTION_PILL_COLOURS[state]
        const entry = pair(theme, count, surface)
        assert.ok(entry.passesAA, `${count} on ${surface} is ${entry.ratio}:1`)
      })
    }

    it("draws the member's own pill's outline at 3:1 or more on the background", () => {
      const { outline } = REACTION_PILL_COLOURS.chosen
      const entry = pair(theme, outline, 'background')
      assert.ok(entry.ratio >= NON_TEXT, `${outline} on background is ${entry.ratio}:1`)
    })
  })
}

describe('the reaction pill colours', () => {
  it("draw another person's pill on the muted surface, the member's own in the light accent fill with the accent outline, and a pressed one on the accent surface", () => {
    assert.deepEqual(REACTION_PILL_COLOURS, {
      unchosen: { surface: 'muted', count: 'foreground' },
      chosen: { surface: 'primarySoft', outline: 'primaryText', count: 'foreground' },
      pressed: { surface: 'accent', count: 'accentForeground' },
    })
  })
})
