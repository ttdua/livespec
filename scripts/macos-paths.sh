#!/usr/bin/env bash
# Print `macos=true` when the pull request (`<base sha>...<head sha>`) changes a path the macOS
# tests cover, else `macos=false`.
set -euo pipefail

base="${1:?usage: macos-paths.sh <base sha> <head sha>}"
head="${2:?usage: macos-paths.sh <base sha> <head sha>}"

# `--no-renames` also lists where a moved file came from.
changed="$(git diff --name-only --no-renames "$base...$head" -- \
  packages/session-pool/ \
  packages/repo-git/ \
  packages/contracts/src/ports/agent-session/ \
  tests/os/ \
  .github/ \
  scripts/without-git-env.sh \
  scripts/macos-paths.sh \
  Taskfile.yml \
  package.json \
  bun.lock)"

if [ -n "$changed" ]; then echo "macos=true"; else echo "macos=false"; fi
