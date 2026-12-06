/** The error the crash drill throws, so its report is told apart from a real crash. */
export class CrashDrillError extends Error {
  override name = 'CrashDrillError'
}

/**
 * Whether this build answers the crash drill link, `phon://crash-drill`: only the
 * `preview-simulator` build profile in `eas.json` turns it on, so a pilot or store build ignores
 * the link and no one can crash a member's app with it.
 */
export function crashDrillOn(): boolean {
  return process.env.EXPO_PUBLIC_CRASH_DRILL === 'on'
}

/**
 * Crashes the app on purpose, to prove that a crash reaches GlitchTip with a stack trace that names
 * this line (phon#47). It throws from a timer, outside every caller's `try`, so the error is
 * unhandled and fatal, as a real crash is.
 */
export function crashTheApp(): void {
  setTimeout(() => {
    throw new CrashDrillError('The crash drill crashed the app on purpose')
  }, 0)
}
