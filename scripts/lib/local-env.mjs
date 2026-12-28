// The local environment, and what it must and must never hold (eng-pipeline#54).
// Riverbed's and a church website's `scripts/lib/local-env.mjs` are its
// twins, so a fix belongs in all three.
//
// The values come from this project's `local.env` in the private secrets repo,
// encrypted with SOPS to the `dev` key and the recovery key, or from the root
// `.env` in a clone with no secrets repo. `scripts/with-env.mjs` delivers them to each
// `pnpm` script. The standard is `~/.claude/docs/secrets.md`.
//
// NO PER-LANE NAMES, unlike in the twins. `wrangler dev` keeps each worktree's Durable Object
// state in that worktree's own `apps/server/.wrangler/`, so no value differs per worktree.
//
// `sops exec-env` puts the decrypted values AFTER the inherited environment, so a
// name in the file wins over the same name in `.env` or the shell.
//
// This module is the pure half of `pnpm env:check` (scripts/check-local-env.mjs)
// and of the wrapper's name check. It decides and formats; it never decrypts and
// never prints a value.

const NAME_LINE = /^([A-Za-z_][A-Za-z0-9_]*)=/

/** The names the local env must deliver: each one `.env.example` sets on a line of its own. */
export function expectedNames(exampleText) {
  const names = []
  for (const line of exampleText.split(/\r?\n/)) {
    const match = NAME_LINE.exec(line)
    if (match && !names.includes(match[1])) names.push(match[1])
  }
  return names
}

/**
 * The environment the decrypting child starts from: the caller's, with every
 * expected name removed.
 *
 * Any of those names the child then sees can only have come from the file. That
 * is what makes the audit a statement about the FILE and not about the shell it
 * was run from.
 */
export function scrubbedEnv({ env = process.env, expected }) {
  const drop = new Set(expected)
  return Object.fromEntries(Object.entries(env).filter(([name]) => !drop.has(name)))
}

function isQuoted(value) {
  if (value.length < 2) return false
  const first = value[0]
  return (first === '"' || first === "'") && value.at(-1) === first
}

/**
 * The verdict on what arrived from the file.
 *
 * `missing`: expected names that did not arrive. An empty value counts as
 * present: a clone that has no KLIPY key can still run everything but GIF search.
 * `quoted`: expected names whose whole value is wrapped in matching quotes. SOPS
 * gives quotes no special handling and dotenv stripped them, so a file made from
 * an old `.env` can change a value with nobody seeing it.
 */
export function auditLocalEnv({ expected, env }) {
  const missing = expected.filter((name) => env[name] === undefined)
  const quoted = expected.filter((name) => typeof env[name] === 'string' && isQuoted(env[name]))
  return {
    ok: missing.length === 0 && quoted.length === 0,
    expectedCount: expected.length,
    missing,
    quoted,
  }
}

/** The report, as text. Names only: no value ever reaches this function's output. */
export function formatAudit(audit, source = 'the local env') {
  if (audit.ok) {
    return `PASS: ${source} delivers all ${audit.expectedCount} names from .env.example.`
  }
  const lines = [`FAIL: ${source} is not the local environment this repo expects.`]
  if (audit.missing.length) {
    lines.push('  Missing, named in .env.example (an empty value is fine):')
    for (const name of audit.missing) lines.push(`    ${name}`)
  }
  if (audit.quoted.length) {
    lines.push('  Wrapped in quotes, which SOPS keeps as part of the value:')
    for (const name of audit.quoted) lines.push(`    ${name}`)
  }
  lines.push(
    '  Fix it in your own terminal: sops edit <project>/local.env from the secrets repo root, or edit .env.',
  )
  return lines.join('\n')
}

/**
 * What the decrypting child's run means, from `spawnSync`'s result.
 *
 * `{ verdict }` when the child printed one. Otherwise `{ failure }`, a line that
 * carries the cause (the spawn error's code, or sops's exit status, whose own
 * message is already on stderr). The child's stdout is never echoed: it ran with
 * the decrypted values, so a child that printed something unexpected may have
 * printed one of them.
 */
export function interpretChild(run) {
  if (run.error) {
    return {
      failure: `FAIL: could not run sops (${run.error.code ?? run.error.message}). Is it installed?`,
    }
  }
  if (run.status !== 0) {
    return { failure: `FAIL: sops exec-env exited ${run.status}. Its own message is above.` }
  }
  try {
    return { verdict: JSON.parse(run.stdout) }
  } catch {
    return { failure: 'FAIL: the decrypting child printed something other than its verdict.' }
  }
}
