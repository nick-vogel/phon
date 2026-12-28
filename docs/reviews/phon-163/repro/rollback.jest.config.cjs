const { join, resolve } = require('node:path')

const app = resolve(__dirname, '../../../../apps/app')

module.exports = {
  ...require(join(app, 'jest.config.js')),
  rootDir: app,
  roots: [app, __dirname],
  modulePaths: [join(app, 'node_modules')],
  testMatch: [join(__dirname, 'rollback-before-client-ids.test.tsx')],
}
