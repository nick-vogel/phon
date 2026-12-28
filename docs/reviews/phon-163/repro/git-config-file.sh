#!/bin/sh
# Run from the repo root: sh docs/reviews/phon-163/repro/git-config-file.sh
# Exit 0 when a scratch repository keeps its own identity, and leaves the caller's file alone,
# though the caller exports GIT_CONFIG. Exit 1 when it writes its identity to the caller's file.
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
printf '[user]\n\temail = caller@example.com\n' > "$folder/callers-config"
cp "$folder/callers-config" "$folder/before"
status=0
author=$(TMPDIR="$folder" GIT_CONFIG="$folder/callers-config" node --input-type=module -e "
import { gitIn, initScratchRepo } from '$PWD/scripts/lib/scratch-repo.mjs'
const repo = await initScratchRepo('phon-repro-')
gitIn(repo, 'commit', '-q', '--allow-empty', '-m', 'x')
console.log(gitIn(repo, 'log', '-1', '--format=%ae'))
" 2>/dev/null)
if [ "$author" = 'maintainer@users.noreply.github.com' ]; then
  echo 'author: held'
else
  echo "author: BROKE (not the scratch repository's own address)"
  status=1
fi
if cmp -s "$folder/before" "$folder/callers-config"; then
  echo "caller's file: held"
else
  echo "caller's file: BROKE (the scratch identity was written to it)"
  status=1
fi
exit $status
