const path = require('node:path')
const appDir = path.resolve(__dirname, '../../../../apps/app')
const base = require(path.join(appDir, 'jest.config.js'))

module.exports = {
  ...base,
  rootDir: appDir,
  roots: [appDir, __dirname],
  testMatch: [
    path.join(__dirname, 'send-error-banner-persists.test.tsx'),
    path.join(__dirname, 'updated-frame-strips-client-id.test.tsx'),
    path.join(__dirname, 'admin-retry-deleted-hides-message.test.tsx'),
    path.join(__dirname, 'legacy-server-me-after-echo.test.tsx'),
    path.join(__dirname, 'socket-send-throw-strands-sending.test.tsx'),
  ],
}
