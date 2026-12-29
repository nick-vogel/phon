/**
 * The sessions a person signed out of on this phone that are not over yet: the server has not said
 * so, or the phone still has the session stored. They are kept across launches, so a later one can
 * finish them, and a session on this list never signs anyone in again.
 */

/** Where the list is kept: SecureStore, since each entry is a session token. */
export interface SignOutStore {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
}

const STORAGE_KEY = 'phon.unfinished-sign-outs'

export interface UnfinishedSignOuts {
  /** The session tokens on the list. Fails when the store cannot be read. */
  list(): Promise<string[]>
  add(token: string): Promise<void>
  remove(token: string): Promise<void>
}

export function unfinishedSignOuts(store: SignOutStore): UnfinishedSignOuts {
  const list = async (): Promise<string[]> => {
    const kept = await store.getItemAsync(STORAGE_KEY)
    return kept === null ? [] : JSON.parse(kept)
  }
  // One change at a time, in the order they were asked for, so none is written over another.
  let last: Promise<unknown> = Promise.resolve()
  const change = (edit: (tokens: string[]) => string[]): Promise<void> => {
    const changed = last.then(async () => {
      await store.setItemAsync(STORAGE_KEY, JSON.stringify(edit(await list())))
    })
    last = changed.catch(() => {})
    return changed
  }
  return {
    list,
    add: (token) => change((tokens) => [...tokens.filter((kept) => kept !== token), token]),
    remove: (token) => change((tokens) => tokens.filter((kept) => kept !== token)),
  }
}
