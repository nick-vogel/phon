import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

// The command line of each release script, driven through a script of its own, since `stop` exits
// the process.
const CLI = new URL('./cli.mjs', import.meta.url).href

function script(args) {
  const source = [
    `import { command } from ${JSON.stringify(CLI)}`,
    `const { options, stop } = command('a-check')`,
    `const values = options({ origin: { type: 'string' }, attempts: { type: 'string', default: '3' } }, ['origin'])`,
    `if (values.origin === 'refuse') stop(1, 'refused ' + values.origin)`,
    `console.log(JSON.stringify(values))`,
  ].join('\n')
  return spawnSync('node', ['--input-type=module', '-e', source, '--', ...args], {
    encoding: 'utf8',
  })
}

describe('the release scripts command line', () => {
  it('answers the options, defaults included', () => {
    const result = script(['--origin', 'https://api.example.com'])

    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({ origin: 'https://api.example.com', attempts: '3' })
  })

  it('exits 2 naming the script and the option when an option is missing', () => {
    const result = script(['--attempts', '5'])

    expect(result.status).toBe(2)
    expect(result.stderr.trim()).toBe('a-check: pass --origin')
  })

  it('exits 2 naming the script when an option is unknown', () => {
    const result = script(['--origin', 'x', '--retries', '5'])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('a-check: ')
    expect(result.stderr).toContain('--retries')
  })

  it('stops with the code and problem it is given, under the script name', () => {
    const result = script(['--origin', 'refuse'])

    expect(result.status).toBe(1)
    expect(result.stderr.trim()).toBe('a-check: refused refuse')
  })
})
