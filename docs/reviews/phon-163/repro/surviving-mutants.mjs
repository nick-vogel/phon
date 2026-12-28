// Runs an app unit test with one line of source changed in memory, and fails when the test still
// passes. Run from the repo root: node docs/reviews/phon-163/repro/surviving-mutants.mjs
import { spawnSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const MUTANTS = [
  {
    finding: 1,
    name: 'the luminance exponent is 3.4, not 2.4',
    test: 'test/theme.test.ts',
    file: '/test/theme.test.ts',
    from: '** 2.4',
    to: '** 3.4',
  },
  {
    finding: 1,
    name: 'the text limit is 3, not 4.5',
    test: 'test/theme.test.ts',
    file: '/test/theme.test.ts',
    from: 'TEXT_CONTRAST = 4.5',
    to: 'TEXT_CONTRAST = 3',
  },
  {
    finding: 2,
    name: 'a message frame settles nothing',
    test: 'test/pending-sends.test.ts',
    file: '/src/pending-sends.ts',
    from: "(frame.type === 'message' || frame.type === 'updated')",
    to: "frame.type === 'updated'",
  },
]

const chosen = process.env.MUTANT
if (chosen !== undefined) {
  const { file, from, to } = MUTANTS[Number(chosen)]
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context)
      if (!url.endsWith(`/apps/app${file}`)) return loaded
      const source = String(loaded.source)
      if (!source.includes(from)) {
        console.error(`${file} no longer holds: ${from}`)
        process.exit(2)
      }
      return { ...loaded, source: source.replace(from, to) }
    },
  })
} else {
  const run = (test, env) =>
    spawnSync(process.execPath, ['--import', import.meta.url, test], {
      cwd: fileURLToPath(new URL('../../../../apps/app/', import.meta.url)),
      env: { ...process.env, ...env },
      encoding: 'utf8',
    })
  let survived = 0
  for (const [index, mutant] of MUTANTS.entries()) {
    const { status, stdout, stderr } = run(mutant.test, { MUTANT: String(index) })
    if (status !== 0 && status !== 1) throw new Error(`The run broke: ${stdout}${stderr}`)
    if (status === 0) survived += 1
    console.log(
      `finding ${mutant.finding}: ${mutant.name}: ${status === 0 ? 'NOT CAUGHT' : 'caught'}`,
    )
  }
  process.exit(survived === 0 ? 0 : 1)
}
