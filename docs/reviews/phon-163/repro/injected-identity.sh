#!/bin/sh
# Run from the repo root: sh docs/reviews/phon-163/repro/injected-identity.sh
# Exit 0 when a scratch repository commits under its own identity though the caller's git passes
# an address by `git -c` or by GIT_CONFIG_COUNT. Exit 1 when the caller's address wins.
test='author or committer address holds a term'
run="pnpm exec vitest run scripts/check-private-terms.test.mjs -t '$test'"
status=0
if git -c user.email=someone@example.com -c "alias.probe=!$run" probe >/dev/null 2>&1; then
  echo 'git -c: held'
else
  echo 'git -c: BROKE'
  status=1
fi
if GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.email GIT_CONFIG_VALUE_0=someone@example.com \
  sh -c "$run" >/dev/null 2>&1; then
  echo 'GIT_CONFIG_COUNT: held'
else
  echo 'GIT_CONFIG_COUNT: BROKE'
  status=1
fi
exit $status
