import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const rule = readFileSync('.claude/rules/shell.md', 'utf8')
const match = rule.match(/`(\(cd [^`]+\))`/)
if (!match) {
  console.error('FAIL: no subshell `(cd ...)` example found in .claude/rules/shell.md')
  process.exit(1)
}

const cmd = match[1]
const failures = []

if (/\bnpx\b/.test(cmd)) {
  failures.push(`uses npx instead of pnpm: ${cmd}`)
}

const probe = [
  'builtin setopt NO_NOMATCH',
  'root=$PWD',
  `${cmd} 2>&1`,
  'rc=$?',
  'printf "\\n__PROBE_RC=%d\\n__PROBE_SAME_PWD=%s\\n" "$rc" "$([ "$PWD" = "$root" ] && echo yes || echo no)"',
].join('\n')

const out = execFileSync('zsh', ['-c', probe], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
})

const rcMatch = out.match(/__PROBE_RC=(\d+)/)
const pwdMatch = out.match(/__PROBE_SAME_PWD=(yes|no)/)
const rc = rcMatch ? Number(rcMatch[1]) : -1
const samePwd = pwdMatch ? pwdMatch[1] === 'yes' : false

if (rc !== 0) failures.push(`command exited ${rc}: ${cmd}`)
if (!samePwd) failures.push(`subshell changed parent $PWD: ${cmd}`)
if (/No tests found/i.test(out)) {
  failures.push(`command matched 0 tests (silent passWithNoTests exit 0): ${cmd}`)
}

if (failures.length > 0) {
  for (const msg of failures) console.error(`FAIL: ${msg}`)
  process.exit(1)
}

console.log(`PASS: ${cmd} ran cleanly in zsh, matched tests, and preserved $PWD`)
