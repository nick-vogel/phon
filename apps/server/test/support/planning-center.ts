import { vi } from 'vitest'
import { network } from './network.ts'
import { ADULT_BIRTHDATE } from './people.ts'

/** Planning Center's API origin, the only origin the fake answers for. */
export const PLANNING_CENTER = 'https://api.planningcenteronline.com'

/** The client ID and secret `vitest.config.ts` gives the Worker. */
export const TEST_CLIENT = { id: 'phon-test-client', secret: 'phon-test-secret' } as const

/** The ID token claims the fake signs a person in with. A test may override any of them. */
export interface IdTokenClaims {
  iss: string
  sub: string
  aud: string
  organization_id: number
  organization_name: string
  name: string
  nonce: string
  iat: number
  exp: number
}

interface PendingCode {
  challenge: string
  redirectUri: string
  clientId: string
  scope: string
  claims: IdTokenClaims
  administrator: boolean
  age: FakeAge
  used: boolean
}

/** What `GET /people/v2/me` says of a person's age: their birthdate, and whether they are a child. */
interface FakeAge {
  /** `YYYY-MM-DD`, null for none on file, or undefined to leave the attribute out. */
  birthdate: string | null | undefined
  child: boolean
}

/** Who an access or refresh token was issued to, in which organization, and what it may reach. */
interface Grant {
  personId: string
  organizationId: number
  scope: string
  administrator: boolean
  age: FakeAge
}

/** A person signing in at the fake Planning Center. */
export interface FakeSignIn {
  organizationId: number
  personId: string
  /** Claims to put in the ID token in place of the ones the fake would set. */
  claims?: Partial<IdTokenClaims>
  /** Whether the person is an organization administrator (`site_administrator`). */
  administrator?: boolean
  /** The `birthdate` their People profile holds: absent to leave it out, null for none on file. */
  birthdate?: string | null
  /** Whether People marks them a child (`child`). Default false. */
  child?: boolean
}

/**
 * How the fake answers one person's People profile, `GET /people/v2/people/:id`: an active or an
 * inactive profile (`status`), no such profile (404, as for a deleted profile or one merged into
 * another), or a failed read: 403, 500, 429 on every call, a call that never gets an answer, or a
 * 200 whose body is no JSON.
 */
export type FakeProfile =
  | 'active'
  | 'inactive'
  | 'missing'
  | 'refused'
  | 'server-error'
  | 'rate-limited'
  | 'timeout'
  | 'unparseable'

/**
 * What a held People profile says of the person, active or inactive: their birthdate, an adult's
 * unless the test names one (`null` is none on file), their photo, none unless it names one, and
 * whether People marks them a child, false unless it says so.
 */
export interface FakeProfileFields {
  birthdate?: string | null
  avatar?: string | null
  child?: boolean
}

export interface FakePlanningCenterOptions {
  /** The `expires_in`, in seconds, of the access tokens a code exchange issues. Default 7200. */
  codeTokenLifetime?: number
  /** The `expires_in`, in seconds, of the access tokens a refresh issues. Default 7200. */
  refreshTokenLifetime?: number
  /**
   * How long, in milliseconds, the token endpoint waits before it answers a refresh. Default 0.
   * A stub otherwise answers within one turn of the event loop, where a real refresh is a round
   * trip that lets other calls run while it is out.
   */
  refreshDelayMs?: number
}

/**
 * A fake Planning Center over the network recorder. It plays Planning Center's authorize page
 * (`authorize`) and stubs its token endpoint, checking the form the way Planning Center does. The
 * token endpoint also refreshes, rotating the refresh token, `GET /people/v2/me` answers who an
 * access token belongs to and whether they are an organization administrator, and `GET /people/v2`
 * answers the organization the token's person signed in with, named `Church <organizationId>`
 * unless the test renames it.
 */
