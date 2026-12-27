import { beforeAll, describe, expect, it } from 'vitest'

describe('CI hookTimeout stays 10s while testTimeout is 30s', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10_500))
  })

  it('runs after a 10.5 s hook stall under CI=true', () => {
    expect(true).toBe(true)
  })
})
