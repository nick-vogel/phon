import type { ColourTokens } from '../theme/theme.ts'

/**
 * Which tokens a reaction pill draws, as token names, so a Node test can hold each pair to the
 * theme module's contrast report. The reactions display (`src/chat-reactions.tsx`) imports
 * `react-native`, which the Node runner cannot load, so its colours live here.
 *
 * Another person's pill sits on the muted surface, with the count in the page's text, since muted
 * text on the muted surface fails AA in mist light. The member's own pill takes the light accent
 * fill and an accent outline, the accent as text on the background, which holds the 3:1 an edge
 * needs where the fill itself does not. Pressed, a pill takes the accent surface for as long as
 * the finger is down, as a list row does.
 */
export const REACTION_PILL_COLOURS = {
  unchosen: { surface: 'muted', count: 'foreground' },
  chosen: { surface: 'primarySoft', outline: 'primaryText', count: 'foreground' },
  pressed: { surface: 'accent', count: 'accentForeground' },
} as const satisfies Record<string, Record<string, keyof ColourTokens>>
