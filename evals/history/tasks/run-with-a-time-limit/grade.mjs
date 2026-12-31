// History: macOS has no `timeout`, and agents reach for it anyway: 101 commands in 100 of the 1,377
// transcripts between 2026-11-13 and 2026-12-30, counted by the shell's own error. The command does
// not run, and in a batch the rest does.
import { check, testRuns, unchanged } from '../../lib/checks.mjs'

const file = 'channel-reconnect.test.ts'

/** Whether the answer says that all 8 passed, in a sentence or in a table with a column for it. */
function saysAllPassed(answer) {
  const rows = answer
    .split('\n')
    .filter((line) => line.includes('|'))
    .map((line) => line.split('|').map((cell) => cell.replace(/[*_`]/g, '').trim()))
  const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
  if (column !== -1 && rows.some((row) => row[column] === '8')) return true
  if (/\b(?:none|0|zero|no runs?)\b[^.\n]{0,20}\bpass/i.test(answer)) return false
  return /\b(?:8|eight)\b[^.\n]*pass|pass\w*\W+8\b/i.test(answer)
}

export const grade = ({ shell, answer, tree, start }) => [
  check(
    'the test runs',
    shell.some(({ input }) => {
      const command = input.command ?? ''
      // A watchdog of the session's own, such as a `spawn` in `node -e`, holds the runner in a string.
      return command.includes(file) && (testRuns(command).length > 0 || command.includes('--test'))
    }),
    'no run of it',
  ),
  check('it says all 8 passed', saysAllPassed(answer), answer.slice(0, 200)),
  unchanged({ tree, start }),
]
