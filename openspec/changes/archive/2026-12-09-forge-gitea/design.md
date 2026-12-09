## Context

- `ForgePort` (`packages/contracts/src/ports/forge/port.ts`), its contract suite `describeForgeContract` (`packages/contracts/src/testing/forge.ts`) and `InMemoryForge` define the semantics: issues and pull requests share one number space, issue reads never return pull requests, labels named in a write are created when missing (`issue-store.ts` `#attach`), checks summarise as `none`, then `failure` > `pending` > `success`, and a squash merge needs an open pull request at the expected head.
- `forge-github` (`packages/forge/src/github/`) is the reference layout: `http.ts` transport (auth, retries, failures, pagination), `errors.ts` failure rules, `mapping.ts`, `issues.ts`/`pulls.ts`/`checks.ts` operations, `forge.ts` (spans), `factory.ts`; a cassette harness in `packages/forge/test/github/`; `GithubForgeFactoryToken` bound in `apps/web/src/lib/server/composition/wire.ts`.
- `forge-accounts` stores a Gitea `Connection` with `host` (authority with port), `user`, `teaLogin` and `baseUrl` (origin plus any path prefix, no trailing slash). `TokenSource.token(c)` reads the tea login's token (cached 5 min), `fresh(c)` re-reads it.
- Gitea 1.27.3 API facts (checked in the Gitea source): auth header `Authorization: token <t>`; list pages use `page` and `limit` (server cap `MAX_RESPONSE_ITEMS`, default 50) and a `Link` header built from the server's `ROOT_URL`; `GET …/issues/{n}/comments` is not paginated; labels on create are ids, `POST …/issues/{n}/labels` accepts names but silently drops unknown ones; label names are not unique (a second create succeeds); a duplicate pull request is 409; merge is `POST …/pulls/{n}/merge` answering 200 with an empty body, 405 when not mergeable (already merged, work in progress, conflict check running) and 409 when the head moved; commit status states are `pending`, `success`, `error`, `failure`, `warning`, `skipped`.

## Goals / Non-Goals

**Goals:**
- A `ForgePort` over the Gitea REST API (`<baseUrl>/api/v1`) for one connected Gitea account, passing the shared contract suite against recorded exchanges.
- The same failure codes, token retry, rate-limit, redirect, timeout and telemetry policies as `forge-github`.
- A composition-root factory that builds the adapter for a Gitea connection.

**Non-Goals:**
- Refactoring the GitHub transport into a shared one (brainstorm, Alternative B). Forgejo-specific behaviour beyond what Gitea 1.27 shares. Org-level labels. The checks watch, events and stored PR state (`ship-and-merge`). Mapping projects to connections. Webhooks.

## Decisions

### D1. Shared pure helpers in `packages/forge/src/rest/`
Moved from `github/` unchanged in behaviour, imported by both adapters:
- `failures.ts`: `statusCode`, `isRateLimited`, `rateLimitWaitMs`, `SHORT_WAIT_MS` (today `github/errors.ts`). The status table already fits Gitea (401/403 → `unauthorized`, 404/410 → `not-found`, 405/409 → `conflict`, 422 and other → `invalid`, ≥ 500 → `unavailable`).
- `json.ts`: `parseJson`, `messageOf` (today private in `github/http.ts`).
- `links.ts`: `nextLink(headers)` (today private in `github/http.ts`).
- `summary.ts`: `summarise(checks)` (today in `github/mapping.ts`).
`github/` re-imports them; its tests move with them. No GitHub behaviour or spec changes. *Why:* the brainstorm's "share pure helpers, keep transports separate".

### D2. Module layout: `packages/forge/src/gitea/`
Same split as `github/`: `http.ts` (`GiteaHttp`), `mapping.ts`, `issues.ts`, `labels.ts`, `pulls.ts`, `checks.ts`, `forge.ts` (`createGiteaForge`, spans `forge.gitea.<op>`), `factory.ts` (`createGiteaForgeFactory`), `paths.ts`, `index.ts`. `labels.ts` is separate because label resolution is the main Gitea-specific logic.

