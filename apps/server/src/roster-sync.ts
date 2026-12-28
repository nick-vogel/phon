import { ageGroup, utcToday } from './age.ts'
import { syncedAvatar } from './avatar.ts'
import { channelObjectName } from './channel.ts'
import type { PendingEviction, SyncedRoster } from './church-directory.ts'
import { REGISTRY_NAME } from './church-registry.ts'
import {
  type Collection,
  isOrganizationAdministrator,
  PlanningCenterStatusError,
  personBirthdate,
  planningCenterGet,
  type Resource,
  readOrganizationName,
} from './planning-center.ts'
import {
  readGroups,
  readGroupTypes,
  type SyncedGroup,
  type SyncedGroupType,
  smallGroupChannelId,
} from './small-groups.ts'

/**
 * The roster sync: Planning Center Services, and the Groups of the Group types an admin turned on,
 * are the source of truth for who is in which channel.
 * Each Cron Trigger tick syncs every church with a connected sync account, one after another, and
 * reads only with that account's token, never a volunteer's.
 */

/** A team's channel, keyed on its Planning Center team ID so it survives a rename. */
export function teamChannelId(teamId: string): string {
  return `team-${teamId}`
}

/** The church-wide channels every sync keeps, created once and never renamed by a sync. */
const CHURCH_WIDE = [
  { channelId: 'general', name: 'general', kind: 'open' },
  { channelId: 'off-topic', name: 'off-topic', kind: 'open' },
  { channelId: 'prayer-requests', name: 'prayer-requests', kind: 'open' },
  { channelId: 'announcements', name: 'announcements', kind: 'announcements' },
  { channelId: 'team-leads', name: 'team-leads', kind: 'team-leads' },
] as const

/**
 * What Planning Center Services holds: its people on any team, each with their birthdate
 * (`YYYY-MM-DD`) or null for none on file and their `photo_url` as Services sent it (null for
 * none), and its live teams.
 */
export interface ServicesRoster {
  people: Array<{
    personId: string
    name: string
    birthdate: string | null
    photoUrl: string | null
  }>
  teams: Array<{ teamId: string; name: string; memberIds: string[]; leaderIds: string[] }>
}

/**
 * Syncs every church with a connected sync account. One church's failure stops only its sync. A
 * church with no stored name has it read and stored first (the backfill for a church connected
 * before names, or whose connect-time read failed).
 */
export async function syncAllChurches(env: Env): Promise<void> {
  const churches = await env.CHURCH_REGISTRY.getByName(REGISTRY_NAME).churches()
  for (const { churchId, name } of churches) {
    try {
      await syncChurch(env, churchId, { named: name !== null })
    } catch (error) {
      console.error(`Roster sync for ${churchId} failed; the next tick tries again`, error)
    }
  }
}

/**
 * Syncs one church: refreshes the sync account's token when it is about to expire (storing the
 * new pair before anything else), reads the whole roster (Services teams, the Group types, and the
 * Groups of the enabled types) and the People profile of each admin and chat admin it does not
 * list, and of each person who left under 13, and applies it only once all of it was read. A
 * birthdate stored while it reads is newer than what it read and stays, and a person it took out
 * stays out (`applyRoster`). With no Group type on that the latest sync saw, a failed Group types
 * read does not stop it: Services alone is applied. When
 * Services lists no one who may be in Phon and the last sync found people on teams, those people
 * stay as they were (`applyRoster`), and the log says so. The same goes for the synced Groups. A person who lost a channel, in this sync or an earlier one, has their live sockets on
 * it closed, the sessions past their lifetime are swept and their sockets closed, and the email
 * sign-in rows no one can use again and the birthdates under 13 of people who left are swept,
 * whether or not this sync's read succeeds.
 */
