#!/usr/bin/env bash
# Pre-PR review 1, finding 1. Run from the repo root: bash docs/reviews/phon-74/repro/pending-entry-reads-planning-center.sh [ref]
# Checks out <ref> (default HEAD) in a temporary worktree, appends one test to
# apps/server/test/birthdate-entry.test.ts there, and runs it. Red at a0c18d3: an 18+ self-entry
# stores a pending request without reading Planning Center ("expected [] to deeply equal [ 'oli' ]").
set -euo pipefail
ref="${1:-HEAD}"
dir="$(mktemp -d)/phon-74-repro"
git worktree add --detach "$dir" "$ref" >/dev/null
trap 'git worktree remove --force "$dir"' EXIT
(cd "$dir" && pnpm install --frozen-lockfile --prefer-offline >/dev/null)
cat >>"$dir/apps/server/test/birthdate-entry.test.ts" <<'TEST'

describe('review repro: an 18+ self-entry when Planning Center already holds a birthdate', () => {
  it('reads Planning Center before storing a pending request, and applies the age rule to the date it holds', async () => {
    fakeExpoPush()
    const { people, churchId } = await syncedChurch({
      extra: [{ personId: 'oli', name: 'Oli Reyes', role: 'chat-admin' }],
      held: { oli: '1980-05-02' },
    })

    const response = await enterBirthdate(churchId, 'oli', birthdateFor(30))

    expect(people.reads().map((read) => read.personId)).toEqual(['oli'])
    expect(response.status).toBe(409)
    expect(await readBirthdate(churchId, 'oli')).toEqual({
      birthdate: '1980-05-02',
      pendingBirthdate: null,
      ageGroup: 'adult',
    })
    expect(await readBirthdateRequests(churchId, 'ada')).toEqual({ requests: [] })
  })
})
TEST
cd "$dir/apps/server" && pnpm exec vitest run test/birthdate-entry.test.ts -t 'review repro'
