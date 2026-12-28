// What React Native's types leave out of what the app's `fetch` answers and its engine provides:
// Expo's `fetch` is the global one, its body is a stream of bytes, and Hermes has `TextDecoder`.
interface StreamedResponse {
  body?: { getReader(): BodyReader } | null
}

interface BodyReader {
  read(): Promise<{ done: false; value: Uint8Array } | { done: true }>
  cancel(): Promise<void>
}

declare const TextDecoder: new () => {
  decode(part?: Uint8Array, options?: { stream: boolean }): string
}

/**
 * A response's JSON, calling `arrived` for each part of the body as it comes in. An abort ends the
 * read, also where the platform would leave the body open. A response with no stream is read whole.
 */
export async function jsonInParts<T>(
  response: Response,
  signal: AbortSignal,
  arrived: () => void,
): Promise<T> {
  const { body } = response as StreamedResponse
  if (!body) return (await response.json()) as T
  const reader = body.getReader()
  const drop = () => void reader.cancel().catch(() => {})
  if (signal.aborted) drop()
  signal.addEventListener('abort', drop)
  try {
    const decoder = new TextDecoder()
    let text = ''
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (part.value.length > 0) arrived()
      // A character may be split between two parts, so the decoder keeps the rest of it.
      text += decoder.decode(part.value, { stream: true })
    }
    return JSON.parse(text + decoder.decode()) as T
  } finally {
    signal.removeEventListener('abort', drop)
  }
}
