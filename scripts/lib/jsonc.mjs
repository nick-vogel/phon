// The scripts in `scripts/` run on Node built-ins only, and Node has no JSONC reader, so this one
// reads what `wrangler.jsonc` holds: line and block comments, and trailing commas, as wrangler
// accepts them.

/** The value a JSONC text holds. Throws a SyntaxError, as JSON.parse does, on anything else. */
export function parseJsonc(text) {
  return JSON.parse(withoutTrailingCommas(withoutComments(text)))
}

/** The text with each comment outside a string replaced by spaces, so positions keep. */
function withoutComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (char === '"') {
      const end = stringEnd(text, i)
      out += text.slice(i, end)
      i = end
    } else if (char === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      out += ' '.repeat(stop - i)
      i = stop
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else {
      out += char
      i += 1
    }
  }
  return out
}

/** The text with each comma that only whitespace separates from a closing bracket removed. */
function withoutTrailingCommas(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (char === '"') {
      const end = stringEnd(text, i)
      out += text.slice(i, end)
      i = end
    } else if (char === ',' && /^\s*[\]}]/.test(text.slice(i + 1))) {
      i += 1
    } else {
      out += char
      i += 1
    }
  }
  return out
}

/** The index just past the string that opens at `start`, its escapes included. */
function stringEnd(text, start) {
  let i = start + 1
  while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
  return i + 1
}
