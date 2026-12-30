import { defineConfig } from 'vitest/config'
import base from '../../../../apps/server/vitest.config.ts'

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['../../docs/reviews/phon-206/repro/departed-people-join-order.test.ts'],
  },
})
