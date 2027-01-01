#!/bin/sh
set -eu
node="$(command -v node)"
empty=$(mktemp -d)
trap 'rmdir "$empty"' EXIT
PATH="$empty" "$node" node_modules/vitest/vitest.mjs run scripts/lib/jsonc.test.mjs
