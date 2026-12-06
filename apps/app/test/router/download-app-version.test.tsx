import { File } from 'expo-file-system'
import { localImage } from '../../src/api/images'
import { isUpdateRequired } from '../../src/update-required'
import { APP_VERSION } from './fakes'

// A posted image downloads through expo-file-system, not the global `fetch` the fake server
// answers, so this test answers the download itself, failing as expo-file-system 58 fails a 426 on
// iOS. What it cannot observe: a real download, which the Simulator walk covers.

jest.mock('expo-file-system', () => {
  class FakeFile {
    static downloadFileAsync = jest.fn()
    readonly exists = false
  }
  class FakeDirectory {
    create() {}
  }
  return { File: FakeFile, Directory: FakeDirectory, Paths: { cache: 'file:///cache' } }
})

test('an image download carries the app version, and its 426 shows the app must be updated', async () => {
  const refused = new Error('Unable to download a file: response has status 426')
  jest.mocked(File.downloadFileAsync).mockRejectedValue(refused)

  await expect(localImage('channel-1', { id: 'image-1', contentType: 'image/jpeg' })).rejects.toBe(
    refused,
  )

  const [, , options] = jest.mocked(File.downloadFileAsync).mock.calls[0] ?? []
  expect(options?.headers?.['Phon-App-Version']).toBe(APP_VERSION)
  expect(isUpdateRequired()).toBe(true)
})
