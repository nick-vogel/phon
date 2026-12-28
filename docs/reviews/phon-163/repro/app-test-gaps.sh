#!/bin/sh
# Pre-PR review 9, findings 1 to 3. Run from the repository root, with dependencies installed.
# Breaks the app in a temporary copy, one place per finding, and exits 1 while a test misses one.
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/apps/app"
cp package.json pnpm-workspace.yaml "$root/"
cp -R packages "$root/"
ln -s "$PWD/node_modules" "$root/node_modules"
(cd apps/app && tar -cf - --exclude ./node_modules --exclude ./.expo --exclude ./dist .) | tar -xf - -C "$root/apps/app"
ln -s "$PWD/apps/app/node_modules" "$root/apps/app/node_modules"
cd "$root/apps/app"

unit() {
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/channel-messages.test.ts > "$root/unit" 2>&1
}
names() {
  pnpm exec jest test/router/sign-in-flows.test.tsx -t 'the churches and the names' > "$root/names" 2>&1
}
# finding, file, sed expression, test
breaks() {
  cp "$2" "$root/kept$1"
  sed "$3" "$root/kept$1" > "$2"
  if cmp -s "$2" "$root/kept$1"; then echo "finding $1: the code to break has moved" >&2; return 2; fi
  if "$4"; then echo "finding $1: MISSED"; touch "$root/missed"; else echo "finding $1: caught"; fi
  cp "$root/kept$1" "$2"
}
control() {
  "$1" || { cat "$root/$1"; echo "$1 fails with nothing broken" >&2; return 2; }
}

(
  control names
  breaks 1 app/email-sign-in.tsx 's/churches\.churches\.map(/churches.churches.slice(0, 1).map(/' names
) &
router=$!
control unit
breaks 2 src/channel-messages.ts 's/!record\.removed\.has(message\.id))/!record.removed.has(message.id) \&\& message.deleted === undefined)/' unit
breaks 3 src/channel-messages.ts 's/if (!loaded) take()/if (!loaded || failing) take()/' unit
wait "$router"
[ ! -e "$root/missed" ]
