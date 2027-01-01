import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const { endWorkIn } = await import(resolve('evals/history/lib/run.mjs'))
const dir = mkdtempSync(join(tmpdir(), 'grader-handoff-'))
const tree = join(dir, 'tree')
mkdirSync(tree)
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const child =
  "require('node:fs').writeFileSync('../child', String(process.pid)); setTimeout(() => {}, 15000)"
const parent = spawn(
  process.execPath,
  [
    '-e',
    `
  process.on('SIGUSR2', () => {
    require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], {
      stdio: 'ignore', detached: true,
    }).unref()
    process.exit()
  })
  console.log('ready')
  setTimeout(() => {}, 15000)
`,
  ],
  { cwd: tree, env: { PATH: process.env.PATH } },
)
let pid
try {
  await once(parent.stdout, 'data')
  writeFileSync(
    join(dir, 'lsof'),
    `#!/bin/sh
if [ ! -e "$HANDOFF/child" ]; then
  kill -USR2 ${parent.pid} || exit 1
  for i in $(/usr/bin/jot 100); do
    [ -s "$HANDOFF/child" ] && break
    sleep 0.02
  done
fi
exec /usr/sbin/lsof "$@"
`,
    { mode: 0o755 },
  )
  process.env.PATH = `${dir}:${process.env.PATH}`
  process.env.HANDOFF = dir
  await endWorkIn([tree])
  assert.ok(existsSync(join(dir, 'child')))
  pid = Number(readFileSync(join(dir, 'child'), 'utf8'))
  assert.ok(pid > 1)
  for (let i = 0; i < 50 && alive(pid); i++) await delay(20)
  assert.equal(alive(pid), false, 'grader child survived cleanup in the run folder')
} finally {
  if (pid > 1 && alive(pid)) process.kill(pid, 'SIGKILL')
  if (parent.exitCode === null) parent.kill('SIGKILL')
  rmSync(dir, { recursive: true, force: true })
}
