#!/bin/sh
set -eu

other=${1:-/Library/Developer/CommandLineTools/usr/bin/git}
config=${2:-"$PWD/vitest.config.mjs"}
if [ "$(uname -s)" != Darwin ] || [ ! -x "$other" ]; then
  echo "Requires macOS and a second Git installation. Pass its git executable as argument 1." >&2
  exit 2
fi

unset GIT_EXEC_PATH
helpers=$("$other" --exec-path)
export GIT_EXEC_PATH="$helpers"
caller=$(git --version)
if [ ! -x "$helpers/git" ] || [ "$caller" = "$("$helpers/git" --version)" ]; then
  echo "Choose a Git installation whose helper directory contains a different Git version." >&2
  exit 2
fi
export EXPECTED_GIT_VERSION="$caller"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
ln -s "$PWD/node_modules" "$scratch/node_modules"
mkdir "$scratch/scripts"
cat > "$scratch/scripts/git-version.test.mjs" <<'JS'
import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'

test('script tests use the Git version selected by the calling shell', () => {
  const version = execFileSync('git', ['--version'], { encoding: 'utf8' }).trim()
  expect(version).toBe(process.env.EXPECTED_GIT_VERSION)
})
JS
pnpm test:scripts --root "$scratch" --config "$config"