export async function syncChurch(
  env: Env,
  churchId: string,
  options: { named: boolean } = { named: true },
): Promise<void> {
  const directory = env.CHURCH_DIRECTORY.getByName(churchId)
  try {
    await readAndApplyRoster(env, directory, churchId, options.named)
  } finally {
    // Before the closes, which take the sockets of the sessions it ends.
    await pruneSessions(directory, churchId)
    await closeLostSockets(env, directory, churchId)
    await pruneEmailSignIn(directory, churchId)
    await pruneUnder13Birthdates(directory, churchId)
  }
}

/**
 * Deletes the church's sessions past their lifetime. A failed sweep is logged and never fails the
 * church's sync; the next tick tries again. Never throws.
 */
async function pruneSessions(directory: Directory, churchId: string): Promise<void> {
  try {
    await directory.pruneSessions(churchId)
  } catch (error) {
    console.error(
      `Sweeping ${churchId}'s expired sessions failed; the next tick tries again`,
      error,
    )
  }
}

/**
 * Deletes the birthdates under 13 still on file for people who left the church. A failed sweep is
 * logged and never fails the church's sync; the next tick tries again. Never throws.
 */
async function pruneUnder13Birthdates(directory: Directory, churchId: string): Promise<void> {
  try {
    await directory.pruneUnder13Birthdates(churchId)
  } catch (error) {
    console.error(
      `Sweeping ${churchId}'s birthdates under 13 failed; the next tick tries again`,
      error,
    )
  }
}

/**
 * Deletes the church's email sign-in codes, sends and name choices no one can use again. A failed
 * sweep is logged and never fails the church's sync; the next tick tries again. Never throws.
 */
async function pruneEmailSignIn(directory: Directory, churchId: string): Promise<void> {
  try {
    await directory.pruneEmailSignIn(churchId)
  } catch (error) {
    console.error(
      `Sweeping ${churchId}'s email sign-in rows failed; the next tick tries again`,
      error,
    )
  }
}

export type Directory = ReturnType<Env['CHURCH_DIRECTORY']['getByName']>

async function readAndApplyRoster(
  env: Env,
  directory: Directory,
  churchId: string,
  named: boolean,
) {
  const accessToken = await directory.syncAccessToken(churchId)
  if (accessToken === null) return
  if (!named) await backfillName(env, churchId, accessToken)

  // Asked before the first read, so a birthdate stored at any point after it wins over that read.
  const birthdatesAsOf = await directory.latestBirthdateWrite(churchId)
  const roster = await readRoster(accessToken)
  // Read before the Groups: a toggle that lands during the read is applied at the next tick.
  const enabledTypes = await directory.enabledGroupTypes(churchId)
  const enabled = new Set(enabledTypes.map((type) => type.groupTypeId))
  let groupTypes: SyncedGroupType[] | null
  try {
    groupTypes = await readGroupTypes(accessToken)
  } catch (error) {
    // With a Group type on that the latest sync saw, a roster without its Groups would mark their
    // members as left, so the sync fails and the next tick tries again. A type on that Planning
    // Center no longer has has no Groups to keep, so with none seen, Services is the whole roster.
    if (enabledTypes.some((type) => type.present)) throw error
    console.error(`Reading ${churchId}'s Group types failed; applying Services alone`, error)
    groupTypes = null
  }
  const groups =
    groupTypes === null
      ? []
      : await readGroups(
          accessToken,
          groupTypes.map((type) => type.groupTypeId).filter((id) => enabled.has(id)),
        )
  const profiles = await readProfiles(accessToken, groupOnlyPeople(roster, groups))
  const synced = toSyncedRoster(roster, groupTypes, groups, profiles)
  const holders = await unlistedRoleHolders(directory, churchId, accessToken, synced)
  const noLongerUnder13 = await unlistedNoLongerUnder13(directory, churchId, accessToken, synced)
  const { teamsHeld, groupsHeld } = await directory.applyRoster(churchId, {
    ...synced,
    dropped: [...synced.dropped, ...holders.dropped],
    departed: holders.departed,
    roleHolders: holders.kept,
    noLongerUnder13,
    enabledGroupTypes: [...enabled],
    birthdatesAsOf,
  })
  // An account that lost its Services access can read empty lists rather than an error, and
  // applying them would sign out every member. A church whose teams really emptied is held too.
  if (teamsHeld) {
    console.error(
      `Roster sync for ${churchId} held back its teams: Planning Center listed no one on any Services team, and the last sync did. Everyone on a team stays on it; the next tick tries again`,
    )
  }
  // The same for Groups. An admin lets the people of a Group type go by turning its sync off.
  if (groupsHeld) {
    console.error(
      `Roster sync for ${churchId} held back its Groups: Planning Center listed no one in any synced Group, and the last sync did. Everyone in a Group of a type whose sync is on stays in it; the next tick tries again`,
    )
  }
}

