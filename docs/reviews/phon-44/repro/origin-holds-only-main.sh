#!/bin/sh
# Run from the repo root. Exits 1 when origin holds a head other than main, which AGENTS.md says it does not.
extra=$(git ls-remote --heads origin | grep -v 'refs/heads/main$')
if [ -n "$extra" ]; then echo "origin holds more than main:"; echo "$extra"; exit 1; fi
echo "origin holds only main"
