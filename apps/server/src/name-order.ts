/** A fixed locale, so the order does not move with the runtime's default locale. */
const collator = new Intl.Collator('en')

/**
 * Compares two rows by name, in alphabetical order with a lowercase or accented name among its
 * letters. SQLite's own order cannot do this: `BINARY` puts every lowercase and accented first
 * letter after `Z`, and `NOCASE` folds only ASCII. A sort is stable, so rows read in ID order stay
 * in ID order within one name.
 */
export function byName(a: { name: string }, b: { name: string }): number {
  return collator.compare(a.name, b.name)
}
