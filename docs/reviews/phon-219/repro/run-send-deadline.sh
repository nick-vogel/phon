#!/bin/sh
set -eu
tree=$(node scripts/scratch-tree.mjs)
trap 'rm -rf "$tree"' EXIT
cp docs/reviews/phon-219/repro/send-deadline.test.tsx "$tree/apps/app/test/router/"
pnpm --dir "$tree/apps/app" exec jest --silent --runInBand --runTestsByPath test/router/send-deadline.test.tsx "$@"
