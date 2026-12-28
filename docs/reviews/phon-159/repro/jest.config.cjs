const path = require('node:path')

const appDir = path.resolve(__dirname, '../../../../apps/app')
const base = require(path.join(appDir, 'jest.config.js'))

module.exports = {
  ...base,
  rootDir: appDir,
  roots: [appDir, __dirname],
  testMatch: [path.join(__dirname, '*.test.tsx')],
}
