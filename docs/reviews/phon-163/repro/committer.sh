#!/bin/sh
set -eu
unset GIT_AUTHOR_EMAIL
GIT_COMMITTER_EMAIL=builder@users.noreply.github.com pnpm exec vitest run \
  scripts/check-private-terms.test.mjs -t 'author or committer address'
