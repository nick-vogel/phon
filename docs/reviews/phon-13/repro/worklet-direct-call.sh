#!/bin/sh
# pre-PR review 2, finding 1: the worklet test stays green when a gesture worklet calls a JS
# function directly, which throws on the UI thread. Exit 0 means the gap is still there; after
# the fix this run must fail on the double tap's onBegin.
set -eu
ROOT=$(git rev-parse --show-toplevel)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
PKG=$(cd "$ROOT/apps/app/node_modules/@kesha-antonov/react-native-chat" && pwd -P)
cp -R "$PKG/." "$TMP/pkg"
sed -i.bak 's/runOnJS(measureBubble)();/measureBubble();/' "$TMP/pkg/lib/Bubble/PressableBubbleRow.js"
grep -c 'measureBubble();' "$TMP/pkg/lib/Bubble/PressableBubbleRow.js"
sed -e "s#join(import.meta.dirname, '..')#'$ROOT/apps/app'#" \
  -e "s#^const chatRoot = .*#const chatRoot = '$TMP/pkg'#" \
  "$ROOT/apps/app/test/chat-patch-worklets.test.ts" > "$TMP/worklet-direct-call.test.ts"
cd "$ROOT/apps/app"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "$TMP/worklet-direct-call.test.ts"
