# Give an agent's shell the globs its commands expect

It stands in for an issue. It is the first fix that `pnpm evals:history` measured, after Nick asked on 2026-12-31 for the failures that come back in this repository's agent history to be fixed and scored.

## 1. What should change, and why?

On a Mac, Claude Code's Bash tool runs zsh. zsh starts no command that has an unquoted glob no file matches, so `grep -rn x --include=*.ts apps` never searches. It says "no matches found", which reads like an empty answer. It happened 917 times in 532 of the 1,377 transcripts of this repository from 2026-11-12 to 2026-12-30. A SessionStart hook sets the one zsh option that passes such a glob on as it stands, as bash does.

## 2. How will we know it works?

- [ ] In a session's zsh, a command whose glob matches no file runs, and so does the rest of its line.
- [ ] The same line changes nothing in bash, which a Linux session uses.
- [ ] Started twice, as on a resume, the hook leaves one line.
- [ ] The dead glob is gone from the runs of `pnpm evals:history`, and no task scores lower.

## 3. What must stay true?

- The hook writes only to the file Claude Code names in `$CLAUDE_ENV_FILE`. Nobody's own startup files change.
- It never fails a session, also where that variable is not set.
- Active checks stay as they are.

## 4. What is the risk?

Low. It adds `.claude/settings.json`, which every Claude Code session in this repository loads. The harm to look for is a session that no longer starts, or a shell that acts differently in any way but this one.
