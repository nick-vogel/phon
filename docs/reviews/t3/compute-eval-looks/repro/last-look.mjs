import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { endWorkIn } = await import(resolve('evals/history/lib/run.mjs'))
const root = mkdtempSync(join(tmpdir(), 'last-look-'))
const tree = join(root, 'tree')
const path = process.env.PATH
try {
  mkdirSync(tree)
  writeFileSync(
    join(root, 'ps'),
    `#!/bin/sh
case "$*" in
  *etime*)
    printf x >> "$0.calls"
    [ "$(wc -c < "$0.calls")" -ge 20 ] || exit 1 ;;
esac
exec /bin/ps "$@"
`,
    { mode: 0o755 },
  )
  process.env.PATH = `${root}:${path}`
  const result = await endWorkIn([tree]).then(
    () => 'resolved',
    (error) => error.message,
  )
  const looks = readFileSync(join(root, 'ps.calls')).length
  console.log({ looks, result })
  assert.equal(looks, 20)
  assert.notEqual(result, 'resolved', 'cleanup accepted a single empty list at the retry limit')
} finally {
  process.env.PATH = path
  rmSync(root, { recursive: true, force: true })
}
