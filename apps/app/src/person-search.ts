import type { Person } from '@phon/api-types'
import { folded } from './folded.ts'

/** Letters that hold no accent to take off, and the curly apostrophe the iOS keyboard types. */
const PLAIN: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  đ: 'd',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  '’': "'",
}

/** A name or a search as they are compared: folded, in plain letters, with single spaces. */
function plain(text: string): string {
  return folded(text)
    .replace(/[øłđæœß’]/g, (letter) => PLAIN[letter] ?? letter)
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The people whose name holds the search in any part of it, whatever the case or the accents, in
 * the order given. An empty search matches everyone.
 */
export function peopleMatching(people: readonly Person[], query: string): Person[] {
  const wanted = plain(query)
  return people.filter((person) => plain(person.name).includes(wanted))
}
