#!/usr/bin/env node
// The smoke check after a release (phon#45), and after a rollback once phon#54 adds that workflow.
// It proves the Worker that answers is the expected commit and that it works. `GET /health` must
// name the commit, and `GET /churches`, a public route that reads the church registry's Durable
// Object, must answer 200 with its list.
//
//   node scripts/smoke-check.mjs --origin https://api.phon.chat --commit <sha>
//
// A new version can take a few seconds to reach every Cloudflare location, so a failed attempt is
// tried again for about a minute. Each failed attempt prints what failed, and when every attempt
// fails the check exits 1 naming the last failure. It exits 2 when it was called wrong.
import { parseArgs } from 'node:util'

function stop(code, problem) {
  console.error(`smoke-check: ${problem}`)
  process.exit(code)
}

let values
try {
  ;({ values } = parseArgs({
    options: {
      origin: { type: 'string' },
      commit: { type: 'string' },
      attempts: { type: 'string', default: '12' },
      'wait-ms': { type: 'string', default: '5000' },
      // How long one request may take before its attempt counts as failed.
      'timeout-ms': { type: 'string', default: '10000' },
    },
  }))
} catch (error) {
  stop(2, error instanceof Error ? error.message : String(error))
}
for (const name of ['origin', 'commit']) {
  if (!values[name]) stop(2, `pass --${name}`)
}
const attempts = Number(values.attempts)
const waitMs = Number(values['wait-ms'])
const timeoutMs = Number(values['timeout-ms'])
if (!Number.isInteger(attempts) || attempts < 1) stop(2, '--attempts takes a whole number from 1')
if (!Number.isInteger(waitMs) || waitMs < 0) stop(2, '--wait-ms takes a whole number from 0')
if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
  stop(2, '--timeout-ms takes a whole number from 1')
}
const { origin, commit } = values

let failure = null
for (let attempt = 1; attempt <= attempts; attempt += 1) {
  failure = (await checkHealth()) ?? (await checkChurches())
  if (failure === null) {
    console.log(`${origin} answers commit ${commit}, and GET /churches answers its list.`)
    process.exit(0)
  }
  console.log(`Attempt ${attempt} of ${attempts}: ${failure}`)
  if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, waitMs))
}
stop(1, `failed after ${attempts} attempts: ${failure}`)

/** Null when `GET /health` names the expected commit, or what it answered instead. */
async function checkHealth() {
  const answer = await getJson('/health')
  if (typeof answer === 'string') return answer
  const named = answer.body?.commit
  if (named === commit) return null
  return `GET /health names commit ${JSON.stringify(named ?? null)}, not ${commit}.`
}

/** Null when `GET /churches` answers its list, or what it answered instead. */
async function checkChurches() {
  const answer = await getJson('/churches')
  if (typeof answer === 'string') return answer
  if (Array.isArray(answer.body?.churches)) return null
  return 'GET /churches answered 200 with no list of churches.'
}

/** The JSON body of a 200 answer, or a sentence naming the route and what went wrong. */
async function getJson(path) {
  let response
  try {
    response = await fetch(new URL(path, origin), {
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    return `GET ${path} failed: ${error instanceof Error ? (error.cause?.message ?? error.message) : String(error)}.`
  }
  if (response.status !== 200) return `GET ${path} answered ${response.status}, not 200.`
  try {
    return { body: await response.json() }
  } catch {
    return `GET ${path} answered 200 with a body that is not JSON.`
  }
}
