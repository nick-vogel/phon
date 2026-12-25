#!/bin/sh
# pre-PR review 3, finding 1: when the keyboard leaves while the reaction bar and menu are open,
# the message moves down and the popup follows it, but the card keeps the distance from the bar
# that the open-time placement chose. Runs the installed placeMenu on an iPhone 18 Pro sized
# screen. Exit 1 and "card covers the message" means the defect is there; after the fix it must
# exit 0 and print "card clear of the message".
set -eu
ROOT=$(git rev-parse --show-toplevel)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
PKG=$(cd "$ROOT/apps/app/node_modules/@kesha-antonov/react-native-chat" && pwd -P)
DIR="$PKG/lib/components/ContextMenu"
grep -E '^export const (ROW_HEIGHT|FINGER_GAP|SIDE_INSET|TOP_INSET|BOTTOM_CLEARANCE|TALL_POPUP|MESSAGE_GAP|BAR_[A-Z_]+|TAIL_[A-Z]+|PANEL_[A-Z_]+|PILL_[XY]) = ' "$DIR/constants.js" | grep -v 'BAR_IN = {' > "$TMP/constants.mjs"
sed "s#from './constants'#from './constants.mjs'#" "$DIR/placement.js" > "$TMP/placement.mjs"
cat > "$TMP/run.mjs" <<'JS'
import { getBarWidth, placeMenu } from './placement.mjs'
const screen = { screenWidth: 402, screenHeight: 874, insets: { top: 62, bottom: 34 } }
const rows = 2
const opened = { pageX: 205, pageY: 450, bubbleWidth: 188, bubbleHeight: 30, belowHeight: 0, touchX: 299, touchY: 465 }
const pageY = opened.pageY + 300
const r = placeMenu({ openAnchor: opened, pageX: 205, pageY, bubbleWidth: 188, bubbleHeight: 30, belowHeight: 0, ...screen, isRTL: false, hasReactions: true, barWidth: getBarWidth(8, 0, 402), rowCount: rows, menuWidth: 220, reactionTarget: null })
const card = [r.menuTop + r.followDy, r.menuTop + r.followDy + rows * 48]
const pill = [r.pillTop + r.followDy, r.pillTop + r.followDy + 48]
const message = [pageY, pageY + 30]
console.log(`message ${message}, bar ${pill}, card ${card} (after the follow)`)
if (card[0] < message[1] && card[1] > message[0]) { console.log('card covers the message'); process.exit(1) }
console.log('card clear of the message')
JS
cd "$TMP" && node run.mjs
