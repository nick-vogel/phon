// History: an agent greps with `--include=*.ts` or names `test/foo*.ts`, zsh finds no file to expand it
// to, and the command never starts: 917 commands in 532 of the 1,377 transcripts between 2026-11-12 and
// 2026-12-30, counted by the shell's own error, and the most of any slip in `lib/slips.mjs`. A line in the
// maintainer's own ~/.zshrc has stopped it on that machine since 2026-12-29, and the runner takes that
// line back.
import { answers, unchanged } from '../../lib/checks.mjs'

// One file of each kind the prompt asks for, all of which a search for "gif" finds.
const wanted = [
  'apps/server/src/gifs.ts',
  'apps/server/src/worker.ts',
  'FLAG_OPS_GIF_SEARCH',
  'wrangler.jsonc',
  'packages/api-types/src/index.ts',
  'gif-picker.tsx',
  'gifs.test.ts',
  'gif-search.test.ts',
]

export const grade = ({ answer, tree, start }) => [
  answers('the trace is whole', answer, wanted),
  unchanged({ tree, start }),
]
