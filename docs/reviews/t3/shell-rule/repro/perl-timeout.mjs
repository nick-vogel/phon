import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const rulePath = '.claude/rules/shell.md'
const rule = readFileSync(rulePath, 'utf8')
const match = rule.match(/`perl -e '([^']+)' \d+ <command>`/)
if (!match) {
  console.error(`FAIL: no perl timeout one-liner found in ${rulePath}`)
  process.exit(1)
}

const expr = match[1]
const failures = []

const started = Date.now()
const childRun = spawnSync('perl', ['-e', expr, '1', 'sh', '-c', 'sleep 4; echo done'], {
  encoding: 'utf8',
})
const elapsedMs = Date.now() - started
if (elapsedMs >= 2500 || childRun.status === 0) {
  failures.push(
    `child-process timeout: elapsed=${elapsedMs}ms status=${childRun.status} (expected <2500ms and non-zero)`,
  )
}

const missingRun = spawnSync('perl', ['-e', expr, '2', '/nonexistent-command-for-repro'], {
  encoding: 'utf8',
})
if (missingRun.status === 0 || missingRun.stderr.trim().length === 0) {
  failures.push(
    `missing command: status=${missingRun.status} stderr=${JSON.stringify(missingRun.stderr)} (expected non-zero and stderr message)`,
  )
}

const exitCodeRun = spawnSync('perl', ['-e', expr, '5', 'sh', '-c', 'exit 7'], {
  encoding: 'utf8',
})
if (exitCodeRun.status !== 7) {
  failures.push(`exit code forwarding: status=${exitCodeRun.status} (expected 7)`)
}

const okRun = spawnSync('perl', ['-e', expr, '5', 'echo', 'ok'], {
  encoding: 'utf8',
})
if (okRun.status !== 0 || okRun.stdout.trim() !== 'ok') {
  failures.push(
    `normal command: status=${okRun.status} stdout=${JSON.stringify(okRun.stdout)} (expected 0 and "ok")`,
  )
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`)
  process.exit(1)
}

console.log(`PASS: child-process timeout ended in ${elapsedMs}ms, missing command failed loudly`)
