const path = require('node:path')

const app = path.resolve(__dirname, '../../../../apps/app')
const base = require(path.join(app, 'jest.config.js'))

/** The app's Jest config, collecting only the repro tests beside this file. */
module.exports = {
  ...base,
  rootDir: app,
  roots: [app, __dirname],
  testMatch: [path.join(__dirname, '*.test.tsx')],
  modulePaths: [path.join(app, 'node_modules')],
}
