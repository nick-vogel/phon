#!/bin/sh
# Groups the channel list by kind before name, in a throwaway copy, and runs the server's Vitest
# suite on it. Exits 0 when a test catches the fault, and 1 when every test still passes.
# Run from the repo root: sh docs/reviews/phon-163/repro/channel-order.sh
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir "$root/apps"
cp -R apps/server "$root/apps/server"
cp -R packages package.json pnpm-workspace.yaml tsconfig.base.json "$root/"
ln -s "$PWD/node_modules" "$root/node_modules"
cd "$root/apps/server"
pnpm exec vitest run youth-access channel-list > "$root/control" 2>&1 || {
  cat "$root/control"
  echo 'The control run on the real source failed, so this proves nothing.' >&2
  exit 2
}
node --input-type=module - src/church-directory.ts <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
const source = readFileSync(file, 'utf8')
const sorted = '.sort(byName)\n    return {\n      channels: rows'
if (source.split(sorted).length !== 2) throw new Error('The channel list sort has moved')
const byKind = `.sort((a, b) => {
        const kinds = ['announcements', 'open', 'private', 'small-group', 'team', 'team-leads']
        return kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || byName(a, b)
      })
    return {
      channels: rows`
writeFileSync(file, source.replace(sorted, byKind))
NODE
pnpm exec vitest run --shard=1/2 > "$root/first" 2>&1 & first=$!
pnpm exec vitest run --shard=2/2 > "$root/second" 2>&1 & second=$!
caught=0
wait "$first" || caught=1
wait "$second" || caught=1
grep -hE '^ *(FAIL|Tests) ' "$root/first" "$root/second" | sort -u
if [ "$caught" = 0 ]; then
  echo 'The suite passed with the channel list grouped by kind.' >&2
  exit 1
fi
