# Pre-PR review: phon#48 Worker Previews run with test resources only (adversarial)

**Branch:** `phon-48-worker-previews` vs `main` (merge-base `c98ad3922d29140678e3147311d6c2097405b54a`, Merge pull request #56)
**Reviewed at:** HEAD `99af3a08475cec92a6c92856945d411fe60efd79` (phon#48 Code review 3: readFlag's parameter is named for the vars it reads), 9 files total, +222 / −8
**Reviewed against:** nick-vogel/phon#48 acceptance criteria, `AGENTS.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-05
**Reviewer:** Claude Sonnet 5.5 (medium), adversarial pass

## What was verified and how

| Check                                                                                            | Method                                                           | Result                                                                                                                 |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Setup: full suite on head                                                                        | `pnpm test`                                                      | held: 40 vitest files / 929 tests and 6 `node --test` config tests pass                                                |
| Setup: typecheck                                                                                 | `pnpm --filter @phon/server typecheck` (three tsc projects)      | held: clean                                                                                                            |
| Setup: production deploy unchanged                                                               | `pnpm --filter @phon/server build` (`wrangler deploy --dry-run`) | held: production bindings list is unchanged, `previews` block adds none; EMAIL, `phon-images`, three limits, flag true |
| Attack 1: Preview R2 entry sets `preview_bucket_name: "phon-images"` beside a test `bucket_name` | mutated copy of `wrangler.jsonc`, test logic run against it      | not run as a break: the config test stays green (see dismissed)                                                        |
| Attack 2: `namespace_id` given as the number `1761` (production's)                               | mutated copy, same run                                           | held: wrangler's own validation rejects a non-string, the test goes red                                                |
| Attack 3: send-email with `destination_address` and a second allowed address                     | mutated copy, same run                                           | held: wrangler rejects the pair, the test goes red                                                                     |
| Attack 4: send-email restricted by `destination_address` plus `allowed_sender_addresses`         | mutated copy, same run                                           | held: still one phon.chat destination, test green, correct                                                             |
| Attack 5: Preview flag as the string `"true"`                                                    | mutated copy, same run                                           | held: test green, and the Worker's `readFlag` also reads a non-boolean as off, so the Preview behaves off              |
| Attack 6: uppercase bucket name                                                                  | mutated copy, same run                                           | held: wrangler's bucket-name validation rejects it                                                                     |
| Attack 7: production bucket name plus a `jurisdiction`                                           | mutated copy, same run                                           | held: test goes red with "IMAGES names phon-images, a production bucket"                                               |
| Attack 8: extra var `KLIPY_API_KEY` in the Preview `vars`                                        | mutated copy, same run                                           | held, by design: vars are outside the binding check and the flag check; test green                                     |
| Attack 9: email lookalike `previews@phon.chat.evil.com`                                          | mutated copy, same run                                           | held: test goes red                                                                                                    |
| Attack 10: `CLOUDFLARE_ENV=staging` while reading the config                                     | node script calling `unstable_readConfig`                        | held: wrangler warns and reads the config, no throw                                                                    |

**Overall:** No attack produced a wrong result that an executed run shows. The config test goes red on each tested way to point a Preview at production's bucket name, namespace, wider email list or a typed-wrong value, and the production deploy bindings are byte-for-byte what they were. Two gaps could not be proven without deploying, and the brief forbade that: they are named under Reviewed and Dismissed.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: attack 2, a numeric `namespace_id` equal to production's, run as a mutated config through the test's logic. Wrangler rejects it, so the test fails.
- held: attack 3, `destination_address` beside `allowed_destination_addresses`, same run. Wrangler rejects the pair.
- held: attack 4, a sender-only restriction beside one `destination_address`, same run. The test passes and the result is right.
- held: attack 5, the string `"true"` for the flag, same run. The test and the Worker's `readFlag` agree: both read it as off.
- held: attack 6, an uppercase bucket name, same run. Wrangler's bucket-name validation rejects it.
- held: attack 7, `phon-images` with a jurisdiction, same run. The bucket test goes red.
- held: attack 8, a secret named in the Preview `vars`, same run. The tests do not inspect it and the ticket does not ask them to; a var left out reads as unset by design (`apps/server/test/config/previews.test.ts` comment above `bindingNames`).
- held: attack 9, an `@phon.chat.evil.com` address, same run. The anchored pattern rejects it.
- held: attack 10, `CLOUDFLARE_ENV` set to a name with no environment, node script. Reading the config warns and does not throw.
- not run: `preview_bucket_name` on the Preview's R2 entry set to `phon-images` while `bucket_name` stays `phon-images-preview`. The test checks `bucket_name` only, and the mutated config passes it. Wrangler's `convertConfigToBindings` at `wrangler-dist/cli.js:33251` prefers `preview_bucket_name` when `usePreviewIds` is set, and the test's own `bindingNames` helper reads the bindings that way. No executed run shows `wrangler preview` honoring it, and proving that needs a deploy, which this pass may not make. If a Preview does honor it, the bucket test should compare `preview_bucket_name ?? bucket_name`.
- not run: `wrangler preview` also merges the account's Preview base config unless `--ignore-base-config` is passed (`wrangler preview --help`). The README's deploy command omits the flag, so a base config set in the dashboard could add a non-test binding the config test never sees. No base config can be read here without Cloudflare access, and a deploy is out of scope. The check is `wrangler preview base-config` on the account, or adding the flag to the README command.
- cleared: `apps/server/src/flags.ts:26`, `readFlag(vars, name)` is called with `env` at `apps/server/src/gifs.ts:42` and `apps/server/src/flags.ts:35`, and the typecheck passes, so the narrower parameter type breaks no caller.
- cleared: `apps/server/vitest.config.ts:30`, the `test/config/**` exclude keeps vitest from loading the Node-only test; `pnpm test` shows 40 vitest files and the 6 config tests each run once.

## Verdict

No proven break. The two `not run` items are follow-ups to check on the account, not merge blockers: the `preview_bucket_name` comparison in the bucket test, and whether the README's `wrangler preview` command should carry `--ignore-base-config` so the "test resources only" promise holds whatever the account's base config says.
