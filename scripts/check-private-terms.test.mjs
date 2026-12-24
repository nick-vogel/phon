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

  it('skips with a note, exit 0, where no terms file exists, as in a contributor clone', async () => {
    await scratch()
    await commit('notes.md', 'Example Fellowship\n')
    const result = check([], { terms: join(dir, 'no-such-terms.txt') })
    expect(result.status).toBe(0)
    expect(result.stderr).toContain('no private terms file')
  })
})
