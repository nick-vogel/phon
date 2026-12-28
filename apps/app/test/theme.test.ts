import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  appearanceAt,
  appearanceIndex,
  colorSchemeOverride,
  parseAppearanceChoice,
} from '../src/theme/appearance-choices.ts'
import { headerOptions, navigationColours } from '../src/theme/header-options.ts'
import {
  type BaseName,
  type ChurchTheme,
  type ColourTokens,
  DEFAULT_THEME,
  type ResolvedTheme,
  resolveTheme,
} from '../src/theme/theme.ts'
import { BANNER_COLOURS } from '../src/ui/banner-colours.ts'
import { BUTTON_COLOURS, type ButtonVariant, FIELD_COLOURS } from '../src/ui/control-colours.ts'
import {
  CHANNEL_BADGE_COLOURS,
  LIST_ROW_COLOURS,
  SECTION_COLOURS,
} from '../src/ui/list-row-colours.ts'
import { REACTION_PILL_COLOURS } from '../src/ui/reaction-pill-colours.ts'
import {
  GIF_PICKER_COLOURS,
  MENTION_LIST_COLOURS,
  ONE_TIME_SCREEN_COLOURS,
  REACTORS_SHEET_COLOURS,
} from '../src/ui/screen-colours.ts'

const BASE_NAMES: BaseName[] = ['neutral', 'stone', 'zinc', 'mauve', 'olive', 'mist', 'taupe']

const COLOUR_TOKENS = [
  'background',
  'foreground',
  'card',
  'cardForeground',
  'popover',
  'popoverForeground',
  'primary',
  'primaryForeground',
  'secondary',
  'secondaryForeground',
  'muted',
  'mutedForeground',
  'accent',
  'accentForeground',
  'destructive',
  'border',
  'input',
  'ring',
  'primaryText',
  'mention',
  'primarySoft',
] as const

// What these tests cannot observe: how colours look on a phone screen or whether a control looks
// right to a finger; a Simulator/device walk covers visual rendering.
const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i
// WCAG 2.1 SC 1.4.11 Non-text Contrast (3:1 minimum for UI components and graphical objects).
const NON_TEXT_CONTRAST = 3
// WCAG 2.1 SC 1.4.3 Contrast, for body text.
const TEXT_CONTRAST = 4.5
const BUTTON_VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'plain']

type Token = keyof ColourTokens

function onBase(base: BaseName): ChurchTheme {
  return { ...DEFAULT_THEME, base }
}

/** The WCAG 2 contrast ratio of two opaque `#rrggbb` colours. */
function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (lighter + 0.05) / (darker + 0.05)
}

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

