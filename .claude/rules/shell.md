# The shell

On a Mac the Bash tool runs zsh, and it stays in the folder that the last call left it in.

- **Work from the root, and put a `cd` in a subshell**: `(cd apps/app && npx jest gif)`. A plain `cd apps/app` moves every later call too, so the next `cd apps/app` fails.
- **Brace a variable before a colon**: `git show "${ref}:apps/server/src/worker.ts"`. zsh reads the `:a` of `$ref:apps/...` as a modifier, in quotes too, and `:s` and `:A` alike, so git gets a path that does not exist.
- **macOS has no `timeout`.** Set the Bash tool's own time limit. For one command among several, use `perl -e 'alarm shift; exec @ARGV' 60 <command>`, which ends it after 60 seconds.
