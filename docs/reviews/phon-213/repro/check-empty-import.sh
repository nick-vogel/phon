#!/bin/sh
set -eu
root=$PWD
probe=$(mktemp -d)
trap 'rm -rf "$probe"' EXIT
cp biome.json .gitignore "$probe/"
cd "$probe"
mkdir -p apps/app/src
file=apps/app/src/example.tsx
printf "%s\n" "import {} from 'lucide-react-native'" > "$file"
if "$root/node_modules/.bin/biome" check "$file" >report 2>&1; then
  cat report
  echo 'Lint accepted an empty runtime import from the Lucide root.' >&2
  exit 1
fi
cat report
grep -Eq 'lint/(correctness/noUnusedImports|style/noRestrictedImports)' report
printf "%s\n" "import type { LucideIcon } from 'lucide-react-native'" "import House from 'lucide-react-native/icons/house'" '' 'export const icon: LucideIcon = House' > "$file"
"$root/node_modules/.bin/biome" check "$file"
