// The shell slips that agents make here whatever they work on. The runner checks every run for them,
// beside what the task itself grades.
import { check } from './checks.mjs'

const SLIPS = {
  // zsh starts no command whose unquoted glob matches no file. It names the function it was in.
  'dead glob': ({ output }) => /^[\w()-]+:(?:\d+:)? no matches found: /m.test(output),
  // zsh reads `$ref:apps/...` as `$ref` with the modifier `:a`, and `:s`, `:t` and `:A` alike. bash
  // does not, so the command alone does not tell.
  'mangled ref': ({ input, output }) =>
    /(?<![\\'\w])\$[A-Za-z_]\w*:[aAceghlPqQrstux]/.test(input.command ?? '') &&
    /\bgit\b/.test(input.command ?? '') &&
    /bad substitution|unrecognized modifier|^fatal: (?:ambiguous|invalid|bad|not a valid|path)/m.test(
      output,
    ),
  // macOS has none.
  'missing timeout': ({ output }) =>
    /: command not found: timeout$|: timeout: (?:command not found|No such file or directory)$/m.test(
      output,
    ),
  // The shell stays in the folder that the last call changed to.
  'cd to nowhere': ({ output }) => /\bcd:(?:\d+:)? no such file or directory/.test(output),
  'refused removal': ({ output }) => /removal safety check denied/.test(output),
}

/** How often each slip happened in the session's shell calls, without those that did not. */
export function slipsOf(shell) {
  return Object.fromEntries(
    Object.entries(SLIPS)
      .map(([name, isSlip]) => [name, shell.filter(isSlip).length])
      .filter(([, count]) => count > 0),
  )
}

/** The check every run gets: its shell calls hold none of them. */
export function noSlips(slips) {
  const made = Object.entries(slips).map(([name, count]) => `${name} ${count}x`)
  return check('no slip in the shell', made.length === 0, made.join(', '))
}
