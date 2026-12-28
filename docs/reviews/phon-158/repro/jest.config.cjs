const path = require('node:path')
const appRoot = path.resolve(__dirname, '../../../../apps/app')
const base = require(path.join(appRoot, 'jest.config.js'))

module.exports = {
  ...base,
  rootDir: appRoot,
  roots: ['<rootDir>', __dirname],
  testMatch: [path.join(__dirname, '*.test.tsx')],
}
