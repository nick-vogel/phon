#!/usr/bin/env node
// The rollback workflow's refusal (phon#54): Cloudflare cannot roll a Worker back across a Durable
// Object migration, so a rollback goes only to a version deployed with the newest migration tag
// in the checked-out wrangler.jsonc, or a later one. The workflow checks out the newest release's
// tag. A release deploys each version with its commit SHA as the version's tag, and that commit's
// wrangler.jsonc holds the migrations the version was deployed with.
//
//   wrangler versions view <version-id> --json > version.json
//   node scripts/check-rollback-target.mjs --version-id <version-id> --version-file version.json \
//     --config apps/server/wrangler.jsonc
//
// Prints the version's commit SHA alone on stdout, for the smoke check, and why it allows the
// rollback on stderr. Exits 1 naming what it refused, and 2 when it was called wrong. The checkout
// needs the history that holds the version's commit: actions/checkout with `fetch-depth: 0`.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { command, messageOf } from './lib/cli.mjs'
import { parseJsonc } from './lib/jsonc.mjs'

const COMMIT_SHA = /^[0-9a-f]{40}$/

const { options, stop } = command('check-rollback-target')
const values = options(
  {
    'version-id': { type: 'string' },
    'version-file': { type: 'string' },
    config: { type: 'string' },
  },
  ['version-id', 'version-file', 'config'],
)
const versionId = values['version-id']
const configPath = values.config

let version
try {
  version = JSON.parse(readFileSync(values['version-file'], 'utf8'))
} catch (error) {
  stop(2, `${values['version-file']} holds no version: ${messageOf(error)}`)
}
if (version?.id !== versionId) {
  stop(2, `${values['version-file']} describes version ${version?.id}, not ${versionId}.`)
}

// The version's tag, which wrangler shows as `Tag` in `wrangler versions list`.
const commit = version.annotations?.['workers/tag']
if (typeof commit !== 'string' || !COMMIT_SHA.test(commit)) {
  stop(
    1,
    `version ${versionId} carries no commit SHA as its tag (${JSON.stringify(commit ?? null)}), so nothing shows which Durable Object migrations it was deployed with. Roll back only to a version a release deployed: \`wrangler versions list\` shows each version's tag.`,
  )
}

const known = git('cat-file', '-e', `${commit}^{commit}`)
if (known.status !== 0)
  stop(1, `version ${versionId} names commit ${commit}, which git does not know.`)

let currentText
try {
  currentText = readFileSync(configPath, 'utf8')
} catch (error) {
  stop(2, `${configPath} cannot be read: ${messageOf(error)}`)
}
const current = readConfig(currentText, configPath)
const atCommit = git('show', `${commit}:./${fromCurrentDirectory(configPath)}`)
if (atCommit.status !== 0) {
  stop(1, `commit ${commit}, which version ${versionId} runs, has no ${configPath}.`)
}
const target = readConfig(atCommit.stdout, `${configPath} at ${commit}`)

const newest = current.migrations?.at(-1)?.tag
if (newest !== undefined && !(target.migrations ?? []).some(({ tag }) => tag === newest)) {
  const targetNewest = target.migrations?.at(-1)?.tag
  stop(
    1,
    `version ${versionId} runs commit ${commit}, which predates Durable Object migration ${newest}: its newest migration is ${targetNewest ?? 'none'}. Cloudflare cannot roll back across a migration, so fix forward with a new release.`,
  )
}

console.error(
  newest === undefined
    ? `${configPath} holds no Durable Object migration, so version ${versionId} may be rolled back to.`
    : `version ${versionId} runs commit ${commit}, deployed with Durable Object migration ${newest}.`,
)
console.log(commit)

/**
 * The Worker's configuration. Durable Object classes declared through `exports` carry no tag,
 * so this check cannot tell which lifecycle changes a version was deployed with, and refuses.
 */
function readConfig(text, name) {
  let config
  try {
    config = parseJsonc(text)
  } catch (error) {
    stop(2, `${name} is not JSONC: ${messageOf(error)}`)
  }
  const exported = Object.values(config.exports ?? {}).some(
    (entry) => entry?.type === 'durable-object',
  )
  if (exported) {
    stop(
      1,
      `${name} declares Durable Object classes through exports, which this check cannot read. Teach scripts/check-rollback-target.mjs the exports field before rolling back.`,
    )
  }
  return config
}

/** The path from the current directory, which is how `git show <commit>:./<path>` reads it. */
function fromCurrentDirectory(path) {
  return relative(process.cwd(), resolve(path))
}

function git(...args) {
  return spawnSync('git', args, { encoding: 'utf8' })
}