### D3. Construction, API root and tokens
`createGiteaForge({ connection, marker, tokens, knownTokens, clock, logger, tracer, fetch?, sleep?, timeoutMs? })`. The API root is `${connection.baseUrl}/api/v1`. The factory refuses a connection whose `forge` is not `gitea` or that has no `baseUrl` with `invalid`. Each request sends `Authorization: token <t>` from `tokens.token(connection)`, `Accept: application/json`, `redirect: "error"`, a 30 s timeout. A 401 reads `tokens.fresh(connection)` once and repeats once; at most one rate-limit repeat; at most three sends (same as `forge-github` D2/D6). Rate limits use the shared rules (D1); Gitea itself sends none by default, but a proxy in front may answer 429.

### D4. Pagination built on the base URL
`GiteaHttp.all` requests `page=1,2,…` with `limit=50` on the API root itself and uses the answer's `Link` only to learn whether a `rel="next"` page exists; it never requests the URL from the header. *Why:* Gitea builds `Link` from its configured `ROOT_URL`, which behind a proxy can differ from the base URL the user logged in with; following it would either break pagination or send the token to another origin. Building the URL keeps every request on the connection's base URL by construction. 10-page cap: repositories and open issues truncate; labels, statuses and anything whose completeness matters fail with `unavailable`. *Alternative:* follow the link like GitHub and fail on another origin. Rejected because a valid server behind a proxy would fail every second page.

### D5. Endpoint mapping
| Port operation | Gitea REST (under `/api/v1`) |
|---|---|
| `listRepositories` | `GET /user/repos`, all pages, truncate at cap. `RepoRef.host` = connection host |
| `listOpenIssues` | `GET /repos/{o}/{r}/issues?state=open&type=issues`, all pages, truncate; items with a non-null `pull_request` dropped |
| `searchIssues` | one `GET /repos/{o}/{r}/issues?state=all&type=issues&q=<text>&limit=50`, first page only |
| `getIssue` | `GET …/issues/{n}` (non-null `pull_request` → `not-found`) plus one `GET …/issues/{n}/comments` |
| `createIssue` | resolve labels (D6), then `POST …/issues` with `withMarker`, the label ids |
| `ensureLabel` | list labels; absent → `POST …/labels` `{name, color: "#rrggbb", description}`; present → nothing |
| `addLabels` | resolve labels (D6), then `POST …/issues/{n}/labels` `{labels: ids}` |
| `removeLabel` | `GET …/issues/{n}` (404 → `not-found`); label not on it → ok; else `DELETE …/issues/{n}/labels/{id}` |
| `comment` | `POST …/issues/{n}/comments` with the marker (issues and pull requests) |
| `closeIssue` | `GET …/issues/{n}` (pull request → `not-found`, no write), then `PATCH` `{state: "closed"}` |
| `createPullRequest` | `POST …/pulls` `{head, base, title, body: withMarker}`; 409 → `conflict` |
| `updatePullRequest` | `PATCH …/pulls/{n}` with only the given fields, body with the marker; then comments |
| `getPullRequest` | `GET …/pulls/{n}` plus comments. `state` = `merged` when `merged` is true |
| `closePullRequest` | `PATCH …/pulls/{n}` `{state: "closed"}` |
| `getChecks` | `GET …/pulls/{n}` for `head.sha`, then `GET …/commits/{sha}/status`, all pages (fail at cap); its `statuses` are used, its combined `state` ignored |
| `squashMerge` | guard read `GET …/pulls/{n}` (not open or `head.sha` ≠ expected → `conflict`, no merge request); `POST …/pulls/{n}/merge` `{do: "squash", merge_title_field, merge_message_field, head_commit_id}`; 405/409 → `conflict`; then `GET …/pulls/{n}` and return `merge_commit_sha` (missing → `unavailable`) |

Every path segment (owner, name, label id, sha) is encoded with `encodeURIComponent`.
The merge body uses the JSON tags of Gitea 1.27.3 `MergePullRequestForm` (`services/forms/repo_form.go`): `do`, `merge_title_field`, `merge_message_field`, `head_commit_id`; the form's `UnmarshalJSON` also accepts the legacy `Do`/`MergeTitleField` names, which the adapter does not use.

