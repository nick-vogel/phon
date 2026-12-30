import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repoRoot = process.cwd()
const biomeBin = path.join(repoRoot, 'node_modules', '.bin', 'biome')
const scratchTree = execFileSync('node', ['scripts/scratch-tree.mjs'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).trim()
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-213-empty-root-'))

try {
  const pickerFile = path.join(scratchTree, 'apps', 'app', 'src', 'gif-picker.tsx')
  const originalPicker = fs.readFileSync(pickerFile, 'utf8')

  const cases = [
    {
      name: 'export {} from root',
      append: "\nexport {} from 'lucide-react-native'\n",
      bundleCheck: true,
    },
    {
      name: 'import {} from root',
      append: "\nimport {} from 'lucide-react-native'\n",
      bundleCheck: false,
    },
  ]

  let failures = 0
  for (const item of cases) {
    fs.writeFileSync(pickerFile, `${originalPicker}${item.append}`)
    const lint = spawnSync(biomeBin, ['check', pickerFile], {
      cwd: scratchTree,
      encoding: 'utf8',
    })
    const typecheck = spawnSync('pnpm', ['--filter', '@phon/app', 'typecheck'], {
      cwd: scratchTree,
      encoding: 'utf8',
    })

    let lucideModules = 'skipped'
    if (item.bundleCheck) {
      const platformOut = path.join(outDir, 'export-empty')
      fs.mkdirSync(platformOut, { recursive: true })
      spawnSync(
        'pnpm',
        [
          'exec',
          'expo',
          'export',
          '--platform',
          'ios',
          '--no-bytecode',
          '--source-maps',
          '--clear',
          '--output-dir',
          platformOut,
        ],
        {
          cwd: path.join(scratchTree, 'apps', 'app'),
          env: {
            ...process.env,
            EXPO_ROUTER_APP_ROOT: path.join(scratchTree, 'apps', 'app', 'app'),
          },
          encoding: 'utf8',
        },
      )
      const iosDir = path.join(platformOut, '_expo', 'static', 'js', 'ios')
      const mapName = fs.readdirSync(iosDir).find((f) => f.endsWith('.map'))
      const map = JSON.parse(fs.readFileSync(path.join(iosDir, mapName), 'utf8'))
      lucideModules = String(
        new Set(
          map.sections
            .flatMap((section) => section.map?.sources ?? [])
            .filter((source) => source.includes('lucide-react-native')),
        ).size,
      )
    }

    const restricted = (lint.stdout + lint.stderr).includes('noRestrictedImports')
    console.log(
      `${item.name}: biome=${lint.status} noRestrictedImports=${restricted} tsc=${typecheck.status} ios_lucide_modules=${lucideModules}`,
    )
    if (lint.status === 0) failures++
  }

  if (failures > 0) {
    console.error(`FAIL: ${failures} empty root form(s) passed biome check`)
    process.exitCode = 1
  }
} finally {
  fs.rmSync(scratchTree, { recursive: true, force: true })
  fs.rmSync(outDir, { recursive: true, force: true })
}
