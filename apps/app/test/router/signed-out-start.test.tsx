import { SESSION_STORAGE_KEY } from '../../src/api/session'
import { secureStoreReads } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.
// Kept in its own file so `session.ts` starts unread (`loaded: false`) and exercises the cold-start
// SecureStore read regardless of test order.

// A signed-out start at `/`, the channel list, which the layout guards (phon#3).
// The launch reads the session, the urgent setup answer and the appearance once each (phon#161).
// The list of sign-outs to finish is read twice: beside the session, and to finish them.
test('a signed-out cold start opens the sign-in screen, with each stored value read once', async () => {
  await startApp()

  expect(await findSignInButton()).toBeOnTheScreen()
  expect([...secureStoreReads].sort()).toEqual(
    [
      SESSION_STORAGE_KEY,
      'phon.unfinished-sign-outs',
      'phon.unfinished-sign-outs',
      'phon.urgent-setup-seen',
      'phon.appearance',
    ].sort(),
  )
})
