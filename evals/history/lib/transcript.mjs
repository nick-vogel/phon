// Reads what a headless Claude Code session did from its `--output-format stream-json` lines.

/** The text of a tool result, which the stream writes as a string or as a list of text blocks. */
function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((block) => block.text ?? '').join('')
}

/**
 * The session's tool calls in order, each with its result, its last answer, and its totals. A line
 * that is not JSON is skipped, since a killed session can end in half a line.
 */
export function readTranscript(stream) {
  const calls = []
  const byId = new Map()
  const messages = new Set()
  let init
  let result
  for (const line of stream.split('\n')) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === 'system' && event.subtype === 'init') init ??= event
    if (event.type === 'result') result = event
    if (event.type === 'assistant') messages.add(event.message.id)
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block.type === 'tool_use') {
        const call = { tool: block.name, input: block.input, output: '', isError: false }
        calls.push(call)
        byId.set(block.id, call)
      } else if (block.type === 'tool_result') {
        const call = byId.get(block.tool_use_id)
        if (!call) continue
        call.output = textOf(block.content)
        call.isError = block.is_error === true
      }
    }
  }
  return {
    init,
    calls,
    shell: calls.filter(({ tool }) => tool === 'Bash'),
    answer: result?.result ?? '',
    ended: result?.is_error ? `an error: ${result.result}` : (result?.subtype ?? 'no result'),
    usage: {
      turns: messages.size,
      toolCalls: calls.length,
      inputTokens: result?.usage?.input_tokens ?? 0,
      cacheReadTokens: result?.usage?.cache_read_input_tokens ?? 0,
      cacheWriteTokens: result?.usage?.cache_creation_input_tokens ?? 0,
      outputTokens: result?.usage?.output_tokens ?? 0,
      listPriceUsd: result?.total_cost_usd ?? 0,
    },
  }
}
