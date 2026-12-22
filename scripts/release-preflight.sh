#!/usr/bin/env bash
# Release preflight for pi-acp: proves a pushed tag is releasable.
#
# Usage: release-preflight.sh <tag> <sha>
# Env:   GH_TOKEN, GITHUB_REPOSITORY (for `gh api`), GITHUB_OUTPUT (optional)
# Checks, in order: tag-format, on-main, crate-version, e2e-ok.
# Success: writes `prerelease=<true|false>` to $GITHUB_OUTPUT (stdout when unset), exit 0.
# Failure: `preflight: <check> failed: <detail>` on stderr, exit 1.
set -euo pipefail

TAG_PREFIX="pi-acp-v"

fail() {
  echo "preflight: $1 failed: $2" >&2
  exit 1
}

check_tag_format() {
  local tag=$1
  [[ $tag =~ ^pi-acp-v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] \
    || fail tag-format "'$tag' does not match ${TAG_PREFIX}<semver>"
}

check_on_main() {
  local sha=$1
  git merge-base --is-ancestor "$sha" refs/remotes/origin/main \
    || fail on-main "$sha is not reachable from origin/main"
}

check_crate_version() {
  local version=$1 crate
  crate=$(cargo metadata --no-deps --format-version 1 \
    | jq -r '.packages[] | select(.name == "pi-acp") | .version')
  [[ $version == "$crate" ]] \
    || fail crate-version "tag version $version differs from crate version $crate"
}

check_e2e_ok() {
  local sha=$1 state
  state=$(gh api "repos/$GITHUB_REPOSITORY/commits/$sha/check-runs?check_name=e2e-ok" \
    | jq -r '[.check_runs[] | select(.status == "completed")] | sort_by(.completed_at) | last | .conclusion // "missing"')
  [[ $state == "success" ]] || fail e2e-ok "latest completed e2e-ok on $sha is $state"
}

main() {
  local tag=${1:?usage: release-preflight.sh <tag> <sha>} sha=${2:?usage: release-preflight.sh <tag> <sha>}
  local version=${tag#"$TAG_PREFIX"}
  check_tag_format "$tag"
  check_on_main "$sha"
  check_crate_version "$version"
  check_e2e_ok "$sha"
  local prerelease=false
  [[ $version == *-* ]] && prerelease=true
  echo "prerelease=$prerelease" >> "${GITHUB_OUTPUT:-/dev/stdout}"
}

main "$@"
