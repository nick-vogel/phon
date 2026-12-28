import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { store } from '../src/store.ts'

describe('a module-level store', () => {
  it('has the new value by the time a listener hears of it', () => {
    const count = store(0)
    const heard: number[] = []
    count.subscribe(() => heard.push(count.get()))

    count.set(1)
    count.set(2)

    assert.deepEqual(heard, [1, 2])
  })

  it('tells an unsubscribed listener nothing, and still tells the others', () => {
    const count = store(0)
    const heard: string[] = []
    const unsubscribe = count.subscribe(() => heard.push('left'))
    count.subscribe(() => heard.push('stayed'))

    unsubscribe()
    count.set(1)

    assert.deepEqual(heard, ['stayed'])
  })

  it('tells its listeners of every set, one that keeps the same value included', () => {
    const count = store(0)
    let calls = 0
    count.subscribe(() => {
      calls += 1
    })

    count.set(0)
    count.set(0)

    assert.equal(calls, 2)
  })
})