describe('resolving a church theme', () => {
  it('resolves every base in both modes to valid hex tokens with distinct light and dark surfaces', () => {
    for (const base of BASE_NAMES) {
      const light = resolveTheme({ church: onBase(base), choice: 'light', scheme: 'light' })
      const dark = resolveTheme({ church: onBase(base), choice: 'dark', scheme: 'dark' })
      for (const resolved of [light, dark]) {
        for (const token of COLOUR_TOKENS) {
          assert.match(resolved.tokens[token], HEX, `${base} ${resolved.mode} ${token}`)
        }
      }
      assert.equal(light.mode, 'light')
      assert.equal(dark.mode, 'dark')
      assert.notEqual(light.tokens.background, dark.tokens.background)
      assert.notEqual(light.tokens.foreground, dark.tokens.foreground)
    }
  })

  it('chooses mode from explicit Light/Dark override or falls back to phone scheme and light default', () => {
    const church = DEFAULT_THEME
    assert.equal(resolveTheme({ church, choice: 'dark', scheme: 'light' }).mode, 'dark')
    assert.equal(resolveTheme({ church, choice: 'light', scheme: 'dark' }).mode, 'light')
    assert.equal(resolveTheme({ church, choice: 'system', scheme: 'dark' }).mode, 'dark')
    assert.equal(resolveTheme({ church, choice: 'system', scheme: 'light' }).mode, 'light')
    for (const scheme of [null, undefined, 'unspecified'] as const) {
      assert.equal(resolveTheme({ church, choice: 'system', scheme }).mode, 'light', String(scheme))
    }
  })

  it('derives primarySoft from the church accent rather than a fixed neutral tint', () => {
    const custom: ChurchTheme = {
      ...DEFAULT_THEME,
      accent: { ...DEFAULT_THEME.accent, fill: '#b91c1c' },
    }
    for (const mode of ['light', 'dark'] as const) {
      const base = resolveTheme({ church: DEFAULT_THEME, choice: mode, scheme: mode })
      const themed = resolveTheme({ church: custom, choice: mode, scheme: mode })
      assert.notEqual(themed.tokens.primarySoft, base.tokens.primarySoft)
      assert.notEqual(themed.tokens.primarySoft, themed.tokens.background)
      assert.notEqual(themed.tokens.primarySoft, themed.tokens.primary)
    }
  })

  it('parses stored appearance choices and defaults unknown values to system', () => {
    assert.equal(parseAppearanceChoice('light'), 'light')
    assert.equal(parseAppearanceChoice('dark'), 'dark')
    for (const unknown of [null, 'system', 'Dark', '']) {
      assert.equal(parseAppearanceChoice(unknown), 'system', String(unknown))
    }
  })

  it('round-trips every appearance choice through its segment index and maps out-of-range indices to system', () => {
    const choices = ['system', 'light', 'dark'] as const
    const indices = choices.map(appearanceIndex)
    assert.equal(new Set(indices).size, choices.length)
    for (const choice of choices) {
      assert.equal(appearanceAt(appearanceIndex(choice)), choice)
    }
    for (const bad of [-1, 3, Number.NaN]) {
      assert.equal(appearanceAt(bad), 'system', String(bad))
    }
  })

  it('maps each appearance choice to its native colour scheme override', () => {
    assert.equal(colorSchemeOverride('system'), 'auto')
    assert.equal(colorSchemeOverride('light'), 'light')
    assert.equal(colorSchemeOverride('dark'), 'dark')
  })

  it('scales icon sizes with fontScale to whole points while keeping headerIconSize, type and spacing unchanged', () => {
    const base = resolveTheme({ church: DEFAULT_THEME, choice: 'light', scheme: null })
    const large = resolveTheme({
      church: DEFAULT_THEME,
      choice: 'light',
      scheme: null,
      fontScale: 2,
    })
    assert.equal(large.tokens.iconSize.sm, base.tokens.iconSize.sm * 2)
    assert.equal(large.tokens.iconSize.md, base.tokens.iconSize.md * 2)
    assert.equal(large.tokens.iconSize.lg, base.tokens.iconSize.lg * 2)
    assert.equal(large.tokens.headerIconSize, base.tokens.headerIconSize)
    assert.deepEqual(large.tokens.type, base.tokens.type)
    assert.deepEqual(large.tokens.spacing, base.tokens.spacing)

    const fractional = resolveTheme({
      church: DEFAULT_THEME,
      choice: 'light',
      scheme: null,
      fontScale: 1.15,
    })
    for (const size of Object.values(fractional.tokens.iconSize)) {
      assert.equal(Number.isInteger(size), true)
    }
  })
})

