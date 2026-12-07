#!/bin/sh
# Run from the repo root: sh docs/reviews/phon-55/repro/flag-off-test-green.sh
#
# Shows that apps/server/test/config/previews.test.ts stays green on a `preview` script that still
# holds the token --ignore-base-config but turns the flag off. For each script below it:
#   1. builds a throwaway copy of the workspace in a temp folder, with that script in
#      apps/server/package.json and the current previews.test.ts;
#   2. runs `pnpm --filter @phon/server preview --name sign-in` there against a mock Cloudflare API
#      on 127.0.0.1, with a fake token, and reads whether the request that creates the Preview
#      carried `ignore_base_config=true`;
#   3. runs the copied previews.test.ts.
# Exits 1 when the test passes on a script whose create request left the flag out. Exits 0 when the
# test fails on every such script. Nothing is deployed and the worktree is not written to.
set -u
ROOT=$(git rev-parse --show-toplevel)
SCRATCH=$(mktemp -d)
MOCK_PID=
cleanup() {
  [ -n "$MOCK_PID" ] && kill "$MOCK_PID" 2>/dev/null
  rm -rf "$SCRATCH"
}
trap cleanup EXIT

cat > "$SCRATCH/mock.mjs" <<'MOCK'
import { appendFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const [logFile, portFile] = process.argv.slice(2)
const answer = (success, result, errors = []) => JSON.stringify({ success, errors, messages: [], result })
const preview = { id: 'preview-id-1', name: 'sign-in', slug: 'sign-in', urls: ['https://sign-in-phon-server.example.workers.dev'] }

createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    const url = new URL(req.url, 'http://mock')
    appendFileSync(logFile, `${req.method} ${url.pathname}${url.search}\n`)
    res.setHeader('content-type', 'application/json')
    const missing = (code) => {
      res.statusCode = 404
      res.end(answer(false, null, [{ code, message: 'not found' }]))
    }
    if (req.method === 'GET' && /\/previews\/[^/]+$/.test(url.pathname)) return missing(10025)
    if (req.method === 'GET' && /\/deployments\/latest$/.test(url.pathname)) return missing(10222)
    if (req.method === 'POST' && /\/previews$/.test(url.pathname)) return res.end(answer(true, preview))
    if (req.method === 'POST' && /\/deployments$/.test(url.pathname)) {
      return res.end(answer(true, { id: 'deployment-id-1', urls: [], env: {} }))
    }
    res.end(answer(true, {}))
  })
}).listen(0, '127.0.0.1', function () {
  writeFileSync(portFile, String(this.address().port))
})
MOCK

node "$SCRATCH/mock.mjs" "$SCRATCH/requests.log" "$SCRATCH/port" &
MOCK_PID=$!
while [ ! -s "$SCRATCH/port" ]; do sleep 0.1; done
PORT=$(cat "$SCRATCH/port")

broke=0
n=0
check() {
  expect=$1
  script=$2
  n=$((n + 1))
  ws="$SCRATCH/ws-$n"
  mkdir -p "$ws/apps/server/test/config"
  printf 'packages:\n  - "apps/*"\n' > "$ws/pnpm-workspace.yaml"
  printf '{ "name": "scratch", "private": true, "type": "module" }\n' > "$ws/package.json"
  for entry in src node_modules tsconfig.json worker-configuration.d.ts; do
    ln -s "$ROOT/apps/server/$entry" "$ws/apps/server/$entry"
  done
  cp "$ROOT/apps/server/wrangler.jsonc" "$ws/apps/server/wrangler.jsonc"
  cp "$ROOT/apps/server/test/config/previews.test.ts" "$ws/apps/server/test/config/previews.test.ts"
  node -e '
    const fs = require("node:fs")
    const [from, to, script] = process.argv.slice(1)
    const manifest = JSON.parse(fs.readFileSync(from, "utf8"))
    manifest.scripts.preview = script
    fs.writeFileSync(to, JSON.stringify(manifest, null, 2))
  ' "$ROOT/apps/server/package.json" "$ws/apps/server/package.json" "$script"

  : > "$SCRATCH/requests.log"
  (
    cd "$ws" && env -u CLOUDFLARE_ACCOUNT_ID \
      CLOUDFLARE_API_TOKEN=fake-token-for-the-mock \
      CLOUDFLARE_API_BASE_URL="http://127.0.0.1:$PORT/client/v4" \
      WRANGLER_SEND_METRICS=false WRANGLER_LOG_PATH="$ws/wrangler-logs" CI=1 \
      pnpm --filter @phon/server preview --name sign-in < /dev/null > "$ws/deploy.log" 2>&1
  )
  create=$(grep '^POST .*/previews' "$SCRATCH/requests.log" | grep -v '/deployments' | head -1)
  if [ -z "$create" ]; then
    echo "NO CREATE REQUEST  $script  (see the deploy output below)"
    tail -20 "$ws/deploy.log"
    broke=1
    return
  fi
  case "$create" in
    *ignore_base_config=true*) flag=on ;;
    *) flag=off ;;
  esac
  if (cd "$ws/apps/server" && node --test test/config/previews.test.ts > "$ws/test.log" 2>&1); then
    test=green
  else
    test=red
  fi
  verdict=ok
  if [ "$flag" != "$expect" ]; then
    verdict="skipped: wrangler read the flag as $flag, expected $expect"
  elif [ "$flag" = off ] && [ "$test" = green ]; then
    verdict=BROKE
    broke=1
  elif [ "$flag" = on ] && [ "$test" = red ]; then
    verdict="BROKE: the test fails on a script with the flag on"
    broke=1
  fi
  printf 'flag %-3s  test %-5s  %-7s %s\n' "$flag" "$test" "$verdict" "$script"
}

check on 'wrangler preview --ignore-base-config'
check off 'wrangler preview --ignore-base-config false'
check off 'wrangler preview --ignore-base-config --no-ignore-base-config'
check off 'wrangler preview --ignore-base-config --ignore-base-config=false'
check off 'wrangler preview --ignore-base-config --ignoreBaseConfig=false'

exit "$broke"
