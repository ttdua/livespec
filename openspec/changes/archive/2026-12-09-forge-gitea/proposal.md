## Why

`ForgePort` has a GitHub adapter (`forge-github`) but none for Gitea, so a project connected through a `tea` login cannot read issues for Shapings or open, check and merge a change's pull request. `forge-accounts` already discovers and connects Gitea logins and reads their tokens; the Gitea adapter closes the gap so both forges offer the same surface.

## What Changes

- New Gitea REST adapter of `ForgePort` in `@livespec/forge`, one instance per connected Gitea account, calling `<base URL>/api/v1` of the connection:
  - repositories the account can reach;
  - issues: list open, search, get with comments, create, ensure/add/remove labels, comment, close;
  - pull requests: create, update, get with comments, close, check summary from commit statuses, squash merge guarded by the expected head sha, and merge state.
- Every body the adapter writes starts with the connection's marker line.
- The same policies as the GitHub adapter: failure codes, one token re-read on 401, one short rate-limit wait, a 10-page pagination cap that never leaves the connection's base URL, no redirects, a 30-second timeout, `forge.gitea.<op>` spans and logs without tokens, headers or bodies.
- Gitea-specific behaviour: labels are resolved by name to ids and created when missing, since Gitea neither creates labels implicitly nor rejects duplicate names; the merge commit sha is read back from the pull request.
- Test harness: the shared `ForgePort` contract suite runs against recorded Gitea exchanges replayed offline; an opt-in record mode re-records them against a disposable local Gitea container. The cassette replayer and recorder become shared by both forges.
- Composition root: the app scope can build the Gitea `ForgePort` of a connection.

## Capabilities

### New Capabilities
- `forge-gitea`: the Gitea adapter of `ForgePort`: per-connection construction, REST mapping of every port operation, marker on writes, label handling, failure and rate-limit handling, token use, pagination, telemetry, and the recorded-fixture contract run.

### Modified Capabilities
None. The adapter satisfies the existing `domain-contracts` requirements (ForgePort issues, ForgePort pull requests, Forge marker line, Forge failures) and builds on `forge-accounts` (connections, token reads, token cache, marker line) without changing them. `forge-github` requirements are unchanged; moving shared helpers does not alter its behaviour.

## Impact

- `packages/forge`: new `src/gitea/` module and exports; forge-neutral helpers (JSON body parsing, `Link` next detection, rate-limit wait, check summary order) moved from `src/github/` to a shared `src/rest/`; the cassette harness moved from `test/github/` to `test/support/`; new `test/gitea/` harness and `test/fixtures/gitea/` recordings; a record script for the local Gitea container.
- `apps/web/src/lib/server/composition`: a new token and binding for the Gitea forge factory; a new test in `tests/web/composition/`.
- No new dependencies, no schema or migration, no config keys. Recording needs Docker (Kiri) and the `gitea/gitea:1.27.3` image, manual and opt-in only.
- Unblocks nothing new; `ship-and-merge` (#46) can use either forge.