/**
 * Reads the People profile of each person who left Phon under 13 and whom the roster does not list,
 * and answers those it now finds old enough (`SyncedRoster.noLongerUnder13`), so an administrator on
 * no team can connect the church again once Planning Center holds their right birthdate. Any other
 * answer, a profile with no birthdate among them, leaves the person refused until the next sync.
 */
async function unlistedNoLongerUnder13(
  directory: Directory,
  churchId: string,
  accessToken: string,
  roster: SyncedRoster,
): Promise<string[]> {
  const today = utcToday()
  const listed = new Set([...roster.people.map((person) => person.personId), ...roster.dropped])
  const found: string[] = []
  for (const personId of await directory.leftUnder13Ids(churchId)) {
    if (listed.has(personId)) continue
    const read = await readProfile(accessToken, personId)
    if (read.found !== 'active') continue
    const { birthdate, child } = read.profile
    if (birthdate !== null && !child && ageGroup(birthdate, today) !== 'under-13') {
      found.push(personId)
    }
  }
  return found
}

/** What the People profiles of the admins and chat admins the roster does not list say of them. */
interface UnlistedRoleHolders {
  /** Those whose profile is active, with the birthdate and photo they keep. */
  kept: NonNullable<SyncedRoster['roleHolders']>
  /** Those whose active profile makes them under 13, or marks them a child. */
  dropped: string[]
  /** Those whose profile is inactive or gone. */
  departed: string[]
}

/**
 * Reads the People profile of each admin and chat admin the roster does not list. An active one
 * gives them their birthdate and photo by the same rules as everyone else in the roster: under 13,
 * or marked a child, drops them, and only an adult keeps a photo (`syncedAvatar`). An inactive one, or one that is
 * gone (404: deleted, or merged into another profile, which deletes it), takes them out.
 * A gone profile counts only while the sync account is still an organization administrator, who
 * can read every profile, so a narrowed sync account never takes anyone out. Any other answer,
 * a refusal, a rate limit, a server error, a call that fails or a body that is not a profile,
 * leaves the person as they are, and the count of them is logged without who they are.
 */
async function unlistedRoleHolders(
  directory: Directory,
  churchId: string,
  accessToken: string,
  roster: SyncedRoster,
): Promise<UnlistedRoleHolders> {
  const today = utcToday()
  const listed = new Set([...roster.people.map((person) => person.personId), ...roster.dropped])
  const holders = (await directory.roleHolders(churchId)).filter((id) => !listed.has(id))
  const kept: UnlistedRoleHolders['kept'] = []
  const dropped: string[] = []
  const departed: string[] = []
  const gone: string[] = []
  let unread = 0
  for (const personId of holders) {
    const read = await readProfile(accessToken, personId)
    if (read.found === 'active') {
      const { birthdate, avatar, child } = read.profile
      if (child || ageGroup(birthdate, today) === 'under-13') dropped.push(personId)
      else kept.push({ personId, birthdate, avatar: syncedAvatar(avatar, birthdate, today) })
    } else if (read.found === 'inactive') departed.push(personId)
    else if (read.found === 'missing') gone.push(personId)
    else if (read.found === 'unknown') unread += 1
  }
  if (gone.length > 0) {
    if (await isOrganizationAdministrator(accessToken)) departed.push(...gone)
    else unread += gone.length
  }
  if (unread > 0) {
    console.error(
      `Reading ${unread} role holders' People profiles in ${churchId} gave no answer to go on; they stay as they are`,
    )
  }
  return { kept, dropped, departed }
}

