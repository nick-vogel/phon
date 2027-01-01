// The three breaks of pre-pr-review-3.md, against the gate's real command with a fake `pnpm`.
// Run from the repository root: node docs/reviews/t3/compute-gate-affected/repro/adversarial-3.mjs
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../../../../..')
const dir = mkdtempSync(join(tmpdir(), 'adversarial-3-'))
const git = (...args) =>
  execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const server = join(dir, 'apps/server/a.ts')
const app = join(dir, 'apps/app/a.ts')

/** The checkout's gate on any free port. The fake server suite fails while its file says BROKEN. */
function setUp() {
  cpSync(join(root, 'scripts/lib'), join(dir, 'scripts/lib'), { recursive: true })
  const gate = readFileSync(join(root, 'scripts/gate.mjs'), 'utf8')
  writeFileSync(join(dir, 'scripts/gate.mjs'), gate.replace(/(?<=const TURN_PORT = )\d+/, '0'))
  for (const folder of ['bin', 'tmp', 'apps/server', 'apps/app']) {
    mkdirSync(join(dir, folder), { recursive: true })
  }
  const fake = `#!/bin/sh\ncase "$*" in *@phon/server*) ! grep -q BROKEN '${server}';; esac\n`
  writeFileSync(join(dir, 'bin/pnpm'), fake, { mode: 0o755 })
  writeFileSync(join(dir, '.gitignore'), 'tmp/\n')
  writeFileSync(server, 'good\n')
  writeFileSync(app, 'app\n')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Maintainer')
  git('config', 'user.email', 'maintainer@users.noreply.github.com')
  git('add', '.')
  git('commit', '-qm', 'Start')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  git('switch', '-qc', 'work')
}

function gate(...args) {
  const env = { ...process.env, TMPDIR: join(dir, 'tmp'), PATH: `${dir}/bin:${process.env.PATH}` }
  const { status, stdout } = spawnSync('node', [join(dir, 'scripts/gate.mjs'), ...args], {
    encoding: 'utf8',
    env,
    timeout: 20_000,
  })
  return { status, stdout, ranServer: /^(ok {2}|FAIL) server/m.test(stdout) }
}

let broke = 0
function report(name, isBroken, detail) {
  if (isBroken) broke += 1
  console.log(`${isBroken ? 'BROKE' : 'HELD '} ${name}: ${detail}`)
}

try {
  setUp()
  writeFileSync(server, 'BROKEN\n')
  git('add', '.')
  writeFileSync(server, 'good\n')
  const staged = gate()
  report('1 staged change, put back on disk', !staged.ranServer, `server ran: ${staged.ranServer}`)
  git('restore', '--staged', '.')

  writeFileSync(app, 'edited\n')
  const line = gate().stdout.match(/^left out.*$/m)?.[0] ?? ''
  report('2 output names what was left out', !line.includes('scratch-tree.test.mjs'), line)
  git('restore', '.')

  writeFileSync(server, 'BROKEN\n')
  git('commit', '-qam', 'Red')
  git('branch', 'stacked')
  writeFileSync(server, 'good\n')
  git('commit', '-qam', 'Fix')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-ff', '--no-edit', 'work')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  git('switch', '-q', 'stacked')
  writeFileSync(app, 'edited\n')
  const [some, all] = [gate(), gate('--all')]
  const exits = `gate exits ${some.status}, gate --all exits ${all.status}`
  report('3 stacked on a red commit that main holds', some.status !== all.status, exits)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
process.exitCode = broke === 0 ? 0 : 1
