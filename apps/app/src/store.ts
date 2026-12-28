import { useSyncExternalStore } from 'react'

/** A value kept at module level, outside any screen, with the listeners that follow it. */
export interface Store<T> {
  get: () => T
  /** Keeps `next`, then calls every listener, whether or not the value differs. */
  set: (next: T) => void
  /** Calls `listener` on every set. Returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void
}

/** A store that starts at `initial`. When a set is worth making is the caller's own rule. */
export function store<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next) => {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The store's value, re-rendering when it changes. */
export function useStore<T>({ subscribe, get }: Store<T>): T {
  return useSyncExternalStore(subscribe, get)
}