describe('WCAG AA and non-text contrast across all UI surfaces', () => {
  const light = resolveTheme({ church: DEFAULT_THEME, choice: 'light', scheme: 'light' })
  const dark = resolveTheme({ church: DEFAULT_THEME, choice: 'dark', scheme: 'dark' })
  const modes = [light, dark] as const

  const checkAA = (resolved: ResolvedTheme, fg: Token, bg: Token, label: string) => {
    const ratio = contrastRatio(resolved.tokens[fg], resolved.tokens[bg])
    assert.ok(
      ratio >= TEXT_CONTRAST,
      `${resolved.mode} ${label}: ${fg} on ${bg} (${ratio.toFixed(2)}:1)`,
    )
  }

  const checkNonText = (resolved: ResolvedTheme, fg: Token, bg: Token, label: string) => {
    const ratio = contrastRatio(resolved.tokens[fg], resolved.tokens[bg])
    assert.ok(
      ratio >= NON_TEXT_CONTRAST,
      `${resolved.mode} ${label}: ${fg} on ${bg} (${ratio.toFixed(2)}:1)`,
    )
  }

  it('works out the ratio of known colours', () => {
    assert.equal(contrastRatio('#000000', '#ffffff').toFixed(2), '21.00')
    assert.equal(contrastRatio('#ff0000', '#ffffff').toFixed(2), '4.00')
    assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54')
  })

  it('fails text below 4.5:1', () => {
    assert.throws(() => checkAA(light, 'mutedForeground', 'muted', 'muted text on muted'), {
      code: 'ERR_ASSERTION',
    })
  })

  it('passes AA contrast for core theme and chat surfaces in both modes', () => {
    for (const resolved of modes) {
      checkAA(resolved, 'primaryForeground', 'primary', 'primary button/bubble')
      checkAA(resolved, 'primaryText', 'background', 'accent text on background')
      checkAA(resolved, 'foreground', 'muted', 'incoming bubble')
      checkAA(resolved, 'foreground', 'mention', 'mention tint')
      checkAA(resolved, 'mutedForeground', 'card', 'composer placeholder')
    }
  })

  it('passes AA contrast for one-time and overlay screens in both modes', () => {
    for (const resolved of modes) {
      for (const [screen, { surface, ...drawn }] of [
        ['one-time screen', ONE_TIME_SCREEN_COLOURS],
        ['GIF picker', GIF_PICKER_COLOURS],
        ['mention list', MENTION_LIST_COLOURS],
        ['who-reacted sheet', REACTORS_SHEET_COLOURS],
      ] as const) {
        for (const [part, fg] of Object.entries(drawn)) {
          checkAA(resolved, fg, surface, `${screen} ${part}`)
        }
      }
    }
  })

  it('passes AA contrast for notice banners in both modes', () => {
    for (const resolved of modes) {
      checkAA(resolved, BANNER_COLOURS.text, BANNER_COLOURS.surface, 'banner text')
      checkAA(resolved, BANNER_COLOURS.icon, BANNER_COLOURS.surface, 'banner icon')
      checkAA(resolved, BANNER_COLOURS.actionLabel, BANNER_COLOURS.action, 'banner action')
    }
  })

  it('passes AA text and 3:1 non-text contrast for buttons and fields in both modes', () => {
    for (const resolved of modes) {
      for (const variant of BUTTON_VARIANTS) {
        const { label, surface } = BUTTON_COLOURS[variant]
        checkAA(resolved, label, surface, `${variant} button`)
      }
      checkAA(resolved, FIELD_COLOURS.text, FIELD_COLOURS.surface, 'field text')
      checkAA(resolved, FIELD_COLOURS.placeholder, FIELD_COLOURS.surface, 'field placeholder')
      checkNonText(resolved, FIELD_COLOURS.border, FIELD_COLOURS.surface, 'field border')
    }
  })

  it('passes AA text and 3:1 non-text contrast for list rows, badges, and sections in both modes', () => {
    for (const resolved of modes) {
      for (const part of [
        'title',
        'subtitle',
        'value',
        'action',
        'destructive',
        'mutedTitle',
      ] as const) {
        checkAA(resolved, LIST_ROW_COLOURS[part], LIST_ROW_COLOURS.surface, `list row ${part}`)
      }
      checkAA(resolved, LIST_ROW_COLOURS.pressedText, LIST_ROW_COLOURS.pressed, 'list row pressed')
      checkAA(resolved, CHANNEL_BADGE_COLOURS.text, CHANNEL_BADGE_COLOURS.fill, 'channel badge')
      for (const part of ['mark', 'glyph'] as const) {
        checkNonText(resolved, LIST_ROW_COLOURS[part], LIST_ROW_COLOURS.surface, `list row ${part}`)
      }
      for (const part of ['header', 'note', 'error'] as const) {
        checkAA(resolved, SECTION_COLOURS[part], SECTION_COLOURS.surface, `section ${part}`)
      }
    }
  })

  it('passes AA text and 3:1 outline contrast for reaction pills in both modes', () => {
    for (const resolved of modes) {
      for (const state of ['unchosen', 'chosen', 'pressed'] as const) {
        const { count, surface } = REACTION_PILL_COLOURS[state]
        checkAA(resolved, count, surface, `reaction pill ${state}`)
      }
      checkNonText(
        resolved,
        REACTION_PILL_COLOURS.chosen.outline,
        'background',
        'chosen reaction pill outline',
      )
    }
  })
})