/**
 * Reads a nameless church's Planning Center name and stores it, never replacing a stored one. A
 * failed read is logged and never stops the church's roster sync; the next tick tries again.
 */
async function backfillName(env: Env, churchId: string, accessToken: string): Promise<void> {
  try {
    const name = await readOrganizationName(accessToken)
    if (name !== null) await env.CHURCH_REGISTRY.getByName(REGISTRY_NAME).nameChurch(churchId, name)
  } catch (error) {
    console.error(`Reading ${churchId}'s name failed; the next tick tries again`, error)
  }
}

/**
 * Closes the sockets of every pending eviction, each on its own, so one failing channel stops
 * only its own eviction. A failed one stays pending, and the next sync retries it. Never throws.
 * The roster sync runs it after each sync, and the Worker after an admin sets a private channel's
 * members or ends a person's sessions.
 */
export async function closeLostSockets(env: Env, directory: Directory, churchId: string) {
  let pending: PendingEviction[]
  try {
    pending = await directory.pendingEvictions(churchId)
  } catch (error) {
    console.error(`Reading ${churchId}'s pending evictions failed; the next tick retries`, error)
    return
  }
  for (const eviction of pending) {
    try {
      const channel = env.CHANNEL.getByName(channelObjectName(churchId, eviction.channelId))
      if (eviction.endedOnly) {
        await channel.evict(eviction.personId, { churchId, channelId: eviction.channelId })
      } else await channel.evict(eviction.personId)
      // Their unread mentions there leave their total in the same step that clears the eviction,
      // so a retried eviction never takes them twice.
      const mentions = eviction.takeMentions
        ? (await channel.summaryFor(churchId, eviction.channelId, eviction.personId)).mentions
        : 0
      await directory.evicted(churchId, eviction, mentions)
    } catch (error) {
      console.error(
        `Closing ${eviction.personId}'s sockets on ${eviction.channelId} in ${churchId} failed; the next tick retries`,
        error,
      )
    }
  }
}

/**
 * Reads every live Services team, its people and its leaders. Archived or deleted teams and
 * archived people are skipped, and a leader counts as a member of their own team.
 */
export async function readRoster(accessToken: string): Promise<ServicesRoster> {
  const people = new Map<
    string,
    { name: string; birthdate: string | null; photoUrl: string | null }
  >()
  const teams: ServicesRoster['teams'] = []

  const listed = await planningCenterGet('/services/v2/teams', accessToken)
  for (const team of listed.data) {
    if (team.attributes?.archived_at || team.attributes?.deleted_at) continue

    const members = await planningCenterGet(`/services/v2/teams/${team.id}/people`, accessToken)
    const memberIds = new Set<string>()
    for (const person of members.data) {
      if (person.attributes?.archived === true) continue
      memberIds.add(person.id)
      people.set(person.id, {
        name: personName(person),
        birthdate: personBirthdate(person),
        photoUrl: photoOf(person, 'photo_url'),
      })
    }

    const leaders = await planningCenterGet(
      `/services/v2/teams/${team.id}/team_leaders?include=people`,
      accessToken,
    )
    const leaderIds = new Set<string>()
    for (const leader of leaders.data) {
      const personId = leader.relationships?.person?.data?.id
      if (personId === undefined) continue
      const person = leaders.included.find(
        (record) => record.type === 'Person' && record.id === personId,
      )
      if (person?.attributes?.archived === true) continue
      leaderIds.add(personId)
      memberIds.add(personId)
      if (!people.has(personId)) {
        people.set(personId, {
          name: person ? personName(person) : personId,
          birthdate: person ? personBirthdate(person) : null,
          photoUrl: person ? photoOf(person, 'photo_url') : null,
        })
      }
    }

    teams.push({
      teamId: team.id,
      name: String(team.attributes?.name ?? team.id),
      memberIds: [...memberIds],
      leaderIds: [...leaderIds],
    })
  }

  return {
    people: [...people].map(([personId, person]) => ({ personId, ...person })),
    teams,
  }
}

