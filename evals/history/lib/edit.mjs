// Edits a task makes in the tree before the session starts.
import { readFileSync, writeFileSync } from 'node:fs'

/** Puts `wrong` where `right` stands in the file, or throws when it does not stand there once. */
export function swapOnce(path, right, wrong) {
  const text = readFileSync(path, 'utf8')
  if (text.split(right).length !== 2) throw new Error(`${path} no longer holds: ${right}`)
  writeFileSync(
    path,
    text.replace(right, () => wrong),
  )
}
