import { hex } from './session.ts'

/**
 * Hashes under the Worker secret `EMAIL_HASH_KEY`. A plain hash of a guessable text, such as six
 * digits, an address or a person's ID, is confirmed by hashing it again; a keyed one is not.
 *
 * Email code sign-in and the ID KLIPY gets share the key, and the start of the hashed text keeps
 * them apart: email hashes a code or `<churchId>:<address>`, and any other use starts its text with
 * a name that holds a space and ends in a colon, which neither can (`CHURCH_ID` allows no space).
 */

/** The HMAC-SHA-256 of a text under the `EMAIL_HASH_KEY` secret's UTF-8 bytes, hex encoded. */
export async function keyedHash(env: Env, text: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(emailHashKey(env)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

/**
 * The `EMAIL_HASH_KEY` secret. Throws an error that names it when it is missing or empty, which
 * `wrangler dev` allows with only a warning, in place of Web Crypto's bare `DataError`.
 */
function emailHashKey(env: Env): string {
  const key: unknown = env.EMAIL_HASH_KEY
  if (typeof key === 'string' && key !== '') return key
  throw new Error(
    'EMAIL_HASH_KEY is missing or empty, so email code sign-in and GIF search cannot hash. ' +
      'For wrangler dev, set it in the local env that `pnpm dev:server` reads (see .env.example); ' +
      'on the deployed Worker, push it from phon/prod.env in the secrets repo.',
  )
}