/**
 * The people, channels and memberships a Services roster and the synced Groups make. A person on a
 * team serves and keeps their Services name, birthdate and photo; a person only in Groups serves on
 * none, and takes the birthdate and photo Planning Center People holds for them. Each keeps their
 * photo only as the avatar rule allows (`syncedAvatar`), so a minor's never leaves this function.
 * A person under 13, or one Groups
 * marks as a child, is dropped first, from the people, every team's members and leaders, and every
 * Group, so nothing about them reaches the directory but their ID among the dropped, which takes
 * them out whatever their role.
 */
function toSyncedRoster(
  roster: ServicesRoster,
  groupTypes: SyncedGroupType[] | null,
  groups: SyncedGroup[],
  profiles: Map<string, PeopleProfile>,
): SyncedRoster {
  const today = utcToday()
  const children = new Set(
    groups.flatMap((group) => group.members.filter((m) => m.child).map((m) => m.personId)),
  )
  const everyone = new Map<
    string,
    {
      personId: string
      name: string
      serves: boolean
      birthdate: string | null
      avatar: string | null
    }
  >()
  for (const { photoUrl, ...person } of roster.people) {
    everyone.set(person.personId, {
      ...person,
      serves: true,
      avatar: syncedAvatar(photoUrl, person.birthdate, today),
    })
  }
  for (const { personId, name } of groups.flatMap((group) => group.members)) {
    if (everyone.has(personId)) continue
    const profile = profiles.get(personId)
    const birthdate = profile?.birthdate ?? null
    everyone.set(personId, {
      personId,
      name,
      serves: false,
      birthdate,
      avatar: syncedAvatar(profile?.avatar ?? null, birthdate, today),
    })
  }
  const people = [...everyone.values()].filter(
    (person) =>
      !children.has(person.personId) &&
      profiles.get(person.personId)?.child !== true &&
      ageGroup(person.birthdate, today) !== 'under-13',
  )
  const kept = new Set(people.map((person) => person.personId))
  const dropped = [...everyone.keys()].filter((personId) => !kept.has(personId))
  const teams = roster.teams.map((team) => ({
    ...team,
    memberIds: team.memberIds.filter((personId) => kept.has(personId)),
    leaderIds: team.leaderIds.filter((personId) => kept.has(personId)),
  }))
  const leaders = new Set(teams.flatMap((team) => team.leaderIds))
  return {
    people,
    dropped,
    groupTypes,
    channels: [
      ...teams.map((team) => ({
        channelId: teamChannelId(team.teamId),
        name: team.name,
        kind: 'team' as const,
        keepName: false,
      })),
      ...groups.map((group) => ({
        channelId: smallGroupChannelId(group.groupId),
        name: group.name,
        kind: 'small-group' as const,
        keepName: false,
        groupTypeId: group.groupTypeId,
      })),
      ...CHURCH_WIDE.map((channel) => ({ ...channel, keepName: true })),
    ],
    memberships: [
      ...teams.flatMap((team) =>
        team.memberIds.map((personId) => ({ channelId: teamChannelId(team.teamId), personId })),
      ),
      ...[...leaders].map((personId) => ({ channelId: 'team-leads', personId })),
      ...groups.flatMap((group) =>
        group.members
          .filter(({ personId }) => kept.has(personId))
          .map(({ personId }) => ({ channelId: smallGroupChannelId(group.groupId), personId })),
      ),
    ],
    leaders: teams.flatMap((team) =>
      team.leaderIds.map((personId) => ({ channelId: teamChannelId(team.teamId), personId })),
    ),
  }
}

