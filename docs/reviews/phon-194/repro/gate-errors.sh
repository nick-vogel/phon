#!/bin/sh
set -eu
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/scripts"
cp -R scripts/lib "$scratch/scripts/"
sed 's/const TURN_PORT = 47653/const TURN_PORT = 0/' scripts/gate.mjs > "$scratch/scripts/gate.mjs"
grep -q 'const TURN_PORT = 0' "$scratch/scripts/gate.mjs"
node --input-type=module - "$scratch" <<'JS'
import { spawnSync } from 'node:child_process'
const cwd = process.argv[2]
for (const [code, dir] of [['ENOTDIR', cwd], ['ENOENT', cwd + '/missing']]) {
  const result = spawnSync(process.execPath, ['scripts/gate.mjs'], {
    cwd, encoding: 'utf8', env: { ...process.env, TMPDIR: dir, PATH: cwd + '/scripts/gate.mjs' },
    timeout: 10000, killSignal: 'SIGKILL'
  })
  const output = result.stdout + result.stderr
  console.log(code, 'exit', result.status, result.error?.code ?? '', output.trim())
  if (result.status !== 1 || !output.includes(code)) process.exitCode = 1
  if (code === 'ENOTDIR' && (!output.includes('lint') || !output.includes('server'))) process.exitCode = 1
}
JS
