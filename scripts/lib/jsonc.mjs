// The scripts in `scripts/` run on Node built-ins only, and Node has no JSONC reader, so this one
// reads what `wrangler.jsonc` holds: line and block comments, and trailing commas, as wrangler
// accepts them.

// Each pattern takes a whole string first, so a comment marker or a comma inside one is kept.
const STRING_OR_COMMENT = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*.*?(?:\*\/|$)/gs
const STRING_OR_TRAILING_COMMA = /("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/gs

/** The value a JSONC text holds. Throws a SyntaxError, as JSON.parse does, on anything else. */
export function parseJsonc(text) {
  // Spaces in a comment's place, so the position in a SyntaxError keeps.
  const uncommented = text.replace(
    STRING_OR_COMMENT,
    (match, string) => string ?? match.replace(/[^\n]/g, ' '),
  )
  return JSON.parse(uncommented.replace(STRING_OR_TRAILING_COMMA, '$1'))
}
