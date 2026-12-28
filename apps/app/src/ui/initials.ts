/**
 * The initials an avatar shows for a name: the first letter of its first word and of its last,
 * upper-cased, so "Ben Ito" is "BI" and "Former member" is "FM". A one-word name gives one letter,
 * and an empty or blank name gives none. Letters are taken whole, so one outside the Basic
 * Multilingual Plane is not split in half.
 */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/)
  const ends = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return ends
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toLocaleUpperCase()
}
