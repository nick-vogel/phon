import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { parseJsonc } from './jsonc.mjs'

describe('parseJsonc', () => {
  it('reads past line and block comments', () => {
    const text = '{\n  // the name\n  "name": /* inline */ "phon-server"\n  /* a\n block */\n}'

    expect(parseJsonc(text)).toEqual({ name: 'phon-server' })
  })

  it('keeps comment markers and escaped quotes inside strings', () => {
    const text = '{ "url": "https://example.com/a/*b*/", "quote": "a \\"// b\\"" }'

    expect(parseJsonc(text)).toEqual({ url: 'https://example.com/a/*b*/', quote: 'a "// b"' })
  })

  it('reads past trailing commas, also before a comment', () => {
    const text = '{ "tags": ["v1", "v2",], "name": "phon", // last\n}'

    expect(parseJsonc(text)).toEqual({ tags: ['v1', 'v2'], name: 'phon' })
  })

  it('keeps a comma inside a string that a bracket follows', () => {
    expect(parseJsonc('{ "pattern": ",]" }')).toEqual({ pattern: ',]' })
  })

  it('throws on text that is not JSON once comments are gone', () => {
    expect(() => parseJsonc('{ name: phon }')).toThrow(SyntaxError)
  })

  it("reads the Worker's own configuration, migrations included", async () => {
    const text = await readFile(
      new URL('../../apps/server/wrangler.jsonc', import.meta.url),
      'utf8',
    )

    const config = parseJsonc(text)

    expect(config.name).toBe('phon-server')
    expect(config.migrations.length).toBeGreaterThan(0)
    for (const { tag } of config.migrations) expect(tag).toMatch(/^v\d+$/)
  })
})
