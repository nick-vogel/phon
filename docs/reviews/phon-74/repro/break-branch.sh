#!/usr/bin/env bash
# Pre-PR review 3 (adversarial). Run from the repo root: bash docs/reviews/phon-74/repro/break-branch.sh [ref]
# Checks out <ref> (default HEAD) in a temporary worktree, appends the attack tests below to
# apps/server/test/birthdate-entry.test.ts and apps/app/test/router/birthdate-conflict.test.tsx
# there, and runs both files. Nothing in this checkout changes.
#
# Finding 1 needs two runs together: the server test "a self-entry that finds an under-13
# birthdate leaves a session that answers 404, not 401" passes (it pins what the real server
# answers), and the app test "on a 409 whose stored date took the person out ... leaves the entry
# form" fails at the branch head, because the screen stays on the form when /me/birthdate answers
# 404. The fix is done when the app test passes.
#
# Finding 2: the server test "two concurrent under-18 self-entries with different dates ..." fails
# at the branch head with "expected [ 200, 200 ] to deeply equal [ 200, 409 ]": both entries read
# no birthdate and both write, so the second replaces the date Planning Center took from the first.
#
# The other three server tests are held attacks and pass at the branch head.
set -euo pipefail
ref="${1:-HEAD}"
dir="$(mktemp -d)/phon-74-break"
git worktree add --detach "$dir" "$ref" >/dev/null
trap 'git worktree remove --force "$dir"' EXIT
(cd "$dir" && pnpm install --frozen-lockfile --prefer-offline >/dev/null)

cat >>"$dir/apps/server/test/birthdate-entry.test.ts" <<'TEST'

describe('break-branch attacks', () => {
  it('a self-entry that finds an under-13 birthdate leaves a session that answers 404, not 401', async () => {
    const { people, churchId } = await syncedChurch()
    people.setBirthdate('ned', birthdateFor(11))

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(16))).status).toBe(409)

    expect((await asMember(churchId, 'ned', '/me/birthdate')).status).toBe(404)
  })

  it('two concurrent under-18 self-entries with different dates leave Phon and Planning Center agreeing', async () => {
    const { people, churchId } = await syncedChurch()

    const responses = await Promise.all([
      enterBirthdate(churchId, 'ned', birthdateFor(15)),
      enterBirthdate(churchId, 'ned', birthdateFor(16)),
    ])

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409])
    expect(people.writes()).toHaveLength(1)
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(people.birthdateOf('ned'))
  })

  it('a Planning Center date before 1900 counts as none, so an under-18 entry is written over it', async () => {
    const { people, churchId } = await syncedChurch()
    people.setBirthdate('ned', '1899-12-31')
    const entered = birthdateFor(15)

    expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(200)
    expect(people.birthdateOf('ned')).toBe(entered)
  })

  it('a Planning Center date in the future takes a self-entering person out with 409', async () => {
    const { people, churchId } = await syncedChurch()
    people.setBirthdate('ned', birthdateFor(-1))

    expect((await enterBirthdate(churchId, 'ned', birthdateFor(16))).status).toBe(409)
    expect(people.writes()).toEqual([])
    expect((await asMember(churchId, 'ned', '/me')).status).toBe(404)
  })

  it('an entry for a person with no birthdate anywhere still writes once and stores it', async () => {
    const { people, churchId } = await syncedChurch()
    const entered = birthdateFor(14)

    expect((await enterBirthdate(churchId, 'ned', entered)).status).toBe(200)
    expect(people.writes().map((w) => w.birthdate)).toEqual([entered])
    expect((await readBirthdate(churchId, 'ned')).birthdate).toBe(entered)
  })
})
TEST

cat >>"$dir/apps/app/test/router/birthdate-conflict.test.tsx" <<'TEST'

test('break-branch: on a 409 whose stored date took the person out (the server then answers 404), the screen leaves the entry form', async () => {
  await signInReady()
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/birthdate' })
  await screen.findByRole('header', { name: 'Your birthdate' })

  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  answerServer('GET', '/me/birthdate', { status: 404 })
  answerServer('GET', '/me', { status: 404 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => {
    expect(screen.getByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  })
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})
TEST

status=0
(cd "$dir/apps/server" && pnpm exec vitest run test/birthdate-entry.test.ts -t 'break-branch attacks') || status=1
(cd "$dir/apps/app" && pnpm exec jest test/router/birthdate-conflict.test.tsx) || status=1
exit $status
