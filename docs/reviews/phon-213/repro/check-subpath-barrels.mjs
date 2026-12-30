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
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phon-213-subpath-'))

try {
  const helperFile = path.join(scratchTree, 'apps', 'app', 'src', 'search-icon.js')
  const pickerFile = path.join(scratchTree, 'apps', 'app', 'src', 'gif-picker.tsx')
  const originalPicker = fs.readFileSync(pickerFile, 'utf8')
  const swappedPicker = originalPicker
    .replace("import Search from 'lucide-react-native/icons/search'\n", '')
    .replace(
      "import { appendPage, GIF_SEARCH_PLACEHOLDER } from './gif-search'",
      "import { appendPage, GIF_SEARCH_PLACEHOLDER } from './gif-search'\nimport Search from './search-icon'",
    )
  fs.writeFileSync(pickerFile, swappedPicker)

  const cases = [
    {
      name: 'lucide-react-native/icons/index',
      code: "import { Search } from 'lucide-react-native/icons/index'\nexport default Search\n",
      checkJest: true,
    },
    {
      name: 'lucide-react-native/dist/esm/lucide-react-native.mjs',
      code: "import { Search } from 'lucide-react-native/dist/esm/lucide-react-native.mjs'\nexport default Search\n",
      checkJest: false,
    },
  ]

  let failures = 0
  for (const item of cases) {
    fs.writeFileSync(helperFile, item.code)
    const lint = spawnSync(biomeBin, ['check', helperFile], {
      cwd: scratchTree,
      encoding: 'utf8',
    })
    const typecheck = spawnSync('pnpm', ['--filter', '@phon/app', 'typecheck'], {
      cwd: scratchTree,
      encoding: 'utf8',
    })
    const platformOut = path.join(outDir, item.name.replaceAll('/', '_'))
    fs.mkdirSync(platformOut, { recursive: true })
    const bundle = spawnSync(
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
        env: { ...process.env, EXPO_ROUTER_APP_ROOT: path.join(scratchTree, 'apps', 'app', 'app') },
        encoding: 'utf8',
      },
    )
    const iosDir = path.join(platformOut, '_expo', 'static', 'js', 'ios')
    const mapName = fs.readdirSync(iosDir).find((f) => f.endsWith('.map'))
    const map = JSON.parse(fs.readFileSync(path.join(iosDir, mapName), 'utf8'))
    const lucideModules = new Set(
      map.sections
        .flatMap((section) => section.map?.sources ?? [])
        .filter((source) => source.includes('lucide-react-native')),
    ).size

    let jestStatus = 'skipped'
    if (item.checkJest) {
      const jest = spawnSync('pnpm', ['exec', 'jest', 'test/router/channel-composer.test.tsx'], {
        cwd: path.join(scratchTree, 'apps', 'app'),
        encoding: 'utf8',
      })
      jestStatus = jest.status === 0 ? 'passed' : `failed(${jest.status})`
    }

    console.log(
      `${item.name}: biome=${lint.status} tsc=${typecheck.status} expo=${bundle.status} jest=${jestStatus} ios_lucide_modules=${lucideModules}`,
    )
    if (lint.status === 0) failures++
  }

  if (failures > 0) {
    console.error(`FAIL: ${failures} barrel subpath(s) passed biome check`)
    process.exitCode = 1
  }
} finally {
  fs.rmSync(scratchTree, { recursive: true, force: true })
  fs.rmSync(outDir, { recursive: true, force: true })
}
