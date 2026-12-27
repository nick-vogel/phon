import { resolve } from 'node:path'
import base from '../../../../apps/server/vitest.config.ts'

export default {
  ...base,
  test: {
    ...base.test,
    include: [resolve(import.meta.dirname, './**/*.test.ts')],
  },
}
