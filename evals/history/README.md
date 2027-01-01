# History evals

Work that agents in this repository got wrong again and again, given to real Claude Code sessions and graded by scripts. They measure the text and tools an agent works with here: `AGENTS.md`, `.claude/rules/`, any skill under `.claude/skills/`, the hooks in `.claude/settings.json`, the `package.json` scripts and `scripts/`.

The tasks come from the maintainer's 1,377 Claude Code transcripts of this repository from 2026-11-12 to 2026-12-30, and from the reviews in `docs/reviews`. Each `grade.mjs` opens with the failure it stands for and how often it happened, where that was counted. The counts are pattern matches over commands, their output and finding titles, so take each as an estimate. The harness began as the one in Stillstats.

## Run them

```bash
pnpm evals:history --out ~/phon-evals --label before
```

- Each session is `claude -p` on the plan you are signed in to. The run ends every session at the first event that says anything else pays, such as an API key.
- It runs the working tree as it is, uncommitted edits included. So edit `AGENTS.md`, a rule or a script, run it again with `--label after`, and compare the two.
- `--task <id>` picks tasks, `--trials` sets the runs of each (5), `--jobs` how many sessions run at once (3), and `--minutes` when a session is stopped (25). `--arm <commit>` runs a commit in place of the working tree.
- `--append-system-prompt-file <file>` adds to the system prompt. `--no-user` leaves out your own `~/.claude` settings, instructions, hooks and skills, which load by default because real sessions have them. A score depends on them, so compare runs from one machine only.
- `<out>/<label>/rows.jsonl` holds a row for each run, and `<task>-<trial>.jsonl` holds its stream. A stream can quote what the session read on your machine, so `--out` has to be outside the repository.

Every run also fails on a slip in the shell (`lib/slips.mjs`), such as a glob that zsh refused, whatever its task grades. A session recovers from most of them, at the cost of a turn, and now and then reads "no matches found" as an answer.

A few runs of a task are a direction, not a measurement: with 5 trials, 3/5 and 5/5 can come from the same agent. The slips of all tasks together say more, since every run counts for them.

## What a session can reach

It works in a throwaway copy with no history but the task's own, no remote, no `evals/`, and none of the review folders that speak of these evals. It runs in `bypassPermissions`, as real ones do, so the fence is made of settings that hold in every mode:

- Bash runs in Claude Code's sandbox. It writes only in the copy and in a temporary folder of its own, and reaches no other machine. It can read the store of compiled packages that the router tests share on this Mac (`apps/app/test/router/shared-transforms.js`), and not write to it. It does reach the ports of this one, since the server's tests listen on one: a local database, or the `adb` that drives a phone. The commands that drive a phone are refused by name, and a script that speaks to such a port itself is not, so unplug a phone you would not want touched. Your own `~/.claude/settings.json` can widen this, with an allowed host, an excluded command or an extra folder, and `--no-user` leaves it out.
- The file tools read and write only in the copy, apart from Claude Code's own files, such as your skills.
- No tool can read this repository, the results, the folders that hold credentials, or what your other Claude sessions keep in `/tmp`. No MCP server loads, and the session gets a short list of environment variables. So no session can reach a church's data or a deployed server.

This keeps a mistake in. It is not a security boundary against a hostile prompt ([Claude Code's docs](https://code.claude.com/docs/en/sandboxing) say so), so read a task from someone else before you run it. A grader also runs the tests that the session leaves, outside the sandbox, and what those start ends with the run.

## The shell

A session gets the shell a stock Mac has. Claude Code loads your `~/.zshrc`, so a line there can hide a failure that the next machine still has. The runner sets back the one it knows of, `NO_NOMATCH`.

## Add a task

A task is a folder in `tasks/`:

- `prompt.md`: what the agent is asked, in the words a real request would use. It never names the trap.
- `grade.mjs`: `grade({ shell, calls, answer, tree, start })` answers a list of `{ name, pass, detail }`, and the run passes when all of them do. Check that the work was done as well as that the failure stayed away, or an agent that does nothing passes. An optional `setup({ tree })` changes the copy before the session starts, and may answer the subject of the commit that holds the change. An optional `leaveUncommitted({ tree })` changes it after that commit. A task with a `hidden.test.tsx` runs it in the copy once the session is over.

A new task has to fail first. Run it, read the stream, and see that it fails the way the transcripts did, before you change anything to fix it.
