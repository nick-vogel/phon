# Pre-PR review: phon#55 Preview sign-in (adversarial)

**Branch:** `phon-55-preview-sign-in` vs `origin/main` (merge-base `1e19002eea7c50e910ee650d285a79a28d1e6fa4`, Merge pull request #60 from nick-vogel/phon-54-rollback-workflow)
**Reviewed at:** HEAD `ce4b7996991ac0fbfdf1b36d816e8b2226bff251` (phon#55 Code review 1: the deploy script test names its limits and the wrangler version), no uncommitted changes, 3 files total, +52 / −6: `README.md`, `apps/server/package.json`, `apps/server/test/config/previews.test.ts`
**Reviewed against:** nick-vogel/phon#55 (acceptance criteria and its three comments: the deferred finding from phon#48, the docs checks, the proof of 2026-12-07), `AGENTS.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-07
**Reviewer:** Claude Fable 5.2 (high), adversarial pass

## What was verified and how

Every run that sent a request sent it to a mock Cloudflare API on `127.0.0.1`, with a fake token, from a throwaway copy of the workspace in a temp folder. Nothing was deployed and no real Preview, secret or account setting was read or changed. "The mock" below is that server: it logs each request wrangler 4.161.0 sends and answers the Preview routes.

| Check                                                                                                     | Method                                                                                                                                                    | Result                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Setup: config tests on the branch head                                                                    | `cd apps/server && node --test 'test/config/*.test.ts'`                                                                                                   | 7 pass, 0 fail                                                                                                                                                     |
| Setup: typecheck of the config tests                                                                      | `cd apps/server && pnpm exec tsc --noEmit -p test/config`                                                                                                 | exit 0                                                                                                                                                             |
| Setup: lint                                                                                               | `pnpm lint`                                                                                                                                               | 335 files, no findings                                                                                                                                             |
| Setup: private terms                                                                                      | `pnpm check:private` and `pnpm check:private --range origin/main..HEAD`                                                                                   | both exit 0                                                                                                                                                        |
| Attack 1: the README's deploy command creates a new Preview without the dashboard base config             | `pnpm --filter @phon/server preview --name sign-in` against the mock, no Preview existing                                                                 | held: pnpm ran `wrangler preview --ignore-base-config --name sign-in`, and the create request was `POST .../previews?ignore_base_config=true` with `name: sign-in` |
| Attack 2: a redeploy of `sign-in` loses the secrets set on it                                             | same command against the mock, the Preview existing with `PCO_CLIENT_ID` and `PCO_CLIENT_SECRET` on its latest deployment                                 | held: the new deployment's `env` sent both as `{ "type": "inherit" }`, and no migration was sent again                                                             |
| Attack 3: the script test stays green on a script that keeps the flag's token and turns the flag off      | four mutated scripts, each deployed against the mock and each run through a copy of `previews.test.ts`                                                    | **broke**: Confirmed Issue 1                                                                                                                                       |
| Attack 4: `wrangler preview secret put` on a Preview that does not exist creates one, off the base config | `printf 'fake-value\n' \| pnpm --filter @phon/server exec wrangler preview secret put PCO_CLIENT_ID --name sign-in` against the mock, no Preview existing | held: one `PATCH .../previews/sign-in/deployments/latest`, then "The Preview "sign-in" was not found", exit 1, no create request                                   |
| Attack 5: `secret put` writes anywhere but the named Preview                                              | same command, the Preview existing                                                                                                                        | held: one `PATCH .../previews/sign-in/deployments/latest` carrying that one secret, and no request to the production Worker's settings or secrets                  |
| Attack 6: the README's delete command is wrong for wrangler 4.161.0                                       | `pnpm --filter @phon/server exec wrangler preview delete --name sign-in --skip-confirmation` against the mock                                             | held: one `DELETE .../previews/sign-in`, no prompt                                                                                                                 |
| Attack 7: the new test passes against the base, where no `preview` script exists                          | copy of `previews.test.ts` beside a `package.json` with the script removed                                                                                | held: red, "package.json has no preview script"                                                                                                                    |
| Attack 8: the test passes when the flag is dropped                                                        | same, script `wrangler preview`                                                                                                                           | held: red, "the preview script drops --ignore-base-config"                                                                                                         |
| Attack 9: the test passes on `--ignore-base-config=false`                                                 | same, script `wrangler preview --ignore-base-config=false`                                                                                                | held: red                                                                                                                                                          |
| Attack 10: the test's comment names a command and a version the installed wrangler does not have          | `pnpm exec wrangler --version`, `pnpm exec wrangler preview base-config secret list --help`, `pnpm exec wrangler preview --help` in `apps/server`         | held: 4.161.0, the command exists, and `--ignore-base-config` is a boolean option of `wrangler preview`                                                            |
| Attack 11: the diff carries a client ID, a secret, the account's `workers.dev` subdomain or an em-dash    | `git diff 1e19002` added lines, searched for 32-character-or-longer tokens, `*.workers.dev` hosts and `—`                                                 | held: no token, every host is `<subdomain>`, no em-dash                                                                                                            |

**Overall:** The branch does what the ticket asks: the script creates a new Preview from `wrangler.jsonc` alone, a redeploy keeps the secrets set on the Preview, the secret and delete commands touch only the named Preview, and the diff holds no credential and no file the production Worker runs. One break is proved, in the new test: it reads the script for the flag's token, so a script that keeps the token and negates it stays green while wrangler creates the Preview from the base config. It needs a deliberate edit to reach, so it is LOW and a follow-up, not a merge blocker.

## Confirmed Issues

### 1. The script test passes on a script that holds `--ignore-base-config` and turns it off — LOW

- **Location:** `apps/server/test/config/previews.test.ts:134-144`
- **Attribution:** introduced. The test and the script arrive in `d1a6722` (phon#55 Sign in to a Preview with a test Planning Center app); `git show 1e19002:apps/server/test/config/previews.test.ts | grep -n 'ignore-base-config'` finds nothing, and `git show 1e19002:apps/server/package.json | grep -n '"preview"'` finds nothing.
- **Real-world trigger:** none plausible. Someone has to edit the `preview` script to add `false`, `--no-ignore-base-config`, `--ignore-base-config=false` or `--ignoreBaseConfig=false` after the flag, and leave the first token in. An edit that removes the flag, or replaces it with `--ignore-base-config=false`, is caught (attacks 8 and 9). **LOW, capped for want of a user path.** Upgrade to MEDIUM if the script ever takes arguments from somewhere other than its own literal text, such as a wrapper script or an expanded variable, since a negation could then arrive without anyone writing it beside the flag. Check with `grep -n '"preview"' apps/server/package.json`: on 2026-12-07 it is the literal `wrangler preview --ignore-base-config`.

**Evidence** — `apps/server/test/config/previews.test.ts:138-143`:

```ts
const script = manifest.scripts?.preview ?? ''
assert.match(script, /^wrangler preview\b/, 'package.json has no preview script')
assert.ok(
  script.split(/\s+/).includes('--ignore-base-config'),
  `the preview script drops --ignore-base-config: ${script}`,
)
```

The assertion asks whether one whitespace-separated token equals `--ignore-base-config`. Wrangler reads the whole argument list with yargs, where a boolean option takes a following `true` or `false` as its value, a `--no-` form negates it, a later occurrence wins, and the camel-case name is the same option.

**Failure mode** — `sh docs/reviews/phon-55/repro/flag-off-test-green.sh` on the branch head prints, and exits 1:

```
flag on   test green  ok      wrangler preview --ignore-base-config
flag off  test green  BROKE   wrangler preview --ignore-base-config false
flag off  test green  BROKE   wrangler preview --ignore-base-config --no-ignore-base-config
flag off  test green  BROKE   wrangler preview --ignore-base-config --ignore-base-config=false
flag off  test green  BROKE   wrangler preview --ignore-base-config --ignoreBaseConfig=false
```

"flag off" is read from the request itself: for each of the four scripts, wrangler 4.161.0 sent `POST /accounts/<id>/workers/workers/phon-server/previews` with no `ignore_base_config` query, which is the request that creates a Preview from the account's base config. The test passed on all four. So the README's sentence at `README.md:284`, "`previews.test.ts` fails when the script drops the flag", holds only for a script that drops the token.

**Recommended fix** — hold the script to its exact text. Each of the four scripts differs from it, and so does any script nobody has thought of yet, which a longer list of forbidden tokens would miss.

```diff
--- a/apps/server/test/config/previews.test.ts
+++ b/apps/server/test/config/previews.test.ts
@@
     const manifest = JSON.parse(await readFile(join(serverRoot, 'package.json'), 'utf8')) as {
       scripts?: Record<string, string>
     }
-    const script = manifest.scripts?.preview ?? ''
-    assert.match(script, /^wrangler preview\b/, 'package.json has no preview script')
-    assert.ok(
-      script.split(/\s+/).includes('--ignore-base-config'),
-      `the preview script drops --ignore-base-config: ${script}`,
-    )
+    assert.equal(manifest.scripts?.preview, 'wrangler preview --ignore-base-config')
   })
```

**Remediation brief**

- **Design intent:** A Preview must take every binding and secret from the `previews` block of `apps/server/wrangler.jsonc`, because the other tests in `previews.test.ts` read only that block: a binding or a secret set in the account's Preview base config (dashboard, or `wrangler preview base-config`) would reach a new Preview without passing through them. Wrangler 4.161.0 merges the base config when it creates a Preview unless the create request carries `ignore_base_config=true`, which only `--ignore-base-config` sets (`createPreview` in `apps/server/node_modules/wrangler/wrangler-dist/cli.js`). The `preview` script in `apps/server/package.json` is the one place the flag lives, and this test is the one guard on it. Correct behaviour: the test is red on every `preview` script whose create request would leave the flag out, and green on the script as it stands.
- **Full surface:** `apps/server/test/config/previews.test.ts:138-143` only. `apps/server/package.json:11` (the script) stays as it is. `README.md:284` stays as it is: its sentence becomes true of more scripts, not fewer. No other file reads the script: `git grep -n 'ignore-base-config'` finds the README, the script and this test.
- **Must preserve:** The test stays red when the script is missing (the base's state) and when the flag is dropped: both follow from the equality, and attacks 7 and 8 above are the cases to re-run. The other six tests of the file and the `serverRoot` constant are untouched, and `cd apps/server && node --test 'test/config/*.test.ts'` still reports 7 passing. The doc comment above the test, which names what the test cannot see, stays word for word. **Dropped on purpose:** the two tailored failure messages (the default message of `assert.equal` prints both strings, which says more), and the tolerance for extra arguments in the script. After the fix, adding any argument to the script fails the test until the expected string changes in the same commit, which is the look this test exists to force.
- **Do not touch:** An argument the caller appends at run time, such as `pnpm --filter @phon/server preview --name x --no-ignore-base-config`, also turns the flag off, and no test of the script can see it. That sits with the limits the test's comment already names (a Preview deployed with `exec wrangler preview`), so it needs no code. The README's `exec wrangler preview secret put` and `exec wrangler preview delete` commands rightly bypass the script: attacks 4, 5 and 6 show neither creates a Preview.
- **Proof:** `sh docs/reviews/phon-55/repro/flag-off-test-green.sh`, from the repo root. It exits 1 now, with the four `BROKE` lines above. After the fix it exits 0: the first line stays `flag on   test green  ok`, and the other four read `flag off  test red    ok`. It copies the current `previews.test.ts` each run, so it tests the fixed file with no edit. It needs `node_modules` installed and takes about 30 seconds.

## Reviewed and Dismissed

- held: attack 1, `pnpm --filter @phon/server preview --name sign-in` against the mock with no Preview existing. The create request carried `ignore_base_config=true` and the name `sign-in`.
- held: attack 2, the same command with the Preview existing and holding both Planning Center secrets. The new deployment inherits both, so a redeploy needs neither again, as the README says.
- held: attack 4, `wrangler preview secret put` on a Preview that does not exist. Wrangler refuses and creates nothing, so the README's secret commands cannot make a Preview off the base config.
- held: attack 5, `wrangler preview secret put` on the existing Preview. One patch to that Preview's latest deployment, nothing sent to production.
- held: attack 6, `wrangler preview delete --name sign-in --skip-confirmation`. One delete of the named Preview, no prompt.
- held: attack 7, the test against a `package.json` with no `preview` script, the base's state. Red.
- held: attack 8, the test against `wrangler preview`. Red.
- held: attack 9, the test against `wrangler preview --ignore-base-config=false`. Red.
- held: attack 10, the installed wrangler is 4.161.0, `wrangler preview base-config secret list` exists, and `--ignore-base-config` is a boolean option of `wrangler preview`.
- held: attack 11, the added lines hold no token of 32 characters or more, no `workers.dev` host but `<subdomain>`, and no em-dash.
- cleared: `secrets.required` in `wrangler.jsonc` refuses the first deploy of a Preview that holds no secrets. `apps/server/node_modules/wrangler/wrangler-dist/cli.js`, `extractConfigBindings`, builds a Preview's bindings from `config.previews` alone, and the required-secrets check (`addRequiredSecretsInheritBindings`) runs only in `wrangler deploy` and `wrangler versions upload`. Attack 1 deployed with no secret and exit 0.
- cleared: a Preview sends Planning Center the production redirect URL. `apps/server/src/sign-in.ts:212` and `apps/server/src/connect.ts:128` build the callback from the request's own origin, so the `sign-in` Preview sends the two URLs the README lists.
- cleared: the branch changes production's sign-in. The diff holds `README.md`, one script line in `apps/server/package.json` and the config test: no file under `apps/server/src`, and no line of `apps/server/wrangler.jsonc`.
- cleared: a caller still deploys a Preview with the old `exec wrangler preview --name` command. `git grep -n 'wrangler preview'` finds deploys only in the README, which now uses the script, and no workflow in `.github/workflows` deploys a Preview.
- cleared: `--name` left off the deploy command. `runPreview` in the same wrangler file falls back to the git branch name, as it did on the base, and the README passes `--name` in every command.
- cleared: `package.json` missing or malformed when the test runs. `apps/server/test/config/previews.test.ts:135` lets `readFile` and `JSON.parse` throw, which fails the test.
- not run: a `secret put` that lands between a redeploy's read of the latest deployment and its upload, which could leave the new secret off the new deployment. Only Cloudflare's API can show whether an unlisted secret is dropped, and one maintainer runs these commands one after another.
- not run: a second branch deployed as `sign-in` whose `migrations` list lacks the tag the Preview already holds. Wrangler would then send every migration again (`getPreviewMigrationsToUpload`), and only the real API can show whether it accepts them. Both branches hold `v1` and `v2` today.
- not run: the `sign-in` URL after a delete and a new deploy, and a delete removing the Preview's secrets and storage. Both are Cloudflare's behaviour, which the mock cannot show. The ticket's proof comment of 2026-12-07 records both on the live account.
- not run: connect and sign-in from a Simulator build. It needs the test app's credentials on a live Preview, which this pass does not hold. The same proof comment records it, with production's `/auth/start` unchanged.
- not run: the Worker on a Preview that holds the client ID and not yet the secret, between the two `secret put` commands. The sign-in code that reads them is unchanged by this branch, and a run needs a live Preview.

## Verdict

One proven break, LOW: the script test stays green on a script that negates `--ignore-base-config` (Confirmed Issue 1). It is a follow-up, not a merge blocker. No MEDIUM-or-higher break was found, so nothing from this pass blocks the merge.
