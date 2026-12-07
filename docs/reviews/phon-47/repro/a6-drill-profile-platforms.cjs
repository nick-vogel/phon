/**
 * Resolves each build profile of `apps/app/eas.json` for each platform with the EAS CLI's own
 * reader (`@expo/eas-json`, from the installed `eas`), and fails when a build that is not for the
 * iOS Simulator carries the crash drill.
 *
 * Run from the repository root: node docs/reviews/phon-47/repro/a6-drill-profile-platforms.cjs
 */
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const eas = path.resolve(fs.realpathSync(execSync('which eas').toString().trim()), '../..')
const { EasJsonAccessor, EasJsonUtils } = require(path.join(eas, 'node_modules/@expo/eas-json'))
const app = path.resolve(__dirname, '../../../../apps/app')

;(async () => {
  const accessor = EasJsonAccessor.fromProjectPath(app)
  const wrong = []
  for (const profile of await EasJsonUtils.getBuildProfileNamesAsync(accessor)) {
    for (const platform of ['ios', 'android']) {
      const build = await EasJsonUtils.getBuildProfileAsync(accessor, platform, profile)
      const drill = build.env?.EXPO_PUBLIC_CRASH_DRILL === 'on'
      const simulator = platform === 'ios' && build.simulator === true
      console.log(
        `${profile} ${platform}: drill ${drill ? 'on' : 'off'}, simulator ${simulator}, distribution ${build.distribution}`,
      )
      if (drill && !simulator) wrong.push(`${profile} ${platform}`)
    }
  }
  if (wrong.length > 0) {
    console.error(
      `FAIL: the crash drill is on in a build that is not for the iOS Simulator: ${wrong.join(', ')}`,
    )
    process.exit(1)
  }
  console.log('PASS: only iOS Simulator builds carry the crash drill')
})()
