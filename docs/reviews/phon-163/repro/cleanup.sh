#!/bin/sh
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
TMPDIR="$root/" pnpm exec vitest run scripts/check-private-terms.test.mjs -t 'passes the documentation ranges'
for repo in "$root"/private-terms-*; do
  if [ -d "$repo" ]; then
    echo "Scratch repository left behind: ${repo##*/}" >&2
    exit 1
  fi
done
