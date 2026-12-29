/**
 * shadcn v4's mist base, light and dark, converted from OKLCH to hex.
 *
 * Source: https://github.com/shadcn-ui/ui/blob/4101ec98af37e2d812f859e3f540bceafbbc5200/apps/v4/registry/themes.ts
 * (the `light` and `dark` `cssVars` of the `mist` entry), read 2026-11-20 at commit
 * 4101ec98af37e2d812f859e3f540bceafbbc5200, which last changed the file on 2026-03-31.
 *
 * Conversion: OKLCH to OKLab, OKLab to linear sRGB, each channel clamped to 0..1, the sRGB gamma
 * applied, and rounded to 8 bits. A value with alpha (dark `border` is `oklch(1 0 0 / 10%)`) keeps
 * it as the last two digits of `#rrggbbaa`. The `chart-*` and `sidebar-*` tokens are left out,
 * and the names are camelCase.
 */

/** The shadcn colour tokens the app uses. */
export interface BaseColours {
  background: string
  foreground: string
  card: string
  cardForeground: string
  popover: string
  popoverForeground: string
  primary: string
  primaryForeground: string
  secondary: string
  secondaryForeground: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  destructive: string
  border: string
  input: string
  ring: string
}

/** The mist base, per mode. */
export const MIST: { light: BaseColours; dark: BaseColours } = {
  light: {
    background: '#ffffff',
    foreground: '#090b0c',
    card: '#ffffff',
    cardForeground: '#090b0c',
    popover: '#ffffff',
    popoverForeground: '#090b0c',
    primary: '#161b1d',
    primaryForeground: '#f9fbfb',
    secondary: '#f1f3f3',
    secondaryForeground: '#161b1d',
    muted: '#f1f3f3',
    mutedForeground: '#67787c',
    accent: '#f1f3f3',
    accentForeground: '#161b1d',
    destructive: '#e7000b',
    border: '#e3e7e8',
    input: '#e3e7e8',
    ring: '#9ca8ab',
  },
  dark: {
    background: '#090b0c',
    foreground: '#f9fbfb',
    card: '#161b1d',
    cardForeground: '#f9fbfb',
    popover: '#161b1d',
    popoverForeground: '#f9fbfb',
    primary: '#e3e7e8',
    primaryForeground: '#161b1d',
    secondary: '#22292b',
    secondaryForeground: '#f9fbfb',
    muted: '#22292b',
    mutedForeground: '#9ca8ab',
    accent: '#22292b',
    accentForeground: '#f9fbfb',
    destructive: '#ff6467',
    border: '#ffffff1a',
    input: '#ffffff26',
    ring: '#67787c',
  },
}
