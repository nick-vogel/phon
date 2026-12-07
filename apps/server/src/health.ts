import { methodNotAllowed, NO_STORE } from './sign-in.ts'

/** What `GET /health` answers: the commit the release workflow tagged this version with. */
export interface Health {
  commit: string | null
}

/**
 * `GET /health`, public and outside the caller limits, so the release workflow's smoke check
 * (scripts/smoke-check.mjs) can always read which commit answers. The release workflow deploys
 * with the commit SHA as the version tag. A version uploaded with no tag, as `wrangler dev` runs,
 * has an empty one, which answers `null`.
 */
export function healthRoute(request: Request, env: Env): Response | null {
  if (new URL(request.url).pathname !== '/health') return null
  if (request.method !== 'GET') return methodNotAllowed()
  const commit = env.CF_VERSION_METADATA.tag || null
  return Response.json({ commit } satisfies Health, { headers: NO_STORE })
}