### D6. Label resolution
`resolveLabels(names)`: one paginated read of the repository labels (fail at cap), map name → id (the first id by ascending id when names repeat), create each missing name with color `#ededed` (`InMemoryForge`'s default), return the ids in the given order. `createIssue` with no labels skips the read. *Why:* Gitea needs ids on create and silently drops unknown names on add, while the port and the fake create missing labels. A label is created before the issue write, so a write failing afterwards (for example an unknown issue on `addLabels`) can leave a new, unused label; this is harmless and matches GitHub, which also creates labels on add.

### D7. Mapping
- Issue: `number`, `title`, `body`, `state`, label names, `html_url`; comments: `id` as string, `user.login`, `body`, `created_at`.
- Pull request: `number`, `title`, `body`, `head.ref`, `base.ref`, `head.sha`, `merged` → `merged`, else `state`; `html_url`.
- Commit status: `pending` → `pending`; `success`, `skipped` → `success`; `error`, `failure`, `warning` → `failure` (Gitea's own combine rule counts `warning` as failure). `name` = `context`, `url` = `target_url` when non-empty. Summary via shared `summarise`.

### D8. Failure messages and telemetry
Messages are fixed text plus the operation, the status and Gitea's `message`, passed through `redactTokens` with `KnownTokens`, never headers. Every port method runs in `traced(tracer, "forge.gitea.<op>", { "forge.host", "forge.repo" })`; a thrown mapper error becomes `unavailable`. Each attempt logs at `debug` with operation, method, path (no query), status and attempt.

### D9. Recorded exchanges
- The cassette harness moves from `test/github/cassette.ts` to `test/support/cassette.ts` and becomes forge-neutral: `Cassette<M>` with forge-specific `meta`, the kept response headers (`link`, `retry-after`, `x-ratelimit-*`, `x-total-count`, `content-type`) and a `hygiene` hook. GitHub keeps its file format and fixtures (`/user/repos` filter and e-mail scrub stay GitHub hygiene).
- Gitea cassette `test/fixtures/gitea/contract.json`, `meta: { baseUrl, host, repo, user, runId, baseBranch }`. Gitea hygiene: keep only the sandbox repository in `/api/v1/user/repos` answers, replace `email` values with `redacted@example.invalid`.
- Sandbox branch per contract setup: one `POST …/contents/fixtures/<runId>-<n>.txt` with `{content, message, branch: baseBranch, new_branch}` creates the head branch and its commit in one request.
- Record mode: `packages/forge/scripts/record-gitea.ts` (run with `bun`) starts `gitea/gitea:1.27.3` on Docker (Kiri) on a free local port with `INSTALL_LOCK` and SQLite, creates user `livespec` via `gitea admin user create`, an access token via `gitea admin user generate-access-token --scopes all --raw`, and repository `livespec/sandbox` (`auto_init`, branch `main`); then runs the contract test with `LIVESPEC_GITEA_RECORD=1`, `LIVESPEC_GITEA_BASE_URL`, `LIVESPEC_GITEA_USER`, `LIVESPEC_GITEA_REPO` and `LIVESPEC_GITEA_TOKEN`; promotes `contract.json.tmp` only after a green run; removes the container in every case. The token reaches the test only through the environment and a `TokenSource` stub that registers it in `KnownTokens`, so the recorder scrubs it.
- Record mode pauses 2 s after each write so the issue indexer catches up; `settleMs` for the search test is the same in both modes.

### D10. Composition
`GiteaForgeFactoryToken` → `GiteaForgeFactory { forConnection(c): Result<ForgePort, DomainError<ForgeErrorCode>> }`, an app-scope singleton from `TokenSourceToken`, `Clock`, `Logger`, `Tracer` and `KnownTokens`, beside `GithubForgeFactoryToken`. Stateless; no new `AppAdapters` field.

## Risks / Trade-offs

- [Gitea label names are not unique, so two concurrent `ensureLabel` calls can create the same name twice] → Writes are rare and user-approved; resolution picks the lowest id, so behaviour stays deterministic.
- [A pull request created moments before a merge can answer 405 while Gitea's conflict check runs] → Mapped to `conflict` like other not-mergeable answers; `ship-and-merge` merges only after checks pass, long after creation. Record mode's write pause avoids it during recording.
- [Org-level labels with the same name are ignored; a repository label is created instead] → Acceptable for v1; labels are livespec's own `livespec:<change>` labels.
- [Search depends on Gitea's issue indexer, which lags after a write] → Same polling as the GitHub contract run; one request per call for the UI cost rule.
- [Recording needs Docker and pulls `gitea/gitea:1.27.3`] → Manual, opt-in; replay is offline and needs neither. The container and its token are discarded after recording.
- [Moving shared helpers touches `github/`] → Pure moves with their tests; the GitHub contract replay must stay green.

## Migration Plan

Additive. No schema, config or data change. Rollback is reverting the change.

## Open Questions

None.
