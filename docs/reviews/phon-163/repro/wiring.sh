#!/bin/sh
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
cp -R scripts package.json .env.example vitest.config.mjs "$root/"
ln -s "$PWD/node_modules" "$root/node_modules"
check_wiring() {
  pnpm exec vitest run --root "$root" scripts/lib/local-env.test.mjs scripts/lib/with-env.test.mjs
}
check_wiring
node --input-type=module - "$root/package.json" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
const pkg = JSON.parse(readFileSync(file, 'utf8'))
pkg.scripts.build = 'node scripts/with-env.mjs dev:app --help'
writeFileSync(file, JSON.stringify(pkg))
NODE
if check_wiring > "$root/result" 2>&1; then
  cat "$root/result"
  echo 'The tests accepted a wrapped build.' >&2
  exit 1
fi
cat "$root/result"
grep -Eq 'FAIL +scripts/lib/(with-env|local-env).test.mjs' "$root/result"
