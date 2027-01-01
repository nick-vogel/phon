#!/bin/sh
# SessionStart hook: Claude Code runs what this writes to $CLAUDE_ENV_FILE before each Bash command
# (code.claude.com/docs/en/hooks, "Persist environment variables").
#
# On a Mac the Bash tool runs zsh, which refuses to start a command when an unquoted glob matches no
# file: `grep -rn x --include=*.ts apps` never searches, and says "no matches found", which reads like
# an empty answer. Bash passes such a glob on as it stands, which is what the command was written
# for, so this asks zsh to do the same. Only zsh has the builtin. $ZSH_VERSION would not tell, since a
# bash started from zsh can inherit it.
line='builtin setopt NO_NOMATCH 2>/dev/null || :'
[ -n "$CLAUDE_ENV_FILE" ] || exit 0
# The hook runs again on a resume, a clear and a compaction, and the file stays. The line starts with
# a line break, since another hook may have left the file without one.
grep -qxF "$line" "$CLAUDE_ENV_FILE" 2>/dev/null || printf '\n%s\n' "$line" >>"$CLAUDE_ENV_FILE"
