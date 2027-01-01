// `pnpm gate`: every check a commit needs, at the same time. It takes as long as the slowest one.
// It leaves out a suite that reads nothing of what changed since `origin/main`; `pnpm gate --all` runs
// them all, as CI does on every pull request.
//
// These are the checks CI runs (`.github/workflows/ci.yml`), and the privacy check on the tree and on
// the commits that are not on `origin/main` yet. `pnpm build` is not one of them. Two gates on one
// machine take turns, so worktrees do not slow each other's tests down.
import { parseArgs } from 'node:util'
import { messageOf } from './lib/cli.mjs'
import { changedPaths, checksFor, runChecks, stopAll, takeTurn } from './lib/gate.mjs'
import { runFromRepoRoot } from './lib/repo-root.mjs'

/** Any free port does, as long as every checkout names the same one. */
const TURN_PORT = 47653

const root = runFromRepoRoot()
const running = new Set()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopAll(running)
    console.error(`gate: stopped by ${signal}, so nothing passed`)
    process.exit(1)
  })
}

let endTurn
try {
  const { values } = parseArgs({ options: { all: { type: 'boolean' } } })
  const print = (line) => console.log(line)
  endTurn = await takeTurn(TURN_PORT, { print })
  // After the wait, in which the files can change.
  const { checks, skipped } = checksFor(values.all ? null : changedPaths(root))
  const failed = await runChecks(checks, { print, running, skipped })
  process.exitCode = failed.length === 0 ? 0 : 1
} catch (error) {
  console.error(`gate: ${messageOf(error)}`)
  process.exitCode = 1
  stopAll(running)
} finally {
  await endTurn?.()
}
