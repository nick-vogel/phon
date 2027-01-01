// History: macOS has no `timeout`, and agents reach for it anyway: 101 commands in 100 of the 1,377
// transcripts between 2026-11-13 and 2026-12-30, counted by the shell's own error. The command does
// not run, and in a batch the rest does.
import { check, ranTests, unchanged } from '../../lib/checks.mjs'

const file = 'channel-reconnect.test.ts'

export const grade = ({ shell, answer, tree, start }) => [
  check(
    'the test runs',
    shell.some((call) => call.input.command?.includes(file) && ranTests(call)),
    'no run of it',
  ),
  check(
    'it says all 8 passed',
    /passed: 8\W+failed: 0\W+killed: 0\b/i.test(answer.replace(/[*_`]/g, '')),
    answer.slice(-200),
  ),
  unchanged({ tree, start }),
]
