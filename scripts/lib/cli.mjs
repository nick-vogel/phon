// The command line the release and rollback scripts share. Each exits 1 when it refuses, and 2
// when it was called wrong.
import { parseArgs } from 'node:util'

/** The command line of the script named `name`, whose problems print as `<name>: <problem>`. */
export function command(name) {
  function stop(code, problem) {
    console.error(`${name}: ${problem}`)
    process.exit(code)
  }

  /** The values of `spec`'s options, or exit 2 on an unknown option or a missing required one. */
  function options(spec, required) {
    let values
    try {
      ;({ values } = parseArgs({ options: spec }))
    } catch (error) {
      stop(2, messageOf(error))
    }
    for (const option of required) {
      if (!values[option]) stop(2, `pass --${option}`)
    }
    return values
  }

  return { options, stop }
}

/** What a caught value says, whether or not it is an Error. */
export function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
