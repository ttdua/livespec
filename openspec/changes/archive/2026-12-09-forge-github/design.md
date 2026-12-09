## Context

- `ForgePort` (`packages/contracts/src/ports/forge/port.ts`), its contract suite `describeForgeContract` (`packages/contracts/src/testing/forge.ts`) and `InMemoryForge` exist. The in-memory fake defines the expected semantics: issues and pull requests share one number space, issue reads never return pull requests, checks are summarised as `none`, then `failure` > `pending` > `success`, and a squash merge needs an open pull request whose head is the expected sha.
- `@livespec/forge` (from `forge-accounts`) provides `Connection`, `markerLine`, `TokenSource` (cached `token(c)`, forced `fresh(c)`), `KnownTokens`, `redactTokens` and the injected-`fetch` pattern of `createGithubScopes`, including its host-to-API-root rule (`github.com` → `https://api.github.com`, otherwise `https://<host>/api/v3`).
- Composition: `apps/web/src/lib/server/composition/wire.ts` binds `TokenSourceToken`, `ForgeConnectionsToken` and the rest. Tests in `tests/web/composition/` build the app with `wireApp` and `fakeForgeAdapters()`.
- `pull-request.checks-changed` (`packages/contracts/src/events/catalog.ts`) carries a `changeId`. Only `ship-and-merge` knows that id.

## Goals / Non-Goals

**Goals:**
- A `ForgePort` over the GitHub REST API (v3, `X-GitHub-Api-Version: 2022-11-28`) for one connected GitHub account, passing the shared contract suite against recorded exchanges.
- Failure mapping onto the six `ForgeErrorCode`s, rate-limit handling, and recovery from a rejected token.
- A composition-root factory that builds the adapter for a GitHub connection.

**Non-Goals:**
- Gitea (`forge-gitea`). The checks watch, event publishing and stored PR state (`ship-and-merge`). Mapping projects to connections and wiring `read_forge`'s `ProjectForge`. GraphQL. Webhooks. Other people's PRs and reviews.

## Decisions

### D1. Module layout: `packages/forge/src/github/`
The module is split by responsibility, so no single file holds transport, mapping and policy:
- `http.ts`: `GithubHttp`, one request function. It handles auth header, API version, timeout, JSON, failure mapping, rate-limit retry and the token-refresh retry. It also provides pagination limited to the API origin.
- `errors.ts`: the pure status → `ForgeErrorCode` mapper and the rate-limit wait computation.
- `mapping.ts`: pure functions from GitHub JSON to the port types: repository, issue, comment, pull request, check runs and statuses → `CheckSummary`.
- `issues.ts`, `pulls.ts`, `checks.ts`: the `ForgePort` operations for issues and labels, pull requests and merge, and check summaries. Each is a small composition of `GithubHttp` calls and mappers.
- `forge.ts`: `createGithubForge`, which wraps each operation in `traced` and assembles the port.
- `factory.ts`: `createGithubForgeFactory`, which builds a forge for a `Connection`.
The shared `adapters/http.ts` `statusError` is left alone. It serves the scope check, whose rules differ (for example 403 there means `invalid`).
*Alternative:* one class per resource (issues, pulls). Rejected because the port is a single interface and the split by concern above keeps each file small without extra indirection.

### D2. Construction and tokens
`createGithubForge({ connection, marker, tokens, clock, logger, tracer, fetch?, apiBase?, sleep? })`. The `marker` is passed explicitly, as `domain-contracts` › Forge marker line requires. The factory passes `markerLine(connection)`. Each request asks `tokens.token(connection)`, so caching, sharing and expiry stay in `TokenSource`. On a 401 the adapter calls `tokens.fresh(connection)` once and repeats the request once. A second 401 is `unauthorized`. A failed token read returns its own code. *Why:* a token revoked or rotated in `gh` within the 5-minute cache then recovers without user action.

