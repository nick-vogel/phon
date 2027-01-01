# The shell

On a Mac the Bash tool runs zsh, and it stays in the folder that the last call left it in.

- **Work from the root, and put a `cd` in a subshell**: `(cd apps/app && pnpm exec jest dead-connection)`. A plain `cd apps/app` moves every later call too, so the next `cd apps/app` fails.
- **Brace a variable before a colon**: `git show "${ref}:apps/server/src/worker.ts"`. zsh reads the `:a` of `$ref:apps/...` as a modifier, in quotes too, and `:s` and `:A` alike, so git gets a path that does not exist.
- **macOS has no `timeout`.** Set the Bash tool's own time limit, and give a command that may hang a call of its own.