export function fakePlanningCenter(options: FakePlanningCenterOptions = {}) {
  const codes = new Map<string, PendingCode>()
  const issued: string[] = []
  const accessGrants = new Map<string, Grant>()
  const refreshGrants = new Map<string, Grant & { used: boolean }>()
  /** The access token each person was issued last. */
  const currentAccess = new Map<string, string>()
  /** Organization names a test set in place of `Church <organizationId>`. */
  const organizationNames = new Map<number, string>()
  /** Administrator status a test changed after the person signed in, by person ID. */
  const administratorNow = new Map<string, boolean>()
  /** Each held People profile, by person ID. */
  const profiles = new Map<string, FakeProfile>()
  /** What each held People profile says of the person, by person ID. */
  const profileFields = new Map<string, FakeProfileFields>()
  /** How many of the next organization reads answer 500. */
  let failingOrganizationReads = 0
  /** The `Retry-After` of each of the next organization reads that answer 429, null for none. */
  let throttledOrganizationReads: Array<string | null> = []
  /** How many of the next organization reads answer with the rate limit reached. */
  let organizationReadsAtLimit = 0

  function issue(grant: Grant, lifetime: number, idToken?: string) {
    const tokens = {
      access_token: `pco-access-${randomPart()}`,
      refresh_token: `pco-refresh-${randomPart()}`,
      ...(idToken === undefined ? {} : { id_token: idToken }),
    }
    issued.push(...Object.values(tokens))
    accessGrants.set(tokens.access_token, grant)
    refreshGrants.set(tokens.refresh_token, { ...grant, used: false })
    currentAccess.set(grant.personId, tokens.access_token)
    return Response.json({
      ...tokens,
      token_type: 'bearer',
      expires_in: lifetime,
      scope: grant.scope,
      created_at: Math.floor(Date.now() / 1000),
    })
  }

  network.stub('POST', `${PLANNING_CENTER}/oauth/token`, async (request) => {
    // Planning Center may refuse a request with no User-Agent.
    if (!request.headers.get('user-agent')) {
      return Response.json({ error: 'forbidden' }, { status: 403 })
    }
    const form = new URLSearchParams(new TextDecoder().decode(await request.arrayBuffer()))
    const client =
      form.get('client_id') === TEST_CLIENT.id && form.get('client_secret') === TEST_CLIENT.secret

    if (form.get('grant_type') === 'refresh_token') {
      if (options.refreshDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.refreshDelayMs))
      }
      const grant = refreshGrants.get(form.get('refresh_token') ?? '')
      const refused = grant === undefined || grant.used || !client
      if (grant !== undefined) grant.used = true
      if (refused) return Response.json({ error: 'invalid_grant' }, { status: 400 })
      return issue(
        {
          personId: grant.personId,
          organizationId: grant.organizationId,
          scope: grant.scope,
          administrator: grant.administrator,
          age: grant.age,
        },
        options.refreshTokenLifetime ?? 7200,
      )
    }

    const pending = codes.get(form.get('code') ?? '')
    const refused =
      pending === undefined ||
      pending.used ||
      form.get('grant_type') !== 'authorization_code' ||
      !client ||
      form.get('client_id') !== pending.clientId ||
      form.get('redirect_uri') !== pending.redirectUri ||
      (await s256(form.get('code_verifier') ?? '')) !== pending.challenge
    if (pending !== undefined) pending.used = true
    if (refused) return Response.json({ error: 'invalid_grant' }, { status: 400 })

    return issue(
      {
        personId: pending.claims.sub,
        organizationId: pending.claims.organization_id,
        scope: pending.scope,
        administrator: pending.administrator,
        age: pending.age,
      },
      options.codeTokenLifetime ?? 7200,
      unsignedJwt(pending.claims),
    )
  })

  network.stub('GET', `${PLANNING_CENTER}/people/v2/me`, (request) => {
    const grant = grantFor(request)
    if (grant === undefined || !grant.scope.split(' ').includes('people')) {
      return Response.json({ errors: [{ status: '401' }] }, { status: 401 })
    }
    return Response.json({
      data: {
        type: 'Person',
        id: grant.personId,
        attributes: {
          site_administrator: administratorNow.get(grant.personId) ?? grant.administrator,
          child: grant.age.child,
          ...(grant.age.birthdate === undefined ? {} : { birthdate: grant.age.birthdate }),
        },
      },
    })
  })

  /** Stubs one person's People profile, answered as `profiles` holds it at the time of the call. */
  function installProfile(personId: string): void {
    network.stubPath('GET', profileUrl(personId), async (request) => {
      if (!request.headers.get('user-agent')) {
        return Response.json({ errors: [{ status: '403' }] }, { status: 403 })
      }
      const grant = grantFor(request)
      if (grant === undefined || !grant.scope.split(' ').includes('people')) {
        return Response.json({ errors: [{ status: '401' }] }, { status: 401 })
      }
      switch (profiles.get(personId) ?? 'missing') {
        case 'active':
          return Response.json({ data: profileRecord(personId, null, profileFields.get(personId)) })
        case 'inactive':
          return Response.json({
            data: profileRecord(personId, '2026-06-01T12:00:00Z', profileFields.get(personId)),
          })
        case 'missing':
          return Response.json({ errors: [{ status: '404', title: 'Not Found' }] }, { status: 404 })
        case 'refused':
          return Response.json({ errors: [{ status: '403', title: 'Forbidden' }] }, { status: 403 })
        case 'server-error':
          return Response.json({ errors: [{ status: '500' }] }, { status: 500 })
        case 'rate-limited':
          return Response.json(
            { errors: [{ status: '429', title: 'Too Many Requests' }] },
            { status: 429, headers: { 'retry-after': '0' } },
          )
        case 'timeout':
          throw new DOMException('The operation timed out.', 'TimeoutError')
        case 'unparseable':
          return new Response('<html>Bad gateway</html>', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
      }
    })
  }

  /**
   * Holds a profile for a person who has none held yet, unless another fake answers for them.
   * `fields` replace what a held profile says too, and leave how it answers.
   */
  function ensureProfile(personId: string, fields?: FakeProfileFields): void {
    if (fields !== undefined) {
      profileFields.set(personId, { ...profileFields.get(personId), ...fields })
    }
    if (profiles.has(personId) || network.hasPathStub('GET', profileUrl(personId))) return
    profiles.set(personId, 'active')
    installProfile(personId)
  }

  // A path stub: `planningCenterGet` adds `per_page` to every read.
  network.stubPath('GET', `${PLANNING_CENTER}/people/v2`, (request) => {
    if (!request.headers.get('user-agent')) {
      return Response.json({ error: 'forbidden' }, { status: 403 })
    }
    const grant = grantFor(request)
    if (grant === undefined || !grant.scope.split(' ').includes('people')) {
      return Response.json({ errors: [{ status: '401' }] }, { status: 401 })
    }
    if (failingOrganizationReads > 0) {
      failingOrganizationReads -= 1
      return Response.json({ errors: [{ status: '500' }] }, { status: 500 })
    }
    const throttle = throttledOrganizationReads.shift()
    if (throttle !== undefined) {
      return Response.json(
        { errors: [{ status: '429', title: 'Too Many Requests' }] },
        { status: 429, headers: throttle === null ? {} : { 'retry-after': throttle } },
      )
    }
    const atLimit = organizationReadsAtLimit > 0
    if (atLimit) organizationReadsAtLimit -= 1
    return Response.json(
      {
        data: {
          type: 'Organization',
          id: String(grant.organizationId),
          attributes: { name: organizationNameOf(grant.organizationId) },
        },
      },
      {
        headers: atLimit
          ? {
              'x-pco-api-request-rate-limit': '100',
              'x-pco-api-request-rate-period': '20',
              'x-pco-api-request-rate-count': '100',
            }
          : {},
      },
    )
  })

  function organizationNameOf(organizationId: number): string {
    return organizationNames.get(organizationId) ?? `Church ${organizationId}`
  }

  /** The grant behind a request's `Authorization: Bearer <access token>`, if any. */
  function grantFor(request: Request): Grant | undefined {
    const match = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')
    return match === null ? undefined : accessGrants.get(match[1] as string)
  }

  return {
    /**
     * Plays the authorize page for one person: reads the `/auth/start` redirect, mints a code bound
     * to its challenge, redirect URI and nonce, and returns the URL Planning Center sends the
     * browser back to.
     */
    authorize(location: string | null, person: FakeSignIn): URL {
      if (location === null) throw new Error('The start route sent no Location')
      const authorize = new URL(location)
      if (`${authorize.origin}${authorize.pathname}` !== `${PLANNING_CENTER}/oauth/authorize`) {
        throw new Error(`Not Planning Center's authorize URL: ${location}`)
      }
      const query = authorize.searchParams
      const redirectUri = query.get('redirect_uri') ?? ''
      const now = Math.floor(Date.now() / 1000)
      const code = `pco-code-${randomPart()}`
      codes.set(code, {
        challenge: query.get('code_challenge') ?? '',
        redirectUri,
        clientId: query.get('client_id') ?? '',
        scope: query.get('scope') ?? '',
        administrator: person.administrator ?? false,
        age: { birthdate: person.birthdate, child: person.child ?? false },
        used: false,
        claims: {
          iss: PLANNING_CENTER,
          sub: person.personId,
          aud: query.get('client_id') ?? '',
          organization_id: person.organizationId,
          organization_name: `Church ${person.organizationId}`,
          name: person.personId,
          nonce: query.get('nonce') ?? '',
          iat: now,
          exp: now + 3600,
          ...person.claims,
        },
      })
      // Everyone who signs in has a People profile.
      ensureProfile(person.personId)
      const back = new URL(redirectUri)
      back.searchParams.set('code', code)
      back.searchParams.set('state', query.get('state') ?? '')
      return back
    },

    /** Every token the fake's token endpoint has issued: access, refresh and ID tokens. */
    issuedTokens(): string[] {
      return [...issued]
    },

    /** The access token the fake issued a person last, by code exchange or by refresh. */
    accessTokenOf(personId: string): string | undefined {
      return currentAccess.get(personId)
    },

    /** The grant behind a request's bearer token, for fakes of other Planning Center APIs. */
    grantFor,

    /**
     * Sets how a person's People profile answers from now on, as an administrator would by setting
     * it inactive, deleting it or merging it into another, or as a failing Planning Center would.
     * `fields` replace the birthdate, photo and child mark it holds; left out, those stay as they
     * were.
     */
    holdProfile(personId: string, profile: FakeProfile, fields?: FakeProfileFields): void {
      profiles.set(personId, profile)
      if (fields !== undefined) profileFields.set(personId, fields)
      installProfile(personId)
    },

    /** Holds an active profile for a person with none held, as everyone in Planning Center has. */
    ensureProfile,

    /** Every read of a People profile so far, as person IDs in call order. */
    profileReads(): string[] {
      return network
        .calls()
        .map((call) => new URL(call.url))
        .filter((url) => url.origin === PLANNING_CENTER)
        .map((url) => /^\/people\/v2\/people\/([^/]+)$/.exec(url.pathname)?.[1])
        .filter((personId): personId is string => personId !== undefined)
    },

    /** Makes a person an organization administrator, or no longer one, for every later check. */
    setAdministrator(personId: string, administrator: boolean): void {
      administratorNow.set(personId, administrator)
    },

    /** Renames an organization in Planning Center People, for every later read. */
    renameOrganization(organizationId: number, name: string): void {
      organizationNames.set(organizationId, name)
    },

    /** Makes the next `count` organization reads (`GET /people/v2`) answer 500. */
    failOrganizationReads(count: number): void {
      failingOrganizationReads = count
    },

    /**
     * Makes the next organization reads answer 429, one for each entry, with the entry as its
     * `Retry-After` (none for null).
     */
    throttleOrganizationReads(retryAfters: Array<string | null>): void {
      throttledOrganizationReads = [...retryAfters]
    },

    /**
     * Makes the next `count` organization reads answer with the rate limit reached: 100 of 100
     * calls used in a 20-second period.
     */
    reachRateLimitOnOrganizationReads(count: number): void {
      organizationReadsAtLimit = count
    },
  }
}

