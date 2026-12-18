/**
 * Resolves `submit.production` from `apps/app/eas.json` for iOS with EAS CLI's own reader
 * (`@expo/eas-json` and `IosSubmitCommand` from the installed `eas`), and drives
 * `resolveSubmissionOptionsAsync` in non-interactive mode (which `eas-cli` turns on whenever
 * `--non-interactive`, `--json`, `CI=true`, or a non-TTY stdin is used).
 *
 * Run from the repository root: node docs/reviews/phon-65/repro/a2-noninteractive-auto-submit.cjs
 */
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const eas = path.resolve(fs.realpathSync(execSync('which eas').toString().trim()), '../..')
const { EasJsonAccessor, EasJsonUtils } = require(path.join(eas, 'node_modules/@expo/eas-json'))
const { getConfig } = require(path.join(eas, 'node_modules/@expo/config'))
const IosSubmitCommand = require(path.join(eas, 'build/submit/ios/IosSubmitCommand')).default

const appDir = path.resolve(__dirname, '../../../../apps/app')
const projectDir = process.env.REPRO_APP_DIR ? path.resolve(process.env.REPRO_APP_DIR) : appDir

;(async () => {
  const accessor = EasJsonAccessor.fromProjectPath(projectDir)
  const iosProfile = await EasJsonUtils.getSubmitProfileAsync(accessor, 'ios', 'production')
  const { exp } = getConfig(appDir, { skipSDKVersionRequirement: true })

  const command = new IosSubmitCommand({
    profile: iosProfile,
    nonInteractive: true,
    autoTestFlightSetup: false,
    projectDir,
    projectId: exp.extra.eas.projectId,
    exp,
  })

  try {
    const options = await command.resolveSubmissionOptionsAsync({
      sourceType: 4,
      id: '00000000-0000-4000-8000-000000000000',
    })
    console.log(
      `PASS: non-interactive iOS auto-submit resolved ascAppIdentifier=${options.ascAppIdentifier}`,
    )
  } catch (error) {
    console.error(`FAIL: non-interactive iOS auto-submit failed: ${error.message}`)
    process.exit(1)
  }
})()
