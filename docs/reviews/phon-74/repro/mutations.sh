#!/usr/bin/env bash
# Pre-PR review 1, findings 2, 3 and 4. Run from the repo root: bash docs/reviews/phon-74/repro/mutations.sh [ref]
# Each mutation deletes one guard the branch added, in a temporary worktree at <ref> (default HEAD),
# and runs the suite that should catch it. At a0c18d3 every suite stays green, which is the
# finding. After the fix, findings 2 and 3 print "red (caught)". Finding 4 is fixed by removing the
# delete, so its mutation no longer applies: its proof is the grep in the review doc.
set -euo pipefail
ref="${1:-HEAD}"
dir="$(mktemp -d)/phon-74-mutations"
git worktree add --detach "$dir" "$ref" >/dev/null
trap 'git worktree remove --force "$dir"' EXIT
(cd "$dir" && pnpm install --frozen-lockfile --prefer-offline >/dev/null)
verdict() { if "$@" >/dev/null 2>&1; then echo "green (missed)"; else echo "red (caught)"; fi; }
cd "$dir"

echo "finding 2, drop forgetMe() and channelsChanged() after a 409:"
perl -0pi -e 's/\n\s*forgetMe\(\)\n\s*channelsChanged\(\)//' apps/app/app/birthdate.tsx
verdict bash -c 'cd apps/app && pnpm exec jest test/router/birthdate-conflict.test.tsx'
git checkout -q -- apps/app

echo "finding 3, drop the record id check in readBirthdate:"
perl -0pi -e 's/\(person as Resource\)\.id !== personId/false/' apps/server/src/planning-center.ts
verdict bash -c 'cd apps/server && pnpm exec vitest run test/birthdate-entry.test.ts'
git checkout -q -- apps/server

echo "finding 4, drop the photo delete in recordBirthdate:"
perl -0pi -e "s/\n\s*if \(group !== 'adult' && this\.tableExists\('avatars'\)\) \{\n[^\n]*\n\s*\}//" apps/server/src/church-directory.ts
verdict bash -c 'cd apps/server && pnpm exec vitest run'
git checkout -q -- apps/server
