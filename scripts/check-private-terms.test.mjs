import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

// check-private-terms.mjs against a scratch git repository and a scratch terms file. The terms here are made up:
// the real list stays outside the repository, since it names what it guards (.claude/rules/public-repository.md).
const SCRIPT = fileURLToPath(new URL('./check-private-terms.mjs', import.meta.url))
const TERMS = ['# a comment', '', 'Example Fellowship', 'word:EXF', 'retired-host-01'].join('\n')
// Made-up addresses in the ranges a tailnet uses, built here so that this file passes the check itself.
const IPV4 = [100, 64, 0, 7].join('.')
const IPV6 = ['fd7a', '115c', 'a1e0', '', '4a'].join(':')
const HOLDS_IPV4 = 'holds an IP address outside the documentation ranges'
const HOLDS_IPV6 = 'holds an IPv6 address outside 2001:db8::/32'

let dir
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true })
    dir = undefined
  }
})

function gitIn(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

function git(...args) {
  return gitIn(dir, ...args)
}

async function initRepo(email = 'maintainer@users.noreply.github.com') {
  const repo = await mkdtemp(join(tmpdir(), 'private-terms-'))
  gitIn(repo, 'init', '-q', '-b', 'main')
  gitIn(repo, 'config', 'user.name', 'Maintainer')
  gitIn(repo, 'config', 'user.email', email)
  await writeFile(join(repo, 'terms.txt'), TERMS)
  await writeFile(join(repo, 'README.md'), 'A church team chat app.\n')
  gitIn(repo, 'add', 'README.md')
  gitIn(repo, 'commit', '-q', '-m', 'First commit')
  return { repo, head: gitIn(repo, 'rev-parse', 'HEAD') }
}

async function scratch(email = 'maintainer@users.noreply.github.com') {
  const created = await initRepo(email)
  dir = created.repo
  return created.head
}

async function commit(file, text, message = 'A change') {
  await writeFile(join(dir, file), text)
  git('add', file)
  git('commit', '-q', '-m', message)
  return git('rev-parse', 'HEAD')
}

function check(args, { cwd = dir, terms = join(cwd, 'terms.txt'), input, timeout } = {}) {
  return spawnSync('node', [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    input,
    timeout,
    env: { ...process.env, PRIVATE_TERMS_FILE: terms },
  })
}

describe('pnpm check:private', () => {
  it('passes a tree and a range that hold no private term', async () => {
    const first = await scratch()
    await commit('notes.md', 'The weekly report, with an EXFIL line that is no whole word.\n')
    expect(check([]).status).toBe(0)
    expect(check(['--range', `${first}..HEAD`]).status).toBe(0)
  })

  it('fails a tracked file that holds a term, in any letter case, and names the file and the line', async () => {
    await scratch()
    await commit('notes.md', 'one\nViews at example fellowship.\n')
    const result = check([])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('notes.md:2')
  })

  it('reads a tracked file whose name is not ASCII', async () => {
    await scratch()
    await commit('café.md', 'clean\n')
    expect(check([]).status).toBe(0)
    await commit('café.md', 'clean\nExample Fellowship\n')
    const result = check([])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('café.md:2 holds the term on line 3')
  })

  it('matches a word: term as a whole word only', async () => {
    await scratch()
    await commit('notes.md', 'Ready for the EXF channel.\n')
    const result = check([])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('notes.md:1 holds the term on line 4')
  })

  it('reads a word: line with a space after the colon as the same whole-word term', async () => {
    const first = await scratch()
    await writeFile(join(dir, 'terms.txt'), 'word: EXF')
    await commit('notes.md', 'Ready for the EXF channel.\n', 'Ready for the EXF channel')
    const tree = check([])
    expect(tree.status).toBe(1)
    expect(tree.stderr).toContain('notes.md:1 holds the term on line 1')
    const range = check(['--range', `${first}..HEAD`])
    expect(range.status).toBe(1)
    expect(range.stderr).toContain("'s message holds the term on line 1")
    expect(range.stderr).toContain(', notes.md holds the term on line 1')
    const stdin = check(['--stdin'], { input: 'Ready for the EXF channel.' })
    expect(stdin.status).toBe(1)
    expect(stdin.stderr).toContain('stdin holds the term on line 1')
    expect(check(['--stdin'], { input: 'Ready for the EXFIL channel.' }).status).toBe(0)
  })

  it.for([{ line: 'word:' }, { line: 'word:   ' }, { line: 'word: \u00a0\t' }])(
    'refuses a list line $line with no term after the colon, with exit 2 and the line number, and checks nothing',
    async ({ line }) => {
      await scratch()
      await writeFile(join(dir, 'terms.txt'), `${TERMS}\n${line}`)
      await commit('notes.md', 'Example Fellowship\n')
      for (const result of [check([]), check(['--stdin'], { input: 'Example Fellowship' })]) {
        expect(result.status).toBe(2)
        expect(result.stderr).toMatch(
          /^check:private: line 6 of .* has "word:" with no term after it/,
        )
        expect(result.stderr).not.toContain('holds the term')
      }
    },
  )

  // A term of more than one word, written the ways a hard wrap, an editor or a paste can part its words. `line` is the
  // line the term starts on, which the tree finding names; `term` is its line in the terms file.
  const SPLIT = [
    { file: 'break.md', text: 'one\nViews at Example\nFellowship tonight.\n', line: 2, term: 3 },
    { file: 'spaces.md', text: 'At Example  Fellowship.\n', line: 1, term: 3 },
    { file: 'tab.md', text: 'At Example\tFellowship.\n', line: 1, term: 3 },
    { file: 'nbsp.md', text: 'At Example\u00a0Fellowship.\n', line: 1, term: 3 },
    { file: 'trailing.md', text: 'At Example \nFellowship.\n', line: 1, term: 3 },
    { file: 'crlf.md', text: 'one\r\ntwo\r\nAt Example\r\nFellowship.\r\n', line: 3, term: 3 },
    { file: 'quote.md', text: '> At Example\n> Fellowship.\n', line: 1, term: 3 },
    { file: 'nested.md', text: '> > - At Example\n> >   Fellowship.\n', line: 1, term: 3 },
    { file: 'list.md', text: '* At Example\n* Fellowship.\n', line: 1, term: 3 },
    { file: 'numbered.md', text: '1. At Example\n2) Fellowship.\n', line: 1, term: 3 },
    { file: 'comment.ts', text: 'const a = 1\n// At Example\n// Fellowship.\n', line: 2, term: 3 },
    { file: 'triple.ts', text: '/// At Example\n/// Fellowship.\n', line: 1, term: 3 },
    { file: 'block.ts', text: '/**\n * At Example\n * Fellowship.\n */\n', line: 2, term: 3 },
    { file: 'shell.sh', text: '# At Example\n## Fellowship.\n', line: 1, term: 3 },
    { file: 'hyphen.md', text: 'On retired-\nhost-01.\n', line: 1, term: 5 },
    { file: 'three.md', text: 'x\nOn retired-\nhost-\n01.\n', line: 2, term: 5 },
    { file: 'words.md', text: 'x\nWith Alder\nBirch\n  Cedar.\n', line: 2, term: 6 },
  ]

  it('finds a term of more than one word parted by a line break or other white space, in the tree, a range and a message', async () => {
    const first = await scratch()
    await writeFile(join(dir, 'terms.txt'), `${TERMS}\nAlder Birch Cedar`)
    for (const { file, text } of SPLIT) await writeFile(join(dir, file), text)
    git('add', ...SPLIT.map(({ file }) => file))
    // Each of the three terms is in the message once, split.
    const message = ['break.md', 'three.md', 'words.md']
      .map((name) => SPLIT.find(({ file }) => file === name)?.text)
      .join('\n')
    const sha = (
      await commit('README.md', 'A church team chat app, wrapped.\n', `A change\n\n${message}`)
    ).slice(0, 7)

    const tree = check([])
    expect(tree.status).toBe(1)
    for (const { file, line, term } of SPLIT)
      expect(tree.stderr).toContain(
        `check:private: ${file}:${line} holds the term on line ${term} `,
      )

    const range = check(['--range', `${first}..HEAD`])
    expect(range.status).toBe(1)
    for (const term of [3, 5, 6])
      expect(range.stderr).toContain(`commit ${sha}'s message holds the term on line ${term} `)
    for (const { file, term } of SPLIT)
      expect(range.stderr).toContain(`commit ${sha}, ${file} holds the term on line ${term} `)
  })

  it('finds a term of more than one word parted by a line break or other white space on stdin', async () => {
    await scratch()
    await writeFile(join(dir, 'terms.txt'), `${TERMS}\nAlder Birch Cedar`)
    for (const { text, term } of SPLIT) {
      const stdin = check(['--stdin'], { input: text })
      expect(stdin.status).toBe(1)
      expect(stdin.stderr).toContain(`stdin holds the term on line ${term} `)
    }
  })

  it('finds, in a range, a split term whose one part a commit adds beside parts it leaves unchanged, and only that one', async () => {
    await scratch()
    await writeFile(join(dir, 'terms.txt'), `${TERMS}\nAlder Birch Cedar`)
    await commit('notes.md', 'the\nFellowship meets.\n')
    await commit('words.md', 'With Alder\nBirch\nlater.\n')
    await commit('old.md', 'first\nAt Example\nFellowship.\nkeep\n')
    await commit('joined.md', 'At Example\nlater\nFellowship.\n')
    const before = git('rev-parse', 'HEAD')
    // old.md held its split term before the range, and loses lines only around it, so only notes.md and words.md, by
    // their new lines, and joined.md, by the line it loses, make one here.
    await writeFile(join(dir, 'old.md'), 'At Example\nFellowship.\nchanged\n')
    await writeFile(join(dir, 'words.md'), 'With Alder\nBirch\nCedar.\n')
    await writeFile(join(dir, 'joined.md'), 'At Example\nFellowship.\n')
    git('add', 'old.md', 'words.md', 'joined.md')
    const sha = (await commit('notes.md', 'Example\nFellowship meets.\n')).slice(0, 7)
    const result = check(['--range', `${before}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr.trim().split('\n').sort()).toEqual([
      `check:private: commit ${sha}, joined.md holds the term on line 3 of ${join(dir, 'terms.txt')}`,
      `check:private: commit ${sha}, notes.md holds the term on line 3 of ${join(dir, 'terms.txt')}`,
      `check:private: commit ${sha}, words.md holds the term on line 6 of ${join(dir, 'terms.txt')}`,
    ])
  })

  it('finds, in a range, a term that starts inside an unchanged copy of itself and ends on an added line', async () => {
    await scratch()
    await writeFile(join(dir, 'terms.txt'), `${TERMS}\nAlder Birch Cedar\nEcho Echo`)
    await commit('echo.md', 'Echo\nEcho\nx\n')
    const before = git('rev-parse', 'HEAD')
    const sha = (await commit('echo.md', 'Echo\nEcho\nEcho\n')).slice(0, 7)
    const result = check(['--range', `${before}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`commit ${sha}, echo.md holds the term on line 7 `)
  })

  it("finds a split term that a merge commit's own conflict resolution joins by dropping the line between its parts", async () => {
    await scratch()
    await commit('notes.md', 'a\nAt Example\nb\nFellowship.\n')
    git('checkout', '-q', '-b', 'side')
    await commit('notes.md', 'a\nAt Example\nside\nFellowship.\n')
    git('checkout', '-q', 'main')
    await commit('notes.md', 'a\nAt Example\nmain\nFellowship.\n')
    expect(spawnSync('git', ['merge', '-q', 'side'], { cwd: dir }).status).not.toBe(0)
    const merge = (await commit('notes.md', 'a\nAt Example\nFellowship.\n', 'Merge side')).slice(
      0,
      7,
    )
    const result = check(['--range', 'HEAD^!'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`commit ${merge}, notes.md holds the term on line 3 `)
  })

  it('reads a run of slashes as one comment prefix, in linear time, and a single slash as none', async () => {
    await scratch()
    expect(check(['--stdin'], { input: 'At Example\n/ Fellowship.' }).status).toBe(0)
    const banner = check(['--stdin'], {
      input: `At Example\n${'/'.repeat(5000)} x`,
      timeout: 4000,
    })
    expect(banner.signal).toBeNull()
    expect(banner.status).toBe(0)
  })

  it('lets a line break follow only a hyphen inside a word, so a hyphen at the end of a word spans no extra line', async () => {
    await scratch()
    await writeFile(
      join(dir, 'terms.txt'),
      'retired-\nword:acme-\nExample - Fellowship\nAlpha- Beta',
    )
    await commit('old.md', 'retired-\nold\n\nacme-\nold2\n')
    const before = git('rev-parse', 'HEAD')
    await commit('old.md', 'retired-\n  unrelated\n\nacme-\n  unrelated2\n')
    const range = check(['--range', `${before}..HEAD`])
    expect(range.stderr).toBe('')
    expect(range.status).toBe(0)
    for (const input of ['Example -\n\nFellowship', 'Alpha-\n\nBeta'])
      expect(check(['--stdin'], { input }).status).toBe(0)
    for (const [input, term] of [
      ['Example -\nFellowship', 3],
      ['Alpha-\nBeta', 4],
    ]) {
      const stdin = check(['--stdin'], { input })
      expect(stdin.status).toBe(1)
      expect(stdin.stderr).toContain(`stdin holds the term on line ${term} `)
    }
  })

  it('keeps a blank line between two words in a range where git is set to print blank context lines empty', async () => {
    const first = await scratch()
    await commit('notes.md', 'At\n\nFellowship.\n')
    await commit('notes.md', 'At Example\n\nFellowship.\n')
    const result = spawnSync('node', [SCRIPT, '--range', `${first}..HEAD`], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PRIVATE_TERMS_FILE: join(dir, 'terms.txt'),
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'diff.suppressBlankEmpty',
        GIT_CONFIG_VALUE_0: 'true',
      },
    })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('fails a range in which one commit adds a term and a later one removes it, since the history is public too', async () => {
    const first = await scratch()
    await commit('notes.md', 'retired-host-01.local\n')
    await commit('notes.md', 'the production box\n')
    expect(check([]).status).toBe(0)
    const result = check(['--range', `${first}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('notes.md')
  })

  it('reads an added line that starts with "++ " as a line, not as a file header', async () => {
    const first = await scratch()
    await commit('notes.md', '++ Example Fellowship\nthe EXF channel\n')
    const result = check(['--range', `${first}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(', notes.md holds the term on line 3')
    expect(result.stderr).toContain(', notes.md holds the term on line 4')
  })

  it('fails a tracked file whose name holds a term, a binary one too', async () => {
    await scratch()
    await commit('retired-host-01.png', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))
    const result = check([])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('path retired-host-01.png holds the term on line 5')
  })

  it('fails a range that adds a file, or renames one, to a name that holds a term', async () => {
    const first = await scratch()
    await commit('Example Fellowship.md', 'clean body\n')
    const added = check(['--range', `${first}..HEAD`])
    expect(added.status).toBe(1)
    expect(added.stderr).toContain(', path Example Fellowship.md holds the term on line 3')

    const before = git('rev-parse', 'HEAD')
    git('mv', 'README.md', 'retired-host-01.md')
    git('commit', '-q', '-m', 'Rename')
    const renamed = check(['--range', `${before}..HEAD`])
    expect(renamed.status).toBe(1)
    expect(renamed.stderr).toContain(', path retired-host-01.md holds the term on line 5')
  })

  it('passes a range that deletes a file whose name holds a term', async () => {
    await scratch()
    await commit('retired-host-01.md', 'clean\n')
    const before = git('rev-parse', 'HEAD')
    git('rm', '-q', 'retired-host-01.md')
    git('commit', '-q', '-m', 'Remove the old note')
    expect(check(['--range', `${before}..HEAD`]).status).toBe(0)
  })

  it('reads the lines of a root commit even where git is set not to show one', async () => {
    const root = await scratch()
    await writeFile(join(dir, 'terms.txt'), `${TERMS}\nchurch team chat app`)
    const result = spawnSync('node', [SCRIPT, '--range', root], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PRIVATE_TERMS_FILE: join(dir, 'terms.txt'),
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'log.showRoot',
        GIT_CONFIG_VALUE_0: 'false',
      },
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(', README.md holds the term on line 6')
  })

  it('fails a range whose commit message holds a term', async () => {
    const first = await scratch()
    await commit('notes.md', 'clean\n', 'Channels for Example Fellowship')
    const result = check(['--range', `${first}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("'s message holds the term on line 3")
  })

  it('fails a range with a commit whose author or committer address holds a term', async () => {
    const first = await scratch()
    git('config', 'user.email', 'me@retired-host-01.example')
    await commit('notes.md', 'clean\n')
    const author = check(['--range', `${first}..HEAD`])
    expect(author.status).toBe(1)
    expect(author.stderr).toContain("'s author and committer holds the term on line 5")

    git('config', 'user.email', 'maintainer@users.noreply.github.com')
    const before = git('rev-parse', 'HEAD')
    const committed = spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'Clean'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GIT_COMMITTER_EMAIL: 'ops@retired-host-01.example' },
    })
    expect(committed.status).toBe(0)
    const committer = check(['--range', `${before}..HEAD`])
    expect(committer.status).toBe(1)
    expect(committer.stderr).toContain("'s author and committer holds the term on line 5")
  })

  describe('read-only stdin and CLI argument checks', () => {
    let sharedDir
    beforeAll(async () => {
      const created = await initRepo()
      sharedDir = created.repo
      await writeFile(join(sharedDir, 'notes.md'), 'clean\n')
      gitIn(sharedDir, 'add', 'notes.md')
      gitIn(sharedDir, 'commit', '-q', '-m', 'A change')
    })
    afterAll(async () => {
      if (sharedDir) await rm(sharedDir, { recursive: true, force: true })
    })

    it('fails text on stdin that holds a term, for a pull request title and body', () => {
      const dirty = check(['--stdin'], {
        cwd: sharedDir,
        input: 'Fix the channel list\n\nFor Example Fellowship.',
      })
      expect(dirty.status).toBe(1)
      expect(dirty.stderr).toContain('stdin holds the term on line 3')
      expect(check(['--stdin'], { cwd: sharedDir, input: 'Fix the channel list' }).status).toBe(0)
    })

    it.for([
      { args: ['--', '--stdin'] },
      { args: ['--', '--range', 'HEAD~1..HEAD'] },
      { args: ['--rang', 'HEAD~1..HEAD'] },
      { args: ['--stdin', '--range', 'HEAD~1..HEAD'] },
      { args: ['--range', ''] },
      { args: ['--range=--stdin'] },
      { args: ['--range=--branches=nope'] },
      { args: ['--range', 'HEAD~1..HEAD', '--range', 'HEAD..HEAD'] },
      { args: ['--stdin', '--stdin'] },
      { args: ['--'] },
      { args: ['--range', 'no-such-ref..HEAD'] },
    ])('refuses $args with exit 2 and checks nothing, even with no terms file', ({ args }) => {
      const result = check(args, { cwd: sharedDir, terms: join(sharedDir, 'no-such-terms.txt') })
      expect(result.status).toBe(2)
      expect(result.stderr).toMatch(/^check:private: /)
      expect(result.stderr).not.toContain('no private terms file')
    })
  })

  it('reads --range=<range> as --range <range>', async () => {
    const first = await scratch()
    await commit('notes.md', 'retired-host-01\n')
    await commit('notes.md', 'clean\n')
    const result = check([`--range=${first}..HEAD`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('notes.md holds the term on line 5')
  })

  it('skips the terms with a note, exit 0, where no terms file exists, as in a contributor clone', async () => {
    await scratch()
    await commit('notes.md', 'Example Fellowship\n')
    const result = check([], { terms: join(dir, 'no-such-terms.txt') })
    expect(result.status).toBe(0)
    expect(result.stderr).toContain('no private terms file')
  })

  describe('IP addresses', () => {
    // Writes one line for each case, and gives each case beside whether the tree check named its line for `holds`.
    const named = async (cases, holds) => {
      await scratch()
      await commit('cases.md', `${cases.join('\n')}\n`)
      const lines = check([]).stderr.split('\n')
      return cases.map((text, index) => [
        text,
        lines.includes(`check:private: cases.md:${index + 1} ${holds}`),
      ])
    }
    const all = (cases, found) => cases.map((text) => [text, found])

    it('fails an IPv4 or IPv6 address in every mode, with no terms file too, and never prints it', async () => {
      for (const [address, holds] of [
        [IPV4, HOLDS_IPV4],
        [IPV6, HOLDS_IPV6],
      ]) {
        const first = await scratch()
        const message = `Reach the box\n\nIt is on ${address}.`
        const sha = (await commit('hosts.md', `clean\nOn ${address}.\n`, message)).slice(0, 7)
        const terms = join(dir, 'no-such-terms.txt')
        const tree = check([], { terms })
        const range = check(['--range', `${first}..HEAD`], { terms })
        const stdin = check(['--stdin'], { terms, input: `Fix the box\n\nSee ${address}` })
        expect(tree.stderr).toContain(`hosts.md:2 ${holds}`)
        expect(range.stderr).toContain(`commit ${sha}, hosts.md ${holds}`)
        expect(range.stderr).toContain(`commit ${sha}'s message ${holds}`)
        expect(stdin.stderr).toContain(`stdin ${holds}`)
        for (const result of [tree, range, stdin]) {
          expect(result.status).toBe(1)
          expect(result.stderr).not.toContain(address)
        }
        await rm(dir, { recursive: true, force: true })
      }
    })

    it('passes the documentation ranges, loopback, version and section numbers, and what only looks like IPv6', async () => {
      const allowed = [
        'Hosts 192.0.2.10, 198.51.100.7 and 203.0.113.255, in 192.0.2.0/24.',
        'The server on 127.0.0.1:3000 listens on 0.0.0.0, and 240.0.0.0/4 is reserved.',
        'Mozilla/5.0 Chrome/141.0.0.0 Safari/537.36',
        'Version 1.2.3.4.5 and 1.2.3, and 300.1.1.1.',
        'Version 1.2.3.4.5.6, and 1.2.3.4.70000.',
        'Versions v10.0.0.1.2, v1.10.0.0.1, V1.2.3.4, v1.10.0.0.1-beta and 10.0.0.1.2.',
        'A version of five numbers written with a "v", as in v100.64.0.7.443.',
        'See https://www.rfc-editor.org/rfc/rfc5246#section-7.4.1.2 and section 7.4.1.2.1, or OpenID Connect Core 3.1.3.7.',
        `tcp4  0  0  192.0.2.10.52311  198.51.100.7.443  ESTABLISHED, and ${['', '', 'ffff', '192.0.2.10.443'].join(':')}.`,
        'Hosts web-1.192.0.2.10, web_1.192.0.2.10.443, web.1.192.0.2.10 and "up\\n1.192.0.2.10".',
        'The preview on https://192.0.2.10.nip.io, and "up\\n192.0.2.10".',
        'Hosts 2001:db8::7, [2001:DB8:0:1::2]:443 and 2001:db8:1:2:3:4:5:6, in 2001:db8::/32.',
        'The server on http://[::1]:3000 listens on ::, and ::ffff:127.0.0.1 and fe80::1%lo0 are loopback.',
        'A mapped example is ::ffff:203.0.113.7, or ::FFFF:203.0.113.7.',
        'An SPF record holds ip6:2001:db8::7, and a string "web 2001:db8::7\\n2001:db8::8\\n".',
        'It masks ::add-mask::2001:db8::7 and warns ::error line=1::$TEXT.',
        'li::before, a::after, std::fs, $1::uuid[] and now()::date, at 12:34:56.',
        'A key 0a:1b:2c:3d:4e:5f:60:71:82:93:a4:b5:c6:d7:e8:f9 and a MAC 00:00:5e:00:53:01.',
      ]
      const first = await scratch()
      await commit('notes.md', `${allowed.join('\n')}\n`, allowed.join('\n'))
      for (const result of [
        check([]),
        check(['--range', `${first}..HEAD`]),
        check(['--stdin'], { input: allowed.join('\n') }),
      ])
        expect([result.status, result.stderr]).toEqual([0, ''])
      // The same shapes with one number changed are found, so the lines above were read.
      const close = [`Chrome ${IPV4}`, `on node2.${IPV4}`, `intersection ${IPV4}`, `::ffff:${IPV4}`]
      expect(await named(close, HOLDS_IPV4)).toEqual(all(close, true))
    })

    it('fails an IPv4 address right after a string escape, and one that is part of a name, a path or a URL', async () => {
      const cases = [
        `up\\n${IPV4}`,
        `"web\\t${IPV4}\\n"`,
        `up\\r\\n${IPV4}\\r\\n`,
        `up\\u000a${IPV4}`,
        `up\\\\n${IPV4}`,
        `https://example.com/${IPV4}`,
        `ssh root@${IPV4}`,
        `http://${IPV4}:8080`,
        `docs/${IPV4}-notes.md`,
        `https://app.${IPV4}.nip.io/api`,
        `https://api-v2.${IPV4}.nip.io`,
        `\\\\v2.${IPV4}\\share`,
        `worker-2.${IPV4}`,
        `host_${IPV4}`,
        `${IPV4}_prod`,
        `${IPV4}.log`,
        `${IPV4}.1-a.nip.io`,
        `The box is ${IPV4}.Restart it.`,
      ]
      expect(await named(cases, HOLDS_IPV4)).toEqual(all(cases, true))
    })

    it('fails an IPv6 address however it is written: in full, in capitals, with a port, a key or a zone, or beside a word or an escape', async () => {
      const full = ['fd7a', '115c', 'a1e0', '0', '0', '0', '0', '4a'].join(':')
      const short = ['fd12', '', '4a'].join(':')
      const cases = [
        full,
        IPV6.toUpperCase(),
        `${IPV6}/128`,
        `[${full}]:443`,
        `${full}:443`,
        `ip6:${full}`,
        `addr:${IPV6},`,
        `${IPV6}%en0`,
        `box_${IPV6}_old`,
        `up\\n${full}`,
        `up\\n${short}`,
        `up\\t${full}\\n`,
        `up\\u000a${full}`,
        `x${full}:443`,
        `${full}th`,
        `echo "::add-mask::${IPV6}"`,
        `::error::${short}`,
        `on ${IPV6}: down`,
        ['fe80', '', '1c2d'].join(':'),
        ['', '', 'ffff', IPV4].join(':'),
      ]
      expect(await named(cases, HOLDS_IPV6)).toEqual(all(cases, true))
    })

    it('fails an address with its port after a dot, as macOS netstat prints it, beside an allowed one or a name too', async () => {
      const cases = [
        `tcp4  0  0  ${IPV4}.52311  192.0.2.10.443  ESTABLISHED`,
        `tcp4  0  0  192.0.2.10.52311  ${IPV4}.443  ESTABLISHED`,
        `udp4  0  0  ${IPV4}.53  *.*`,
        `IP ${IPV4}.65535 > 192.0.2.10.443: Flags [S]`,
        `Version ${[1, 2, 3, 4, 6].join('.')}, with no "v"`,
        `Version ${[10, 0, 0, 1, 3].join('.')}, with no "v"`,
        `host-${IPV4}.443`,
        `host-${IPV4}.80`,
        `web-1.${IPV4}.80`,
        `web.1.${IPV4}`,
        `node1.${IPV4}.80`,
        `up\\n${IPV4}.443\\n`,
        `${encodeURIComponent('\\\\')}v2.${IPV4}`,
        `${IPV4}.443_old`,
        `::ffff:${IPV4}.443`,
      ]
      expect(await named(cases, HOLDS_IPV4)).toEqual(all(cases, true))
      await rm(dir, { recursive: true, force: true })
      const ipv6 = [`tcp6  0  0  ${IPV6}.52311  2001:db8::7.443`, `::ffff:${IPV4}.443`]
      expect(await named(ipv6, HOLDS_IPV6)).toEqual(all(ipv6, true))
    })

    it('fails an address in a percent-encoded URL, and one beside a colour code, and passes an allowed one there', async () => {
      const metro = (host) => `phon://?__expo_url=${encodeURIComponent(`http://${host}:8081`)}`
      const link = (host) => `https://example.com/?next=${encodeURIComponent(metro(host))}`
      const coloured = (host) => `"\\u001b[32m${host}\\u001b[0m"`
      const forms = [metro, link, coloured, (host) => `mailto:a@example.com?body=On%20${host}`]
      const ipv4 = forms.map((form) => form(IPV4))
      expect(await named(ipv4, HOLDS_IPV4)).toEqual(all(ipv4, true))
      await rm(dir, { recursive: true, force: true })
      const ipv6 = forms.map((form) => form(IPV6)).concat(metro(`[${IPV6}]`))
      expect(await named(ipv6, HOLDS_IPV6)).toEqual(all(ipv6, true))
      const allowed = forms.flatMap((form) => ['192.0.2.10', '127.0.0.1', '2001:db8::7'].map(form))
      expect(check(['--stdin'], { input: allowed.join('\n') }).stderr).toBe('')
    })

    it('fails a file whose name holds an address, and does not print the name in any finding', async () => {
      const first = await scratch()
      await commit(`${IPV4}.md`, `Example Fellowship on ${IPV4}\n`)
      const tree = check([])
      const range = check(['--range', `${first}..HEAD`])
      expect(tree.stderr).toContain(`path (a name that holds an address) ${HOLDS_IPV4}`)
      expect(tree.stderr).toContain('(a name that holds an address):1 holds the term on line 3')
      expect(range.stderr).toContain(`, path (a name that holds an address) ${HOLDS_IPV4}`)
      for (const result of [tree, range]) {
        expect(result.status).toBe(1)
        expect(result.stderr).not.toContain(IPV4)
      }
    })

    it('reads, in a range, only the lines a commit adds, and not a line a merge takes from main', async () => {
      const lines = (first, last) => `${first}\n${'same\n'.repeat(3)}${last}\n`
      await scratch()
      await commit('notes.md', lines(`on ${IPV4}`, 'end'))
      const before = git('rev-parse', 'HEAD')
      await commit('notes.md', lines(`on ${IPV4}`, 'other end'))
      expect(check(['--range', `${before}..HEAD`]).status).toBe(0)

      await commit('notes.md', 'one\ntwo\n')
      git('checkout', '-q', '-b', 'side')
      await commit('notes.md', 'one\nside\n')
      git('checkout', '-q', 'main')
      await commit('notes.md', `on ${IPV4}\ntwo\n`)
      git('checkout', '-q', 'side')
      const resolve = async (text) => {
        spawnSync('git', ['merge', '-q', '--no-commit', '--no-ff', 'main'], { cwd: dir })
        return commit('notes.md', text, 'Merge main')
      }
      await resolve(`on ${IPV4}\nside\n`)
      expect(check(['--range', 'main..side']).status).toBe(0)
      git('reset', '-q', '--hard', 'side~1')
      const merge = (await resolve(`on ${IPV4}\nside ${IPV6}\n`)).slice(0, 7)
      const own = check(['--range', 'main..side'])
      expect(own.stderr.trim()).toBe(`check:private: commit ${merge}, notes.md ${HOLDS_IPV6}`)
    })

    it('reads a long run of digits, dots, hex digits and colons in linear time, and still fails an address after it', () => {
      for (const [run, address, holds] of [
        ['1.'.repeat(200_000), IPV4, HOLDS_IPV4],
        ['1'.repeat(400_000), IPV4, HOLDS_IPV4],
        ['a:'.repeat(200_000), IPV6, HOLDS_IPV6],
        [':'.repeat(400_000), IPV6, HOLDS_IPV6],
      ]) {
        const result = check(['--stdin'], {
          cwd: tmpdir(),
          input: `${run} ${address}`,
          timeout: 10_000,
        })
        expect(result.signal).toBeNull()
        expect(result.stderr).toContain(`stdin ${holds}`)
      }
    })
  })
})
