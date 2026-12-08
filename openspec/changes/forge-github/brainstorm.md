## Design Summary

`forge-github` adds the GitHub adapter of `ForgePort` (`packages/contracts/src/ports/forge/port.ts`) to `@livespec/forge`. One adapter instance serves one connected GitHub account (a `Connection` from `forge-accounts`) and is built with that account's marker line (`markerLine`, `forge-accounts` › Marker line). The token comes from the existing `TokenSource` on every call, so the cached-token rules of `forge-accounts` (Token read on demand, Token cache, Tokens never at rest) apply unchanged.

Scope, settled by issue #32 and not reopened here:

- Repositories the account can reach; issues: list open, search, get with comments, create, labels (ensure, add, remove), comment, close.
- Pull requests: create (the caller supplies the standard description), update, get, close; CI check summary; squash merge guarded by the expected head sha; merge state.
- The marker line on every body written (issue, comment, pull request create and update).
- Rate-limit handling.
- UI cost rule (`30-platform.md` §1b): an issue search is one forge call per search text; reading a pull request's checks is one adapter call.

Existing requirements this change builds on and does not alter:

- `domain-contracts` › ForgePort issues, ForgePort pull requests, Forge marker line, Forge failures: the adapter must pass `describeForgeContract` and map failures only to the six `ForgeErrorCode`s.
- `forge-accounts` › Token read on demand, Token cache, Tokens never at rest, Marker line.
- `domain-contracts` › Domain event catalog: `pull-request.checks-changed` keeps its shape. The adapter does not publish it: the event carries a `changeId` the adapter does not know, so `ship-and-merge` (#46) polls `getChecks` and publishes and stores the state. This change only guarantees the single-call read it needs.

Acceptance (settled): the adapter passes the `ForgePort` contract suite against recorded fixtures, and every write starts with the marker line.

## Alternatives Considered

### Alternative A: Recorded HTTP exchanges replayed through an injected `fetch` (chosen)
- **Approach**: the adapter talks to the GitHub REST API through an injected `fetch`. The contract suite runs against a replayer that serves exchanges recorded once against a real sandbox repository; an opt-in record mode (environment variable plus a sandbox repo) re-records them.
- **Pros**: tests the real request and response shapes GitHub returns; deterministic and offline in CI; matches the existing `createGithubScopes` pattern (injected `fetch`, `statusError`).
- **Cons**: fixtures go stale if GitHub changes its API; recording needs a sandbox repo and a token; recorded files must be scrubbed of tokens.
- **Why not chosen**: chosen.

### Alternative B: A stateful fake GitHub HTTP server
- **Approach**: hand-written in-process server emulating the REST endpoints the adapter calls.
- **Pros**: no recording step; easy to add edge cases.
- **Cons**: tests the adapter against our own guess of GitHub, not GitHub; a large second implementation to maintain; does not meet "recorded fixtures".
- **Why not chosen**: fails the settled acceptance criterion and duplicates `InMemoryForge`.

### Alternative C: Drive the `gh` CLI (`gh api`, `gh pr merge`)
- **Approach**: shell out to `gh` for every operation, as `forge-accounts` does for token reads.
- **Pros**: `gh` handles auth and pagination.
- **Cons**: one process per call (slow for lists and polling), output parsing, the active-account problem `forge-accounts` already solved with explicit token reads, and harder to record and replay.
- **Why not chosen**: slower and harder to test; the token from `TokenSource` plus REST is simpler.

## Agreed Approach

Alternative A: a REST adapter over an injected `fetch`, tokens from `TokenSource`, marker from `markerLine`, tested by the shared contract suite against recorded exchanges, plus focused unit tests for the parts the suite does not reach (rate limits, failure mapping, pagination, scrubbing of recorded tokens).

## Key Decisions

- The adapter is GitHub only; Gitea is `forge-gitea` (#33). GitHub Enterprise hosts use the same host-to-API-root rule as `createGithubScopes`.
- Rate limits: a rate-limited answer whose reset is near is waited out and retried once; otherwise the call fails with `rate-limited`. Exact limits go in the design.
- The adapter never publishes domain events and never stores forge state; `ship-and-merge` owns the checks watch and the `pull-request.checks-changed` event.
- Composition: the composition root gets a way to build a `ForgePort` for a GitHub connection. Wiring a project's forge into `read_forge` (`ProjectForge`) is left to the change that maps projects to connections.
- Recorded fixtures never contain a token or the `Authorization` header.

## Open Questions

None. The issue lists no open questions; the design above confirms it.
