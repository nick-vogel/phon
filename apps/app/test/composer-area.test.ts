import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { composerArea } from '../src/composer-area.ts'

describe('what sits in the composer area', () => {
  it('shows an oversight reason and offers no compose controls when reading by oversight', () => {
    for (const readOnly of [false, true]) {
      const area = composerArea({
        overseeing: true,
        readOnly,
        leadsTeam: true,
        canMarkUrgent: true,
      })
      assert.equal(area.kind, 'oversight')
      if (area.kind === 'oversight') assert.match(area.reason, /other admins can see/i)
    }
  })

  it('shows a read-only reason distinct from oversight and offers no compose controls when the member cannot post', () => {
    const oversight = composerArea({
      overseeing: true,
      readOnly: true,
      leadsTeam: true,
      canMarkUrgent: true,
    })
    const area = composerArea({
      overseeing: false,
      readOnly: true,
      leadsTeam: true,
      canMarkUrgent: true,
    })
    assert.equal(area.kind, 'read-only')
    if (area.kind === 'read-only' && oversight.kind === 'oversight') {
      assert.notEqual(area.reason, oversight.reason)
      assert.match(area.reason, /post here/i)
    }
  })

  it('offers the team announcement only to a team leader and urgent only where the role may', () => {
    for (const leadsTeam of [false, true]) {
      for (const canMarkUrgent of [false, true]) {
        assert.deepEqual(
          composerArea({ overseeing: false, readOnly: false, leadsTeam, canMarkUrgent }),
          { kind: 'compose', offerTeamAnnouncement: leadsTeam, offerUrgent: canMarkUrgent },
          `leadsTeam ${leadsTeam}, canMarkUrgent ${canMarkUrgent}`,
        )
      }
    }
  })
})
