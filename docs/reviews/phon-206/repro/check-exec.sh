#!/bin/sh
set -eu
tree=$(node scripts/scratch-tree.mjs)
trap 'rm -rf "$tree"' EXIT
cd "$tree"
file=apps/server/test/roster-sync-reads.test.ts
sed '/  const read = /i\
  const stub = env.CHURCH_DIRECTORY.getByName(churchId)\
  let original: SqlStorage["exec"]\
  await runInDurableObject(stub, (_, state) => { original = state.storage.sql.exec })
/  expect(read).toBeLessThan/i\
  const restored = await runInDurableObject(stub, (_, state) => state.storage.sql.exec === original)\
  expect(restored, "directory SQL method restored after measuring reads").toBe(true)
' "$file" > "$file.probe"
mv "$file.probe" "$file"
pnpm --filter @phon/server exec vitest run test/roster-sync-reads.test.ts
