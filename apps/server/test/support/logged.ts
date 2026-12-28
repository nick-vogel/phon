import { vi } from 'vitest'

/** Runs `work` with `console.error` quiet, and answers every line it logged. */
export async function loggedWhile(work: () => Promise<unknown>): Promise<string[]> {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await work()
    return logged.mock.calls.map((call) => call.map(String).join(' '))
  } finally {
    logged.mockRestore()
  }
}