### D3. Endpoint mapping
| Port operation | GitHub REST |
|---|---|
| `listRepositories` | `GET /user/repos?per_page=100&sort=full_name`, all pages. The `RepoRef` host is the connection host |
| `listOpenIssues` | `GET /repos/{o}/{r}/issues?state=open&per_page=100`, all pages, dropping items with `pull_request` |
| `searchIssues` | one `GET /search/issues?q=<text> repo:{o}/{r} is:issue&per_page=50`, first page only |
| `getIssue` | `GET /repos/{o}/{r}/issues/{n}` (an item with `pull_request` → `not-found`) plus `GET …/issues/{n}/comments`, all pages |
| `createIssue` | `POST /repos/{o}/{r}/issues` with `withMarker(marker, body)` and the labels |
| `ensureLabel` | `POST /repos/{o}/{r}/labels`. A 422 whose errors contain `already_exists` → ok, and the existing label is left unchanged |
| `addLabels` | `POST …/issues/{n}/labels` |
| `removeLabel` | `DELETE …/issues/{n}/labels/{name}`. On 404 the issue is read: if it exists → ok (label was absent), else `not-found` |
| `comment` | `POST …/issues/{n}/comments` with the marker (works for issues and pull requests) |
| `closeIssue` | `GET …/issues/{n}` first (a pull request → `not-found`, so a PR is never closed through the issues API), then `PATCH` `{state: "closed", state_reason: "completed"}` |
| `createPullRequest` | `POST …/pulls` with the marker. A 422 "A pull request already exists" → `conflict` |
| `updatePullRequest` | `PATCH …/pulls/{n}`. The body, when present, gets the marker |
| `getPullRequest` | `GET …/pulls/{n}` plus issue comments, all pages. `state` is `merged` when `merged_at` is set |
| `closePullRequest` | `PATCH …/pulls/{n}` `{state: "closed"}` |
| `getChecks` | `GET …/pulls/{n}` for the head sha, then `GET …/commits/{sha}/check-runs?per_page=100` (all pages) and `GET …/commits/{sha}/status?per_page=100` (one page; its `statuses` are used and its combined `state` is ignored, because it reads `pending` when there are no statuses) |
| `squashMerge` | `GET …/pulls/{n}` first: not `open`, or `head.sha` ≠ expected → `conflict` with no merge request. Then `PUT …/pulls/{n}/merge` `{merge_method: "squash", sha, commit_title, commit_message}`. 405 or 409 → `conflict`. The read is needed because recording showed GitHub answers a repeated merge with 200 and the old sha, and a sha that is not 40 hex characters with 422. The `sha` guard on the `PUT` still covers a head that moves between the two requests |
`getChecks` makes several requests but is one adapter call. A per-row UI read never reaches it, because `ship-and-merge` stores the state.
Search returns at most 50 hits with one request (§1b: one call per search text). A picker needs no more.

### D4. Check summary mapping
A check run whose `status` is not `completed` → `pending`. A completed run's `conclusion` `success`, `neutral` or `skipped` → `success`. Every other conclusion → `failure`. A commit status (legacy statuses API) `pending` → `pending`, `success` → `success`, `failure` or `error` → `failure`. Runs and statuses are merged into one list (`name` = run `name` or status `context`; `url` = `html_url` / `target_url`). The summary uses the fake's rule (`none` when empty, else `failure` > `pending` > `success`).

### D5. Failure mapping
| Answer | Code |
|---|---|
| network error, timeout (30 s), non-JSON body where JSON is expected | `unavailable` |
| 401 | `unauthorized` (after the D2 retry) |
| 429, or 403 with `x-ratelimit-remaining: 0` or a `retry-after` header | `rate-limited` (after D6) |
| other 403 | `unauthorized` (the account lacks permission) |
| 404, 410 | `not-found` |
| 405, 409 | `conflict` |
| 422 | `invalid`, except the per-operation cases in D3 |
| ≥ 500 | `unavailable` |
| any other non-2xx | `invalid` |
Messages are fixed text plus the operation, the status and GitHub's `message` field, passed through `redactTokens` with `KnownTokens`. They never contain request headers.

### D6. Rate limits
On a rate-limited answer, the wait is `retry-after` seconds when present, else `x-ratelimit-reset` minus `clock.now()`, else 60 s for a secondary limit without headers. A `retry-after` or reset that does not parse as a number is ignored, and a negative wait counts as 0. When the wait is ≤ 10 s, the adapter sleeps (injected `sleep`, default `Bun.sleep`) and repeats the request once. Otherwise it fails at once with `rate-limited`, and the message names the reset time. Retrying a write is safe because GitHub rejected the request before acting on it. Within one request, the token re-read (D2) and the rate-limit repeat each happen at most once, so a request is sent at most three times. *Why:* a short secondary-limit pause should not surface as a failure, and a long primary-limit wait must not block a request handler.

