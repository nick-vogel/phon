# Tell agents what the shell does with cd, refs and timeout

It stands in for an issue. It is the second fix that `pnpm evals:history` measured, after Nick asked on 2026-12-31 for the failures that come back in this repository's agent history to be fixed and scored.

## 1. What should change, and why?

Three commands fail on a Mac in ways an agent does not expect, by the count of `evals/history/lib/slips.mjs` over the 1,377 transcripts of this repository from 2026-11-12 to 2026-12-30: `timeout`, which macOS lacks (101 times in 100 transcripts), `$ref:apps/...`, which zsh reads as a modifier (49 in 42), and a second `cd` into a folder the shell is already in (28 in 20). A short rule in `.claude/rules/shell.md` says what to write instead.

## 2. How will we know it works?

- [ ] Each command that the rule recommends does what the rule says, in the zsh a session gets.
- [ ] Runs of `pnpm evals:history` have fewer of these three slips with the rule than without it, and no task scores lower.

## 3. What must stay true?

- The rule is short, since every session in this repository loads it.
- It does not repeat what the SessionStart hook in `.claude/hooks/session-shell.sh` already takes care of.
- Active checks stay as they are.

## 4. What is the risk?

Low: one text file for agents. The harm to look for is advice that is wrong, or that makes an agent slower.