/**
 * The people in a synced Group who are on no Services team and whom Groups does not mark as a
 * child: the ones whose birthdate and photo the sync reads from Planning Center People.
 */
function groupOnlyPeople(roster: ServicesRoster, groups: SyncedGroup[]): string[] {
  const onTeams = new Set(roster.people.map((person) => person.personId))
  const wanted = new Set<string>()
  for (const member of groups.flatMap((group) => group.members)) {
    if (!member.child && !onTeams.has(member.personId)) wanted.add(member.personId)
  }
  return [...wanted]
}

/**
 * What the sync reads of a person from their Planning Center People profile: the `YYYY-MM-DD`
 * birthdate on file or null for none, their `avatar` as People sent it or null for none, and whether
 * People marks them a child.
 */
export interface PeopleProfile {
  birthdate: string | null
  avatar: string | null
  child: boolean
}

/**
 * Reads each person's birthdate, photo and child mark from Planning Center People
 * (`GET /people/v2/people/:id`), with the sync account's token.
 */
export async function readProfiles(
  accessToken: string,
  personIds: string[],
): Promise<Map<string, PeopleProfile>> {
  const profiles = new Map<string, PeopleProfile>()
  for (const personId of personIds) {
    const read = await planningCenterGet(
      `/people/v2/people/${encodeURIComponent(personId)}`,
      accessToken,
    )
    const person = read.data.find((record) => record.id === personId)
    profiles.set(
      personId,
      person ? profileOf(person) : { birthdate: null, avatar: null, child: false },
    )
  }
  return profiles
}

/**
 * What one read of a People profile found: an active or an inactive one (its `status`), with the
 * birthdate, photo and child mark it holds; none at all (`missing`, a 404); or nothing to go on (`unknown`).
 */
export type ProfileRead =
  | { found: 'active' | 'inactive'; profile: PeopleProfile }
  | { found: 'missing' }
  | { found: 'unknown' }

/**
 * Reads one person's People profile (`GET /people/v2/people/:id`) with the sync account's token,
 * paced and retried as every sync read is. A 404 is `missing`. Every other failure is `unknown`:
 * a refusal, 429 after the retries, a server error, a call that throws, a body that is no JSON, a
 * record for anyone else, and a `status` other than `active` or `inactive`. Never throws.
 */
export async function readProfile(accessToken: string, personId: string): Promise<ProfileRead> {
  let read: Collection
  try {
    read = await planningCenterGet(`/people/v2/people/${encodeURIComponent(personId)}`, accessToken)
  } catch (error) {
    return error instanceof PlanningCenterStatusError && error.status === 404
      ? { found: 'missing' }
      : { found: 'unknown' }
  }
  const person = read.data.length === 1 ? read.data[0] : undefined
  if (person?.type !== 'Person' || person.id !== personId) return { found: 'unknown' }
  const status = person.attributes?.status
  if (status !== 'active' && status !== 'inactive') return { found: 'unknown' }
  return { found: status, profile: profileOf(person) }
}

/** The birthdate, photo and child mark a People profile holds. */
function profileOf(person: Resource): PeopleProfile {
  return {
    birthdate: personBirthdate(person),
    avatar: photoOf(person, 'avatar'),
    child: person.attributes?.child === true,
  }
}

function personName(person: Resource): string {
  const { full_name, first_name, last_name } = person.attributes ?? {}
  if (typeof full_name === 'string' && full_name.trim() !== '') return full_name.trim()
  const parts = [first_name, last_name].filter((part) => typeof part === 'string' && part !== '')
  return parts.length > 0 ? parts.join(' ') : person.id
}

/**
 * A Planning Center person's photo URL under the attribute this API names it (Services'
 * `photo_url`, People's `avatar`), as sent, or null for none or for one that is no string.
 */
function photoOf(person: Resource, attribute: 'photo_url' | 'avatar'): string | null {
  const url = person.attributes?.[attribute]
  return typeof url === 'string' ? url : null
}
