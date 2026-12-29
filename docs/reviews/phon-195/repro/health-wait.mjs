import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const rule = readFileSync('.claude/rules/waiting.md', 'utf8')
const command = rule.match(/`([^`]*localhost:8787\/health[^`]*)`/)[1]
let requests = 0
const server = createServer((_request, response) => {
  requests++
  if (requests > 1) response.end('ready')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const probe = command.replace('localhost:8787', `127.0.0.1:${server.address().port}`)
const child = spawn('zsh', ['-fc', probe], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] })
let output = ''
child.stdout.on('data', (chunk) => {
  output += chunk
})
const deadline = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), 35000)
const [status, signal] = await once(child, 'close')
clearTimeout(deadline)
server.closeAllConnections()
server.close()
console.log({ requests, status, signal, output })
assert.equal(output, 'ready', 'A stalled first request prevented a retry')
assert.equal(status, 0)
