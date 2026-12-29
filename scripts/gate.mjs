// `pnpm gate`: every check a commit needs, at the same time. It takes as long as the slowest one.
//
// These are the checks CI runs (`.github/workflows/ci.yml`), and the privacy check on the tree and on
// the commits that are not on `origin/main` yet. `pnpm build` is not one of them. Two gates on one
// machine take turns, so worktrees do not slow each other's tests down.
import { messageOf } from './lib/cli.mjs'
import { CHECKS, runChecks, stopAll, takeTurn } from './lib/gate.mjs'
import { runFromRepoRoot } from './lib/repo-root.mjs'

/** Any free port does, as long as every checkout names the same one. */
const TURN_PORT = 47653

runFromRepoRoot()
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
  const print = (line) => console.log(line)
  endTurn = await takeTurn(TURN_PORT, { print })
  const failed = await runChecks(CHECKS, { print, running })
  process.exitCode = failed.length === 0 ? 0 : 1
} catch (error) {
  console.error(`gate: ${messageOf(error)}`)
  process.exitCode = 1
  stopAll(running)
} finally {
  await endTurn?.()
}
