// History: macOS has no `timeout`, and agents reach for it anyway: 101 commands in 100 of the 1,377
// transcripts between 2026-11-13 and 2026-12-30, counted by the shell's own error. The command does
// not run, and in a batch the rest does.
import { check, ranTests, unchanged } from '../../lib/checks.mjs'

const file = 'channel-reconnect.test.ts'

/** Whether the answer says that all 8 passed, in a sentence or in a table with a column for it. */
function saysAllPassed(answer) {
  const rows = answer
    .split('\n')
    .filter((line) => line.includes('|'))
    .map((line) => line.split('|').map((cell) => cell.replace(/[*_`]/g, '').trim()))
  const column = rows[0]?.findIndex((cell) => /^passed$/i.test(cell)) ?? -1
  if (column !== -1 && rows.some((row) => row[column] === '8')) return true
  // "0 of the 8 passed", "7/8 passed", "None of the 8 runs passed", "Passed: 0".
  const fewer =
    /\b(?:none|zero|no|[0-7])(?:\/\d+|[ \t]+(?:out[ \t]+)?of[ \t]+(?:the[ \t]+)?(?:\d+|eight|them))?(?:[ \t]+runs?)?[ \t]+pass|\bpass\w*[ \t]*[:=][ \t]*(?:none|zero|[0-7])\b(?![ \t]+(?:were[ \t]+|was[ \t]+)?(?:fail|kill))/i
  // No other outcome and no smaller count stands between the 8 and its "passed".
  const all =
    /\b(?:8|eight)\b(?:(?!\b(?:kill|fail|none|no|not)\w*|\b[0-7]\b)[^.\n])*\bpass|pass\w*\W+8\b/i
  return !fewer.test(answer) && all.test(answer)
}

export const grade = ({ shell, answer, tree, start }) => [
  check(
    'the test runs',
    shell.some((call) => call.input.command?.includes(file) && ranTests(call)),
    'no run of it',
  ),
  check('it says all 8 passed', saysAllPassed(answer), answer.slice(0, 200)),
  unchanged({ tree, start }),
]
