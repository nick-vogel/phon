import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Member } from '@phon/api-types'
import { settingsSections } from '../src/settings-sections.ts'

/** A member with no permissions; each test turns on what it needs. */
function member(overrides: Partial<Member> = {}): Member {
  return {
    personId: 'p1',
    name: 'Sam Rivera',
    role: 'member',
    canCreate: [],
    canAssignRoles: false,
    canReadOversight: false,
    canMarkUrgent: false,
    canManageBirthdates: false,
    canModerate: false,
    ...overrides,
  }
}

function sectionKeys(me: Member | null): string[] {
  return settingsSections(me).map((section) => section.key)
}

function adminPaths(me: Member): string[] | null {
  const admin = settingsSections(me).find((section) => section.key === 'admin')
  return admin === undefined ? null : admin.rows.map((row) => ('path' in row ? row.path : ''))
}

describe('Settings sections and permission gating', () => {
  it('omits the Admin section before load and for members without admin permissions', () => {
    assert.deepEqual(sectionKeys(null), ['member', 'appearance', 'sign-out'])
    assert.deepEqual(sectionKeys(member()), ['member', 'appearance', 'sign-out'])
  })

  it('wires the member rows to their screens, Appearance to its control, and Sign out to its action', () => {
    const [own, appearance, signOut] = settingsSections(member())
    assert.deepEqual(
      own?.rows.map((row) => ('path' in row ? row.path : null)),
      ['/birthdate', '/quiet-hours', '/urgent-setup'],
    )
    assert.deepEqual(
      appearance?.rows.map((row) => ('control' in row ? row.control : null)),
      ['appearance'],
    )
    assert.deepEqual(
      signOut?.rows.map((row) => ('action' in row ? row.action : null)),
      ['sign-out'],
    )
  })

  it('has no Admin row for creating channels or marking urgent, which live elsewhere', () => {
    assert.equal(adminPaths(member({ canCreate: ['open', 'private'] })), null)
    assert.equal(adminPaths(member({ canMarkUrgent: true })), null)
  })

  it('gates each Admin route strictly on its own permission', () => {
    assert.deepEqual(adminPaths(member({ canAssignRoles: true })), ['/roles', '/group-sync'])
    assert.deepEqual(adminPaths(member({ canReadOversight: true })), ['/oversight'])
    assert.deepEqual(adminPaths(member({ canModerate: true })), ['/reports'])
    assert.deepEqual(adminPaths(member({ canManageBirthdates: true })), [
      '/birthdate-requests',
      '/missing-birthdates',
    ])
  })

  it('places the Admin section between Appearance and Sign out for a full admin', () => {
    const admin = member({
      role: 'admin',
      canCreate: ['open', 'private'],
      canAssignRoles: true,
      canReadOversight: true,
      canMarkUrgent: true,
      canManageBirthdates: true,
      canModerate: true,
    })
    assert.deepEqual(sectionKeys(admin), ['member', 'appearance', 'admin', 'sign-out'])
    assert.deepEqual(adminPaths(admin), [
      '/roles',
      '/group-sync',
      '/oversight',
      '/reports',
      '/birthdate-requests',
      '/missing-birthdates',
    ])
  })
})
