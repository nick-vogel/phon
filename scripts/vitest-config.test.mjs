import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runFromRepoRoot } from './lib/repo-root.mjs'

const root = runFromRepoRoot()

/** The `PATH` that the script tests get where a developer runs them with this environment. */
function pathOfTests(env) {
  const config = JSON.stringify(join(root, 'vitest.config.mjs'))
  const code = `const { default: config } = await import(${config}); console.log(config.test.env.PATH)`
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env,
    encoding: 'utf8',
  })
  expect(result.stderr).toBe('')
  return result.stdout.trim()
}

const gitVersion = (env) => spawnSync('git', ['--version'], { env, encoding: 'utf8' }).stdout

describe('the PATH of the script tests', () => {
  it('leads to the git that the developer has', () => {
    const PATH = '/usr/bin:/bin'

    expect(gitVersion({ PATH })).toMatch(/^git version/)
    expect(gitVersion({ PATH: pathOfTests({ PATH }) })).toBe(gitVersion({ PATH }))
  })

  // Git takes its helpers from there, and the folder can belong to another git, or hold a `node`.
  it('is the one they have where they name a folder for the helpers of git', () => {
    const PATH = '/usr/bin:/bin'

    expect(pathOfTests({ PATH, GIT_EXEC_PATH: '/elsewhere/git-core' })).toBe(PATH)
  })

  it('is the one they have where there is no git, so a test that needs none still runs', () => {
    expect(pathOfTests({ PATH: '/nowhere' })).toBe('/nowhere')
  })
})
