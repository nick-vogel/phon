/**
 * What the route modules share: the plain answers, and reading a JSON object. It imports nothing,
 * so a module the Node tests load, such as `caller-limits.ts`, can use it.
 */

export const NO_STORE = { 'cache-control': 'no-store' }

export function noContent(): Response {
  return new Response(null, { status: 204 })
}

export function badRequest(): Response {
  return new Response('Bad request', { status: 400 })
}

export function signInFirst(): Response {
  return new Response('Sign in first', { status: 401 })
}

export function forbidden(): Response {
  return new Response('Forbidden', { status: 403 })
}

export function notFound(): Response {
  return new Response('Not found', { status: 404 })
}

export function methodNotAllowed(): Response {
  return new Response('Method not allowed', { status: 405 })
}

/** A request's JSON body when it is an object, or null. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    return parseJsonObject(await request.text())
  } catch {
    return null
  }
}

/** The JSON object a text holds, or null for anything else. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