### D7. Pagination
Follow `Link: rel="next"` only when the URL's origin equals the API root's origin, so the token never goes elsewhere. A `next` link to another origin fails the call with `unavailable`, because a silently partial list could hide a failed check. After 10 pages the reader stops. Lists meant for browsing (repositories, open issues) end at the cap. Lists whose completeness matters (comments, where the contract reads the last one, and check runs, where a missing failure could allow a merge) fail with `unavailable`. `GithubHttp.all` takes `atCap: "truncate" | "fail"`. Requests use `redirect: "error"` as `createGithubScopes` does, so a redirect (for example a renamed repository) fails as `unavailable` instead of sending the token to a new location.

### D8. Observability
Every port method runs in `traced(tracer, "forge.github.<op>", { "forge.host", "forge.repo" })`, so a refused result records `error.code`. Each HTTP request logs at `debug` with method, path template, status and attempt. Logs never contain headers, the token or bodies.

### D9. Recorded exchanges
Test-only code in `packages/forge/test/github/`:
- **Cassette** (`fixtures/github/contract.json`): `{ version: 1, meta: { repo, runId }, exchanges: [{ request: { method, path, body? }, response: { status, headers, body } }] }`. `path` includes the query. Request headers are never stored. Response headers keep only `link`, `retry-after`, `x-ratelimit-remaining`, `x-ratelimit-reset` and `content-type`. Link URLs are kept as recorded.
- **Replayer**: a `fetch` that matches on method + path + canonical JSON body and serves each key's exchanges in recorded order (FIFO per key). An unmatched request fails the test with the request key. It checks that an `Authorization` header is present but never records it.
- **Recorder**: a `fetch` wrapper over the real `fetch` that appends exchanges and writes the cassette at the end. It scrubs every `KnownTokens` value from the bodies before writing.
- **Sandbox setup**: each contract `setup()` creates a fresh head branch `livespec-fixture/<runId>-<n>` with one commit: `GET` base ref, then `POST /git/refs`, then `PUT /contents/<file>` on the new branch. It goes through a `GithubHttp` built on the same recorded `fetch` and token source, so its calls are authenticated and replay repeats them exactly.
- **Replay exhaustion**: a request whose key has no exchange left fails the test. `settleMs` is the same in both modes, so the search test polls the same number of times.
- **Recording hygiene**: the cassette is written to a `.tmp` file, and the record command promotes it only after a green run. Before writing, the recorder keeps only the sandbox repository in `/user/repos` answers and replaces e-mail values (`email` fields) with `redacted@example.invalid`. Record with a dedicated sandbox account where possible. `packages/forge/test/fixtures/**` is excluded from `oxfmt`.
- **Modes**: replay by default (offline, CI). Record when `LIVESPEC_GITHUB_RECORD=1` with `LIVESPEC_GITHUB_SANDBOX=<owner>/<repo>` and `LIVESPEC_GITHUB_USER=<user>`. The token comes from the real `gh` through `createGhCli` + `TokenSource`. Record mode uses a long `settleMs` and `searchTimeoutMs`, because GitHub search indexing lags.
*Alternative:* one cassette per test. Rejected because `describeForgeContract` does not expose the test name to `setup()`. Per-key FIFO keeps the tests independent without it, since each test works on new issue and PR numbers.

### D10. Composition
New `GithubForgeFactoryToken` → `GithubForgeFactory { forConnection(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>> }`, bound as an app-scope singleton from `TokenSourceToken`, `Clock`, `Logger`, `Tracer` and `KnownTokens`. A non-GitHub connection → `invalid`. Adapters are stateless (tokens live in `TokenSource`), so the factory builds a new one each call and caches nothing. `AppAdapters` gains no new field. The global `fetch` is the default.

## Risks / Trade-offs

- [Recording needs a real sandbox repository, a GitHub account and network access] → Record once with an account the user chooses. Replay is offline. The record step is a manual plan step that asks the user for the sandbox before running.
- [Cassette bodies show the recording account's reachable repositories] → Record with a dedicated sandbox account, or one whose repository names are not private. Review the cassette before commit. A test asserts that no fixture contains a GitHub token prefix (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`).
- [GitHub changes its response shape and the cassette goes stale] → The mappers read only the fields they need. Re-record with the record mode.
- [Search caps at 50 hits and repository listing at 10 pages] → Acceptable for pickers and v1. Both are constants.
- [`removeLabel` and `closeIssue` add a read request] → Writes are rare and only after user approval. The extra read keeps the port semantics (idempotent remove, PR never closed as issue).
- [Renamed repositories fail as `unavailable` because redirects are refused] → Safer than following them with a token. The project's stored repository must be updated by the user.

## Migration Plan

Additive. No schema, config or data change. Rollback is reverting the change.

## Open Questions

None.
