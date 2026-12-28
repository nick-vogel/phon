import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

/**
 * Answers a `tempDir(prefix)` that makes a temporary folder, removed after the test. Each test file
 * calls this itself: the vitest config sets `isolate: false`, so an afterEach registered at import
 * would run for the first file only.
 */
export function useTempDirs() {
  const dirs = []
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop(), { recursive: true, force: true })
  })
  return (prefix) => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }
}
