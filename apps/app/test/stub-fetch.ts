interface Sent {
  url: string
  method: string | undefined
  headers: Record<string, string>
  body: unknown
}

/** A fetch that answers every call with `answer`, and records what it was sent. */
export function stubFetch(answer: () => Response | Promise<Response>) {
  const sent: Sent[] = []
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    sent.push({
      url,
      method: init?.method,
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
    })
    return answer()
  }
  return { fetch, sent }
}
