## Design Summary

`forge-gitea` adds the Gitea adapter of `ForgePort` (`packages/contracts/src/ports/forge/port.ts`) to `@livespec/forge`, with the same surface as the GitHub adapter of `forge-github` (#32, merged). One adapter instance serves one connected Gitea account (a `Connection` from `forge-accounts` with `forge: "gitea"`, its `baseUrl` and tea login) and is built with that connection's marker line (`markerLine`). The token comes from the existing `TokenSource` on every call, so the tea-login token rules of `forge-accounts` apply unchanged.

Scope, settled by issue #33 and not reopened here:

- The same `ForgePort` operations as `forge-github`, through the Gitea REST API (`/api/v1`): reachable repositories; issues (list open, search, get with comments, create, ensure/add/remove labels, comment, close); pull requests (create, update, get with comments, close, check summary, squash merge guarded by the expected head sha, merge state).
- The marker line on every body written; the same failure codes, token-retry, rate-limit, pagination-origin, redirect and telemetry policies as GitHub, so callers see one behaviour whatever the forge.
- Acceptance (settled): the adapter passes the `ForgePort` contract suite against recorded fixtures.

Existing requirements this change builds on and does not alter:

- `domain-contracts` › ForgePort issues, ForgePort pull requests, Forge marker line, Forge failures: the adapter must pass `describeForgeContract` and use only the six `ForgeErrorCode`s.
- `forge-accounts` › Connections, Connection references (host, base URL and tea login come from the stored record), Token read on demand (Gitea token from the tea login), Token read failures, Token cache, Tokens never at rest, Marker line.
- `forge-github`: its requirements stay GitHub-only. Policies shared with Gitea are restated in the new `forge-gitea` spec rather than moved, so this change modifies no existing capability.

Gitea facts that shape the build (found while reading the Gitea API and pi-livespec `src/forge/gitea*.ts`):

- Checks on Gitea are commit statuses only (Gitea Actions report through them); there are no check runs.
- Labels are attached and removed by id, and Gitea never creates a label implicitly, unlike GitHub and `InMemoryForge`.
- The merge endpoint answers without the merge commit sha; it is read back from the pull request.
- A duplicate pull request is answered 409, not 422.
- The issues API also returns pull requests, as on GitHub, so the same "never an issue" guards are needed.

## Alternatives Considered

### Alternative A: A `gitea/` module mirroring `github/`, sharing only pure helpers (chosen)
- **Approach**: new `packages/forge/src/gitea/` with its own transport, mapping and operation files in the layout of `github/`. Pure, forge-neutral pieces that would otherwise be copied (check summary order, rate-limit wait, `Link` parsing, cassette replay/record) move to a shared place used by both.
- **Pros**: each adapter reads top to bottom against its own API; Gitea quirks (label ids, statuses only, merge sha read-back) stay local; no behaviour change for GitHub beyond moved code; one cassette harness for both forges.
- **Cons**: two transports with similar retry loops; touching `github/` imports to share helpers.
- **Why not chosen**: chosen.

### Alternative B: One generic REST transport parameterised per forge
- **Approach**: refactor `createGithubHttp` into a forge-neutral transport (auth scheme, API root, page parameters as options) and build both adapters on it.
- **Pros**: one retry and pagination implementation.
- **Cons**: reshapes a just-merged, verified adapter; option flags for every difference (Bearer vs `token`, `per_page` vs `limit`, error-body shapes) make the shared code harder to read; risk of regressing GitHub's recorded behaviour.
- **Why not chosen**: larger blast radius than the gain; can be done later once both adapters are stable.

### Alternative C: Port pi-livespec `GiteaTransport`/`gitea.ts` as is
- **Approach**: copy the pi-livespec classes and wrap them.
- **Pros**: proven against real Gitea servers.
- **Cons**: throws `ForgeError` with different codes instead of returning `Result`; owns its token lookup (bypasses `TokenSource`); its port surface (versions, reviews, drafts) differs from `ForgePort`.
- **Why not chosen**: conflicts with the `Result`/`TokenSource` contracts; it is reused as a reference for endpoints and Gitea quirks, not as code.

## Agreed Approach

Alternative A: a Gitea REST adapter over an injected `fetch`, token from `TokenSource`, marker from `markerLine`, tested by the shared contract suite replayed from recorded Gitea exchanges, plus focused unit tests for what the suite does not reach (failure mapping, retries, pagination, label ids, status mapping, merge sha read-back).

## Key Decisions

- Behaviour parity with GitHub is the default: where Gitea allows the same policy (failure codes, one token re-read on 401, one short rate-limit wait, same-origin pagination with a 10-page cap, no redirects, 30 s timeout, spans and logs without tokens), it is the same; differences are only where the Gitea API forces them.
- Labels named in `createIssue` or `addLabels` that do not exist yet are created with the default color, matching GitHub and `InMemoryForge`.
- Fixtures are recorded against a disposable local Gitea container (run on Kiri, same version as the user's server, 1.27.3) set up by a script, not against a real server, so no private repository or e-mail reaches the cassette. *My call; recording is a manual, opt-in step as for GitHub.*
- Composition: the app scope gets a Gitea forge factory beside the GitHub one; wiring a project's forge into `read_forge` stays with the change that maps projects to connections, as for GitHub.
- The adapter never publishes domain events and never stores forge state (`ship-and-merge` owns the checks watch), as for GitHub.

## Open Questions

None. The issue lists no open questions; the design above confirms it.
