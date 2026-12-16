import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  appearanceAt,
  colorSchemeOverride,
  parseAppearanceChoice,
} from '../src/theme/appearance-choices.ts'
import { headerOptions, navigationColours } from '../src/theme/header-options.ts'
import {
  type BaseName,
  type ChurchTheme,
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

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i
const NON_TEXT_CONTRAST = 3
const BUTTON_VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'plain']

function onBase(base: BaseName): ChurchTheme {
  return { ...DEFAULT_THEME, base }
}

function pair(resolved: ResolvedTheme, foreground: string, background: string) {
  const found = resolved.contrast.find(
    (entry) => entry.foreground === foreground && entry.background === background,
  )
  assert.ok(found, `${foreground} on ${background} is not in the ${resolved.mode} contrast report`)
  return found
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

  it('parses stored appearance choices, maps out-of-range segments to system, and overrides OS scheme', () => {
    assert.equal(parseAppearanceChoice('light'), 'light')
    assert.equal(parseAppearanceChoice('dark'), 'dark')
    for (const unknown of [null, 'system', 'Dark', '']) {
      assert.equal(parseAppearanceChoice(unknown), 'system', String(unknown))
    }
    for (const bad of [-1, 3, Number.NaN]) {
      assert.equal(appearanceAt(bad), 'system', String(bad))
    }
    assert.equal(colorSchemeOverride('system'), 'auto')
    assert.equal(colorSchemeOverride('light'), 'light')
    assert.equal(colorSchemeOverride('dark'), 'dark')
  })

  it('scales icon sizes with fontScale to whole points while keeping type and spacing unchanged', () => {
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

  it('passes AA contrast for core surfaces, screens, banners, controls, list rows, and reaction pills in both modes', () => {
    for (const resolved of [light, dark]) {
      const checkAA = (fg: string, bg: string, label: string) => {
        const entry = pair(resolved, fg, bg)
        assert.equal(
          entry.passesAA,
          true,
          `${resolved.mode} ${label}: ${fg} on ${bg} (${entry.ratio}:1)`,
        )
      }
      const checkNonText = (fg: string, bg: string, label: string) => {
        const entry = pair(resolved, fg, bg)
        assert.ok(
          entry.ratio >= NON_TEXT_CONTRAST,
          `${resolved.mode} ${label}: ${fg} on ${bg} (${entry.ratio}:1)`,
        )
      }

      // Core theme & chat surfaces
      checkAA('primaryForeground', 'primary', 'primary button/bubble')
      checkAA('primaryText', 'background', 'accent text on background')
      checkAA('foreground', 'muted', 'incoming bubble')
      checkAA('foreground', 'mention', 'mention tint')
      checkAA('mutedForeground', 'card', 'composer placeholder')

      // One-time & overlay screens
      for (const [screen, { surface, ...drawn }] of [
        ['one-time screen', ONE_TIME_SCREEN_COLOURS],
        ['GIF picker', GIF_PICKER_COLOURS],
        ['mention list', MENTION_LIST_COLOURS],
        ['who-reacted sheet', REACTORS_SHEET_COLOURS],
      ] as const) {
        for (const [part, fg] of Object.entries(drawn)) {
          checkAA(fg, surface, `${screen} ${part}`)
        }
      }

      // Notice banner
      checkAA(BANNER_COLOURS.text, BANNER_COLOURS.surface, 'banner text')
      checkAA(BANNER_COLOURS.icon, BANNER_COLOURS.surface, 'banner icon')
      checkAA(BANNER_COLOURS.actionLabel, BANNER_COLOURS.action, 'banner action')

      // Controls (buttons & fields)
      for (const variant of BUTTON_VARIANTS) {
        const { label, surface } = BUTTON_COLOURS[variant]
        checkAA(label, surface, `${variant} button`)
      }
      checkAA(FIELD_COLOURS.text, FIELD_COLOURS.surface, 'field text')
      checkAA(FIELD_COLOURS.placeholder, FIELD_COLOURS.surface, 'field placeholder')
      checkNonText(FIELD_COLOURS.border, FIELD_COLOURS.surface, 'field border')

      // List rows, badges, sections
      for (const part of [
        'title',
        'subtitle',
        'value',
        'action',
        'destructive',
        'mutedTitle',
      ] as const) {
        checkAA(LIST_ROW_COLOURS[part], LIST_ROW_COLOURS.surface, `list row ${part}`)
      }
      checkAA(LIST_ROW_COLOURS.pressedText, LIST_ROW_COLOURS.pressed, 'list row pressed')
      checkAA(CHANNEL_BADGE_COLOURS.text, CHANNEL_BADGE_COLOURS.fill, 'channel badge')
      for (const part of ['mark', 'glyph'] as const) {
        checkNonText(LIST_ROW_COLOURS[part], LIST_ROW_COLOURS.surface, `list row ${part}`)
      }
      for (const part of ['header', 'note', 'error'] as const) {
        checkAA(SECTION_COLOURS[part], SECTION_COLOURS.surface, `section ${part}`)
      }

      // Reaction pills
      for (const state of ['unchosen', 'chosen', 'pressed'] as const) {
        const { count, surface } = REACTION_PILL_COLOURS[state]
        checkAA(count, surface, `reaction pill ${state}`)
      }
      checkNonText(
        REACTION_PILL_COLOURS.chosen.outline,
        'background',
        'chosen reaction pill outline',
      )
    }
  })

  it('reports failing pairs honestly rather than passing low-contrast combinations', () => {
    const lowContrast: ChurchTheme = {
      ...DEFAULT_THEME,
      accent: { ...DEFAULT_THEME.accent, onFill: '#ffffff' },
    }
    const resolved = resolveTheme({ church: lowContrast, choice: 'light', scheme: 'light' })
    assert.equal(pair(resolved, 'primaryForeground', 'primary').passesAA, false)
    assert.equal(pair(light, 'mutedForeground', 'muted').passesAA, false)
  })
})

describe('native header, navigation, and chat theme wiring', () => {
  it('wires native stack header style and stack background to each resolved mode', () => {
    for (const mode of ['light', 'dark'] as const) {
      const { tokens } = resolveTheme({ church: DEFAULT_THEME, choice: mode, scheme: 'light' })
      assert.equal(headerOptions(mode, tokens).headerUserInterfaceStyle, mode)
      assert.equal(navigationColours(tokens).background, tokens.background)
    }
  })

  it('wires chat outgoing bubbles, day separators, and composer to mode tokens with wallpaper and gradient off', () => {
    const light = resolveTheme({ church: DEFAULT_THEME, choice: 'light', scheme: null })
    const dark = resolveTheme({ church: DEFAULT_THEME, choice: 'dark', scheme: null })
    for (const [theme, tokens] of [
      [light.chat.theme, light.tokens],
      [light.chat.darkTheme, dark.tokens],
    ] as const) {
      assert.equal(theme.colors?.outgoingBubble, tokens.primary)
      assert.equal(theme.colors?.background, tokens.background)
      assert.equal(theme.wallpaper?.isEnabled, false)
      assert.equal(theme.bubble?.outgoingGradient, null)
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

  it('never cuts the second line of the composer at any accessibility text scale', () => {
    for (let step = 0; step <= 25; step += 1) {
      const fontScale = 1 + step / 10
      const { chat } = resolveTheme({
        church: DEFAULT_THEME,
        choice: 'light',
        scheme: null,
        fontScale,
      })
      const maxHeight = chat.theme.composer?.maxHeight ?? 0
      assert.ok(maxHeight >= 22 + 2 * Math.ceil(22 * fontScale), `at font scale ${fontScale}`)
    }
  })
})
