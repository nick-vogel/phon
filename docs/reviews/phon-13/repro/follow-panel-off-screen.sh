#!/bin/sh
# pre-PR review 5, finding 1: when the message moves down while the reaction bar and menu are open
# (e.g. the keyboard leaves), the overlay translates ReactionsBar by followDy, but panelTop was
# clamped against the open pillTop without followDy. Tapping "more reactions" (enabled in Phon
# via useResolvedReactions's default renderDefaultExpandedPicker) then draws the expanded emoji
# panel past the bottom of the screen. Exit 1 means the defect is present; after the fix it must
# exit 0 and print "panel inside the safe area".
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
const opened = { pageX: 205, pageY: 450, bubbleWidth: 188, bubbleHeight: 30, belowHeight: 0, touchX: 299, touchY: 465 }
const pageY = opened.pageY + 300
let failed = false
for (const rows of [1, 2]) {
  const r = placeMenu({
    openAnchor: opened,
    pageX: 205,
    pageY,
    bubbleWidth: 188,
    bubbleHeight: 30,
    belowHeight: 0,
    ...screen,
    isRTL: false,
    hasReactions: true,
    barWidth: getBarWidth(8, 0, 402),
    rowCount: rows,
    menuWidth: 220,
    reactionTarget: null,
  })
  const top = r.panelTop + r.followDy
  const bottom = top + r.panelHeight
  const safeTop = screen.insets.top
  const safeBottom = screen.screenHeight - screen.insets.bottom
  console.log(`rows=${rows}: followDy=${r.followDy}, panel=${top}..${bottom}, screen=0..${screen.screenHeight}, safe=${safeTop}..${safeBottom}`)
  if (top < safeTop || bottom > safeBottom) failed = true
}
if (failed) {
  console.log('panel overflows the safe area')
  process.exit(1)
}
console.log('panel inside the safe area')
JS
cd "$TMP" && node run.mjs
