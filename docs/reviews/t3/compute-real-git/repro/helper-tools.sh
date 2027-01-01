#!/bin/sh
set -eu
helpers=$(mktemp -d)
trap 'rm -f "$helpers/git-node-version" "$helpers/node"; rmdir "$helpers"' EXIT
ln -s /opt/homebrew/opt/node@24/bin/node "$helpers/node"
printf '%s\n' '#!/bin/sh' 'exec "$(dirname "$0")/node" --version' > "$helpers/git-node-version"
chmod +x "$helpers/git-node-version"
export GIT_EXEC_PATH="$helpers"
git node-version
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { runIn } from './scripts/lib/scratch-repo.mjs'
const version = () => {
  const result = runIn('.', '--version', [])
  assert.equal(result.status, 0)
  return result.stdout.trim()
}
const before = version()
const { default: config } = await import('./vitest.config.mjs')
Object.assign(process.env, config.test.env)
const after = version()
console.log({ before, after })
assert.equal(after, before, 'The Git helper directory changed which Node ran')
JS
