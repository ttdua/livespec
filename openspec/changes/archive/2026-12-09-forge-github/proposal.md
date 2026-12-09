## Why

`ForgePort` exists only as a contract and an in-memory fake, so nothing in the workbench can read issues for Shapings or open, watch and merge a change's pull request on GitHub. `forge-accounts` now provides connected GitHub accounts, tokens and the marker line, which unblocks a real GitHub adapter, and `ship-and-merge` (#46) is waiting for it.

## What Changes

- New GitHub REST adapter of `ForgePort` in `@livespec/forge`, one instance per connected GitHub account (github.com and GitHub Enterprise hosts):
  - repositories the account can reach;
  - issues: list open, search, get with comments, create, ensure/add/remove labels, comment, close;
  - pull requests: create, update, get with comments, close, check summary, squash merge guarded by the expected head sha, and merge state.
- Every body the adapter writes starts with the connection's marker line.
- Rate-limit handling: a short wait is waited out and the call retried once; a long one fails with `rate-limited`.
- A rejected token is re-read once from the account's `TokenSource` before the call fails with `unauthorized`.
- Pagination follows only links on the API origin, with a 10-page cap. Every operation runs in a `forge.github.<op>` span, and logs never carry tokens, headers or bodies.
- Calls stay cheap for the UI: an issue search is one GitHub request, and a check summary is one adapter call. The adapter publishes no events and stores no forge state. `ship-and-merge` owns `pull-request.checks-changed`.
- Test harness: the shared `ForgePort` contract suite runs against recorded GitHub exchanges, replayed offline. An opt-in record mode re-records them against a sandbox repository. Recordings never contain a token.
- Composition root: the app scope can build the GitHub `ForgePort` of a connection.

## Capabilities

### New Capabilities
- `forge-github`: the GitHub adapter of `ForgePort`: per-connection construction, REST mapping of every port operation, marker on writes, failure and rate-limit handling, token use, and the recorded-fixture contract run.

### Modified Capabilities
None. The adapter satisfies the existing `domain-contracts` requirements (ForgePort issues, ForgePort pull requests, Forge marker line, Forge failures) and builds on `forge-accounts` (token reads, token cache, marker line) without changing them.

## Impact

- `packages/forge`: new `src/github/` module and exports. New test harness under `packages/forge/test/github/` with recorded fixtures under `packages/forge/test/fixtures/github/`.
- `apps/web/src/lib/server/composition`: a new token and binding for the GitHub forge factory. New test in `tests/web/composition/`.
- No new dependencies, no schema or migration, no config keys. The adapter uses the global `fetch` and the existing `TokenSource`, `Clock`, `Logger` and `Tracer`.
- Unblocks `ship-and-merge` (#46). `forge-gitea` (#33) can follow the same layout.
