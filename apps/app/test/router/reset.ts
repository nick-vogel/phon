import { cleanup } from '@testing-library/react-native'
import { clearSession } from '../../src/api/session'
import { clearSyncAccountConnected } from '../../src/sync-account-connected'
import { resetFakes } from './fakes'

/**
 * Unmounts any rendered tree and clears router fakes, the session, and the sync-connected notice
 * after each test so related router flows can share one Jest file without booting a new Jest VM
 * per test. `client.ts` (`me` cache), `oversight-notice.ts` and `early-channels.ts` all subscribe to
 * `session.ts`, so `clearSession()` clears them without eagerly importing `expo-file-system` or
 * `expo/fetch`.
 * One-way process latches (`update-required.ts`) and unread cold-start tests (`signed-out-start.test.tsx`)
 * keep their own files or use `jest.isolateModules`.
 */
afterEach(async () => {
  await cleanup()
  resetFakes()
  await clearSession()
  clearSyncAccountConnected()
})
