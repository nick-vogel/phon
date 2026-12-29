// Repro for Finding 3: scripts/lib/gate.mjs spawns checks without stripping git discovery env vars
// (envWithoutGitDiscovery). When GIT_DIR / GIT_WORK_TREE point to another repository (e.g. a git
// hook invoking another checkout's gate), `private commits` inspects that other repository and
// silently passes even when this checkout's commits contain a forbidden private term.
//
// Run from repo root: node docs/reviews/phon-194/repro/git-dir-leak.mjs
// Fails (exit 1) while buggy; exits 0 once fixed.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'repro-git-dir-'))
const cleanEnv = {
  PATH: process.env.PATH,
  HOME: tmp,
  TMPDIR: tmp,
  GIT_CONFIG_NOSYSTEM: '1',
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv })

try {
  const termsFile = join(tmp, 'private-terms.txt')
  writeFileSync(termsFile, 'canary-private-marker\n')

  // Repo A: clean repository (simulating another repo whose hook invokes checkout B's gate).
  const repoClean = join(tmp, 'clean-repo')
  mkdirSync(repoClean, { recursive: true })
  git(repoClean, 'init', '-b', 'main')
  git(repoClean, 'config', 'user.name', 'Test')
  git(repoClean, 'config', 'user.email', 'test@users.noreply.github.com')
  writeFileSync(join(repoClean, 'README.md'), 'clean\n')
  git(repoClean, 'add', '.')
  git(repoClean, 'commit', '-m', 'base')
  git(repoClean, 'update-ref', 'refs/remotes/origin/main', 'HEAD')

  // Repo B: the checkout being gated, with a commit containing a forbidden private term.
  const repoLeaky = join(tmp, 'leaky-checkout')
  cpSync('scripts', join(repoLeaky, 'scripts'), { recursive: true })
  writeFileSync(join(repoLeaky, 'package.json'), readFileSync('package.json', 'utf8'))
  git(repoLeaky, 'init', '-b', 'main')
  git(repoLeaky, 'config', 'user.name', 'Test')
  git(repoLeaky, 'config', 'user.email', 'test@users.noreply.github.com')
  git(repoLeaky, 'add', 'package.json')
  git(repoLeaky, 'commit', '-m', 'base')
  git(repoLeaky, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  writeFileSync(join(repoLeaky, 'notes.txt'), 'contains canary-private-marker here\n')
  git(repoLeaky, 'add', 'notes.txt')
  git(repoLeaky, 'commit', '-m', 'add private note')

  // Patch the copied gate.mjs to use an ephemeral port and run only the private commits check.
  const gateSrc = readFileSync(join(repoLeaky, 'scripts/gate.mjs'), 'utf8')
    .replace(/(?<=const TURN_PORT = )\d+/, '0')
    .replace(
      'runChecks(CHECKS,',
      `runChecks({ 'private commits': ['node', 'scripts/check-private-terms.mjs', '--range', 'origin/main..HEAD'] },`,
    )
  writeFileSync(join(repoLeaky, 'scripts/gate.mjs'), gateSrc)

  // Baseline without GIT_DIR: must fail (exit 1) because repoLeaky has the private term.
  const baseline = spawnSync(process.execPath, [join(repoLeaky, 'scripts/gate.mjs')], {
    encoding: 'utf8',
    env: { ...cleanEnv, PRIVATE_TERMS_FILE: termsFile },
  })
  if (baseline.status !== 1) {
    console.error('Unexpected baseline result:', baseline.status, baseline.stdout, baseline.stderr)
    process.exit(2)
  }

  // With GIT_DIR / GIT_WORK_TREE pointing at repoClean: buggy gate silently passes (exit 0)!
  const withGitDir = spawnSync(process.execPath, [join(repoLeaky, 'scripts/gate.mjs')], {
    encoding: 'utf8',
    env: {
      ...cleanEnv,
      PRIVATE_TERMS_FILE: termsFile,
      GIT_DIR: join(repoClean, '.git'),
      GIT_WORK_TREE: repoClean,
    },
  })
  if (withGitDir.status === 0) {
    console.error(
      'BROKEN: gate exited 0 (silently passed private commits check) when GIT_DIR pointed to another repo:',
    )
    console.error(withGitDir.stdout.trim())
    process.exit(1)
  }
  console.log('OK: gate caught the private term despite inherited GIT_DIR/GIT_WORK_TREE')
  process.exit(0)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
