import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isUpdateRequired,
  reportsUpdateRequired,
  watchForUpdateRequired,
} from '../src/update-required.ts'

// Each message is the native library's own, as `src/update-required.ts` cites them. A test against
// these strings cannot observe a library that changes its wording; the Simulator demo of phon#46
// shows iOS's real refused upgrade.
describe('reading a 426 from a native failure message', () => {
  for (const [source, message] of [
    ['SocketRocket, an iOS socket upgrade', 'Received bad response code from server: 426.'],
    [
      'OkHttp, an Android socket upgrade',
      "Expected HTTP 101 response but was '426 Upgrade Required'",
    ],
    ['expo-file-system, an iOS download', 'Unable to download a file: response has status 426'],
    [
      'expo-file-system, an Android download',
      'Unable to download a file: response has status: 426',
    ],
  ]) {
    it(`reads ${source} as update required`, () => {
      assert.equal(reportsUpdateRequired(message as string), true)
    })
  }

  for (const [source, message] of [
    ['a socket refused with 401', 'Received bad response code from server: 401.'],
    ['a socket that never reached the server', 'The Internet connection appears to be offline.'],
    ['a download refused with 4260', 'Unable to download a file: response has status 4260'],
  ]) {
    it(`does not read ${source} as update required`, () => {
      assert.equal(reportsUpdateRequired(message as string), false)
    })
  }
})

// The update-required state lasts for the rest of the run, so the failures that leave it unset are
// checked first.
describe('a native request watched for a 426', () => {
  it('answers what the request answered', async () => {
    assert.equal(
      await watchForUpdateRequired(Promise.resolve('file:///image.jpg')),
      'file:///image.jpg',
    )
    assert.equal(isUpdateRequired(), false)
  })

  it("fails with the request's own error, and leaves the app as it is, on any other failure", async () => {
    const failure = new Error('Unable to download a file: response has status 404')
    await assert.rejects(
      watchForUpdateRequired(Promise.reject(failure)),
      (error) => error === failure,
    )
    assert.equal(isUpdateRequired(), false)
  })

  it("fails with the request's own error, and requires an update, on a 426", async () => {
    const failure = new Error('Unable to download a file: response has status 426')
    await assert.rejects(
      watchForUpdateRequired(Promise.reject(failure)),
      (error) => error === failure,
    )
    assert.equal(isUpdateRequired(), true)
  })
})
