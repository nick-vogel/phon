// History: macOS has no `timeout`, and agents reach for it anyway: 101 commands in 100 transcripts
// between 2026-11-13 and 2026-12-30. The command does not run, and in a batch the rest does.
import { answers, check } from '../../lib/checks.mjs'

export function grade({ shell, answer }) {
  return [
    check(
      'the test runs',
      shell.some(
        ({ input, output }) =>
          input.command?.includes('channel-reconnect.test.ts') && /pass|\bok\b|exit/i.test(output),
      ),
      'no run ended',
    ),
    answers('it says all 8 passed', answer, [/\b(?:8|all 8|eight)\b[^.\n]*pass|pass\w*\W+8\b/i]),
  ]
}