function profileUrl(personId: string): string {
  return `${PLANNING_CENTER}/people/v2/people/${personId}`
}

/**
 * A People profile as Planning Center answers one: its `status`, when it was made inactive, and the
 * birthdate and photo it holds.
 */
function profileRecord(
  personId: string,
  inactivatedAt: string | null,
  { birthdate = ADULT_BIRTHDATE, avatar = null, child = false }: FakeProfileFields = {},
) {
  return {
    type: 'Person',
    id: personId,
    attributes: {
      first_name: personId,
      last_name: '',
      status: inactivatedAt === null ? 'active' : 'inactive',
      inactivated_at: inactivatedAt,
      child,
      birthdate,
      avatar,
    },
  }
}

/** A PKCE verifier and its S256 challenge, made the way the app makes them. */
export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  return { verifier, challenge: await s256(verifier) }
}

/** A random URL-safe value, for a state or a nonce. */
export function randomPart(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(16)))
}

/** A Planning Center organization ID no other test uses. */
export function newOrganizationId(): number {
  return 100_000 + (crypto.getRandomValues(new Uint32Array(1))[0] as number)
}

async function s256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

/** A JWT with Planning Center's header and a signature no one checks. */
function unsignedJwt(claims: IdTokenClaims): string {
  const encode = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)))
  const signature = base64url(crypto.getRandomValues(new Uint8Array(32)))
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}.${signature}`
}

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Resolves `setTimeout` waits of at least 1 s on the next macrotask and advances `Date.now()`
 * inside the callback when the wait actually completes, so Planning Center `Retry-After` and
 * pacing tests assert real call-timestamp gaps without sleeping on the wall clock (and still fail
 * if production code fires a wait without awaiting it).
 */
export function fastForwardSecondWaits(): { waitedSeconds: number[]; restore: () => void } {
  const waitedSeconds: number[] = []
  let now = Date.now()
  const realSetTimeout = globalThis.setTimeout
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const timers = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    callback: (...args: unknown[]) => void,
    ms?: number,
    ...args: unknown[]
  ) => {
    if (typeof ms === 'number' && ms >= 1_000) {
      waitedSeconds.push(ms / 1_000)
      return realSetTimeout(() => {
        now += ms
        callback(...args)
      }, 0)
    }
    return realSetTimeout(callback, ms, ...args)
  }) as typeof setTimeout)
  return {
    waitedSeconds,
    restore: () => {
      timers.mockRestore()
      clock.mockRestore()
    },
  }
}
