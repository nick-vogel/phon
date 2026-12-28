const path = require('node:path')
const rootDir = path.resolve(__dirname, '../../../../apps/app')
module.exports = {
  ...require(path.join(rootDir, 'jest.config.js')),
  rootDir,
  roots: [rootDir, __dirname],
  modulePaths: [path.join(rootDir, 'node_modules')],
  testMatch: [path.join(__dirname, 'deadline*.test.tsx')],
}
