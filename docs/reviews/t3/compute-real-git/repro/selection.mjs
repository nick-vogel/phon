import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const load = (file) => import(pathToFileURL(resolve(file)))
const { gitIn } = await load('scripts/lib/scratch-repo.mjs')
const tools = '/Library/Developer/CommandLineTools/usr/libexec/git-core'
assert.equal(process.platform, 'darwin')
assert.ok(existsSync(resolve(tools, 'git')), 'Install Apple Command Line Tools alongside Xcode')
process.env.GIT_EXEC_PATH = tools
const before = gitIn('.', '--version')
const { default: config } = await load('vitest.config.mjs')
Object.assign(process.env, config.test.env)
const after = gitIn('.', '--version')
console.log({ before, after })
assert.equal(after, before, 'Changing the test PATH changed the Git version')
