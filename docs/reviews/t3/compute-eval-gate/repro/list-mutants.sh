#!/bin/bash
# Finding 1. Breaks the list of left-out tests in two ways, each in a scratch tree of its own, and runs
# the runner's test there. Ends with 0 when the test notices both. Run it from the repository's root.
set -u
try() {
  local name=$1 change=$2 tree status=0
  tree=$(node scripts/scratch-tree.mjs | tail -1)
  if (cd "$tree" && eval "$change" && ! git diff --quiet HEAD -- evals/history/lib scripts/lib); then
    if (cd "$tree" && pnpm exec vitest run evals/history-runner.test.mjs -t 'gives the session the edited tree' >"$tree.log" 2>&1); then
      echo "MISSED  $name"
      status=1
    elif grep -q 'AssertionError' "$tree.log"; then
      echo "noticed $name"
    else
      echo "BROKEN  $name: see $tree.log"
      status=2
    fi
  else
    echo "BROKEN  $name: the change did not apply"
    status=2
  fi
  [ $status = 2 ] || rm -rf "$tree" "$tree.log"
  return $status
}
try 'an entry is dropped' "perl -pi -e \"s/\\['scratch-tree', 'with-env', 'with-env-cli'\\]/['with-env']/\" evals/history/lib/run.mjs" &
first=$!
try 'a listed test is renamed' 'mv scripts/lib/with-env-cli.test.mjs scripts/lib/with-env-command.test.mjs' &
second=$!
result=0
wait $first || result=1
wait $second || result=1
exit $result