describe('native header, navigation, and chat theme wiring', () => {
  // The native stack header renders in UIKit/Android outside React; only a device or Simulator
  // shows the chrome itself. This checks the options handed to React Navigation.
  it('wires native stack header style and stack background to each resolved mode', () => {
    for (const mode of ['light', 'dark'] as const) {
      const { tokens } = resolveTheme({ church: DEFAULT_THEME, choice: mode, scheme: 'light' })
      assert.equal(headerOptions(mode, tokens).headerUserInterfaceStyle, mode)
      assert.equal(navigationColours(tokens).background, tokens.background)
    }
  })

  it('turns chat wallpaper and outgoing bubble gradient off in both modes', () => {
    const light = resolveTheme({ church: DEFAULT_THEME, choice: 'light', scheme: null })
    for (const theme of [light.chat.theme, light.chat.darkTheme]) {
      assert.equal(theme.wallpaper?.isEnabled, false)
      assert.equal(theme.bubble?.outgoingGradient, null)
    }
  })

  it('wires chat bubble, day separator, and composer colours to each mode tokens', () => {
    const light = resolveTheme({ church: DEFAULT_THEME, choice: 'light', scheme: null })
    const dark = resolveTheme({ church: DEFAULT_THEME, choice: 'dark', scheme: null })
    for (const [theme, tokens] of [
      [light.chat.theme, light.tokens],
      [light.chat.darkTheme, dark.tokens],
    ] as const) {
      assert.equal(theme.colors?.outgoingBubble, tokens.primary)
      assert.equal(theme.colors?.outgoingText, tokens.primaryForeground)
      assert.equal(theme.colors?.background, tokens.background)
      assert.equal(theme.colors?.dayPillBackground, tokens.background)
      assert.equal(theme.colors?.dayPillText, tokens.mutedForeground)
      assert.equal(theme.colors?.onAccent, tokens.primaryForeground)
      assert.equal(theme.colors?.composerIcon, tokens.mutedForeground)
      assert.equal(theme.colors?.inputCursor, tokens.primary)
      assert.equal(theme.colors?.inputFieldBorder, tokens.border)
      assert.equal(theme.colors?.inputBackground, tokens.card)
      assert.equal(theme.colors?.inputText, tokens.foreground)
      assert.equal(theme.colors?.placeholder, tokens.mutedForeground)
    }
  })

  it('caps the composer at six lines at default scale and shrinks to fewer whole lines as text grows in both modes', () => {
    for (const [fontScale, expectedLines] of [
      [1, 6],
      [2, 3],
      [3.1, 2],
    ] as const) {
      const { chat } = resolveTheme({
        church: DEFAULT_THEME,
        choice: 'light',
        scheme: null,
        fontScale,
      })
      for (const [label, theme] of [
        ['light', chat.theme],
        ['dark', chat.darkTheme],
      ] as const) {
        const bodyLine = theme.typography?.composer?.lineHeight ?? 0
        const minHeight = theme.composer?.minHeight ?? 0
        const maxHeight = theme.composer?.maxHeight ?? 0
        assert.ok(bodyLine > 0, `${label} missing composer lineHeight`)
        assert.ok(minHeight >= 44, `${label} minHeight ${minHeight} below 44 pt tap target`)
        const verticalPadding = minHeight - bodyLine
        const lineHeight = Math.ceil(bodyLine * fontScale)
        assert.equal(
          (maxHeight - verticalPadding) % lineHeight,
          0,
          `${label} at fontScale ${fontScale} cuts a line (maxHeight ${maxHeight}, lineHeight ${lineHeight})`,
        )
        const lines = (maxHeight - verticalPadding) / lineHeight
        assert.equal(
          lines,
          expectedLines,
          `${label} at fontScale ${fontScale}, maxHeight ${maxHeight}`,
        )
      }
    }
  })

  it('never cuts the second line of the composer at any accessibility text scale in both modes', () => {
    for (let step = 0; step <= 25; step += 1) {
      const fontScale = 1 + step / 10
      const { chat } = resolveTheme({
        church: DEFAULT_THEME,
        choice: 'light',
        scheme: null,
        fontScale,
      })
      for (const [label, theme] of [
        ['light', chat.theme],
        ['dark', chat.darkTheme],
      ] as const) {
        const bodyLine = theme.typography?.composer?.lineHeight ?? 0
        const minHeight = theme.composer?.minHeight ?? 0
        const maxHeight = theme.composer?.maxHeight ?? 0
        const verticalPadding = minHeight - bodyLine
        assert.ok(
          maxHeight >= verticalPadding + 2 * Math.ceil(bodyLine * fontScale),
          `${label} at font scale ${fontScale}`,
        )
      }
    }
  })
})
