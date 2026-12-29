#!/bin/sh
set -eu
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/scripts" "$scratch/.github/workflows"
ln -s "$PWD/node_modules" "$scratch/node_modules"
cp -R scripts/lib "$scratch/scripts/"
cp vitest.config.mjs package.json "$scratch/"
ci=.github/workflows/ci.yml
cp "$ci" "$scratch/$ci"
check() {
  pnpm exec vitest run --root "$scratch" scripts/lib/gate.test.mjs -t 'are all the checks CI runs'
}
check
misses=0
for shape in inline named block; do
  case "$shape" in
    inline) extra='      - run: pnpm build' ;;
    named) extra='      - name: Check the build
        run: pnpm build' ;;
    block) extra='      - run: |
          pnpm build' ;;
  esac
  EXTRA="$extra" awk '{print} /^      - run: pnpm lint$/ {print ENVIRON["EXTRA"]}' "$ci" > "$scratch/$ci"
  grep -q 'pnpm build' "$scratch/$ci"
  if check > "$scratch/result" 2>&1; then
    echo "MISSED $shape"
    misses=$((misses + 1))
  elif grep -q 'pnpm build' "$scratch/result"; then
    echo "caught $shape"
  else
    cat "$scratch/result"
    exit 2
  fi
done
test "$misses" -eq 0
