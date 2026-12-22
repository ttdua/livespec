#!/usr/bin/env bash
# Run a command with every GIT_* variable unset.
#
# Git exports GIT_DIR, GIT_INDEX_FILE and GIT_WORK_TREE to hooks. A test that spawns git and
# inherits them runs `git init`, `git commit` and friends against the hook's repository instead
# of its temp one. Test tasks go through this wrapper so no such variable reaches a test.
set -euo pipefail

unset_args=()
while IFS= read -r name; do
  unset_args+=("-u" "$name")
done < <(compgen -e | grep '^GIT_' || true)

exec env ${unset_args[@]+"${unset_args[@]}"} "$@"
