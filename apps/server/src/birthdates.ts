import type { BirthdateStatus } from '@phon/api-types'
import { isMinor } from './age.ts'
import type { Refusal } from './church-directory.ts'
import { birthdateRequestPushes, sendPushes } from './expo-push.ts'
import type { Identity } from './identity.ts'
import { readBirthdate, updateBirthdate } from './planning-center.ts'
import { closeLostSockets, type Directory } from './roster-sync.ts'

/**
 * A person's own birthdate entry and an admin's approval of one. Planning Center stays the one
 * source of a birthdate: before any write, the person is read from Planning Center with the sync
 * account's token, never the person's, so a birthdate Planning Center already holds is never
 * overwritten.
 */

/**
 * Why a birthdate could not be written to Planning Center: the church has no sync connection
 * (`unavailable`, 503), or Planning Center refused the read, the write or the token refresh
 * before them (`write-failed`, 502). A person's own entry gets `write-failed` too while an approval
 * of theirs is being written. No birthdate changes in any of these. A person's own under-18 entry
 * has dropped their waiting request by the time Planning Center is asked.
 */
export type WriteRefusal = 'unavailable' | 'write-failed'

/**
 * `PUT /me/birthdate`. Before writing an under-18 birthdate or asking an admin to approve an 18+
 * one, Phon reads the person from Planning Center with the sync account's token. When Planning
 * Center already holds a birthdate, that one is stored, any pending request is dropped, the age
 * rule is applied (live sockets closed if under 18), and this answers `conflict`. Under 18 a
 * birthdate is written to Planning Center and stored (a role is taken away, and under 13 the person
 * is taken out), and a pending request is dropped first, even when the write then fails; 18 or older
 * it waits for an admin's approval and alerts the admins and the person's team leaders (a failed
 * read or missing sync connection on the 18+ path still leaves it pending, since approval reads
 * again before writing).
 */
export async function enterBirthdate(
  env: Env,
  identity: Identity,
  birthdate: unknown,
): Promise<BirthdateStatus | Refusal | WriteRefusal> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  const entry = await directory.birthdateEntry(identity, birthdate)
  if (typeof entry === 'string') return entry

  if (entry.outcome === 'pending') {
    if ((await heldBirthdate(env, directory, identity, identity.personId)) === 'conflict') {
      return 'conflict'
    }
    try {
      await sendPushes(
        env,
        identity.churchId,
        birthdateRequestPushes(entry.name, identity.personId, entry.devices),
      )
    } catch (error) {
      console.error(`Alerting about ${identity.personId}'s birthdate request failed`, error)
    }
    return directory.birthdateStatus(identity)
  }

  const written = await writeBirthdate(env, directory, identity, identity.personId, entry.birthdate)
  if (written !== 'written') return written
  // Under 18 takes a role away, and under 13 the person, and either can close a channel to them.
  await closeLostSockets(env, directory, identity.churchId)
  if (entry.ageGroup === 'under-13') {
    return { birthdate: entry.birthdate, pendingBirthdate: null, ageGroup: 'under-13' }
  }
  return directory.birthdateStatus(identity)
}

/**
 * `POST /birthdate-requests/:personId/approval`: an admin approves the pending birthdate they saw
 * (`seen`, left out by an older app), or gets `changed` when the person entered another one since.
 * The birthdate is written to Planning Center (after checking that Planning Center holds none) and
 * then stored. The request is checked again after that read, right before the write, so one the
 * person replaced or an admin declined meanwhile is not written. A birthdate the person enters
 * during the write itself is refused, and they are told to try again. That hold is in the
 * directory's memory for at most a minute, so a restart of the directory or a slower write lets an
 * entry through, and Planning Center then keeps whichever it takes last. A failed read or write keeps the request. When Planning Center
 * already holds a birthdate, that one is stored, the request is dropped, the age rule is applied,
 * and this answers `conflict`.
 */
export async function approveBirthdate(
  env: Env,
  identity: Identity,
  personId: string,
  seen?: string,
): Promise<'approved' | 'changed' | Refusal | WriteRefusal> {
  const directory = env.CHURCH_DIRECTORY.getByName(identity.churchId)
  const approval = await directory.approvalOf(identity, personId, seen)
  if (typeof approval === 'string') return approval
  const held = await heldBirthdate(env, directory, identity, personId)
  if (typeof held === 'string') return held
  const waiting = await directory.startApproval(identity, personId, seen)
  if (typeof waiting === 'string') return waiting
  const { birthdate, write } = waiting
  try {
    const stored = await storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
    return stored === 'written' ? 'approved' : stored
  } finally {
    try {
      await directory.endApproval(write)
    } catch (error) {
      console.error(`Ending ${personId}'s approval in ${identity.churchId} failed`, error)
    }
  }
}

async function heldBirthdate(
  env: Env,
  directory: Directory,
  identity: Identity,
  personId: string,
): Promise<{ accessToken: string } | 'conflict' | WriteRefusal> {
  let accessToken: string | null
  try {
    accessToken = await directory.syncAccessToken(identity.churchId)
  } catch (error) {
    console.error(`Refreshing ${identity.churchId}'s sync token for a birthdate failed`, error)
    return 'write-failed'
  }
  if (accessToken === null) return 'unavailable'
  const existing = await readBirthdate(personId, accessToken)
  if (existing === 'failed') {
    console.error(
      `Reading ${personId}'s birthdate from Planning Center in ${identity.churchId} failed`,
    )
    return 'write-failed'
  }
  if (existing !== null) {
    await directory.recordBirthdate(identity.churchId, personId, existing)
    if (isMinor(existing)) await closeLostSockets(env, directory, identity.churchId)
    return 'conflict'
  }
  return { accessToken }
}

async function writeBirthdate(
  env: Env,
  directory: Directory,
  identity: Identity,
  personId: string,
  birthdate: string,
): Promise<'written' | 'conflict' | WriteRefusal> {
  const held = await heldBirthdate(env, directory, identity, personId)
  if (typeof held === 'string') return held
  return storeBirthdate(directory, identity, personId, birthdate, held.accessToken)
}

/** Writes a birthdate to Planning Center, which holds none, and then stores it. */
async function storeBirthdate(
  directory: Directory,
  identity: Identity,
  personId: string,
  birthdate: string,
  accessToken: string,
): Promise<'written' | 'write-failed'> {
  if (!(await updateBirthdate(personId, birthdate, accessToken))) {
    console.error(`Planning Center refused ${personId}'s birthdate in ${identity.churchId}`)
    return 'write-failed'
  }
  await directory.recordBirthdate(identity.churchId, personId, birthdate)
  return 'written'
}
