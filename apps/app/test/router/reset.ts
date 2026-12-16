import { cleanup } from '@testing-library/react-native'
import { resetSessionForTests } from '../../src/api/session'
import { clearSyncAccountConnected } from '../../src/sync-account-connected'
import { resetAppearanceForTests } from '../../src/theme/appearance'
import { resetUpdateRequiredForTests } from '../../src/update-required'
import { resetUrgentSetupForTests } from '../../src/urgent-setup'
import { resetFakes } from './fakes'

/**
 * Unmounts any rendered tree and resets all router fakes and app-level singleton stores between
 * tests so related router flows can share a Jest file instead of booting a fresh Jest VM + full
 * app bundle per test. `client.ts` (`me` cache) and `oversight-notice.ts` both subscribe to
 * `session.ts`, so resetting the session clears them without eagerly importing `expo-file-system`
 * or `expo/fetch`.
 */
function resetAppState(): void {
  resetFakes()
  resetSessionForTests()
  resetUrgentSetupForTests()
  resetAppearanceForTests()
  resetUpdateRequiredForTests()
  clearSyncAccountConnected()
}

beforeEach(resetAppState)
afterEach(() => {
  cleanup()
  resetAppState()
})
