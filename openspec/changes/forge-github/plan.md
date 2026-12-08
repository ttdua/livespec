# forge-github Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/forge-github/spec.md` and `design.md`.

**Goal:** A GitHub REST adapter of `ForgePort` in `@livespec/forge`, passing the shared contract suite on recorded exchanges and wired into the composition root.

**Architecture:** `packages/forge/src/github/` holds four parts with one job each: a transport (`http.ts`, which covers auth, retries, failures and pagination), pure failure rules (`errors.ts`), pure JSON mappers (`mapping.ts`), and the port methods (`forge.ts`) composed from them. A test-only cassette `fetch` (`packages/forge/test/github/`) replays recorded GitHub exchanges for `describeForgeContract`. The composition root binds a factory that builds one adapter per GitHub connection.

**Tech Stack:** TypeScript on Bun (`bun test`), global `fetch`, `@livespec/contracts` (`ForgePort`, `traced`, `Clock`, `Logger`, `Tracer`, fakes), `@livespec/forge` (`TokenSource`, `KnownTokens`, `markerLine`, `redactTokens`). No new dependency.

## Global Constraints

- Bun only; exact versions; no new dependency. Code, comments and commits in English.
- Every body written (issue, comment, PR create, PR update with a body) is `withMarker(marker, body)`.
- Failure codes only: `not-found`, `unauthorized`, `conflict`, `invalid`, `rate-limited`, `unavailable`.
- API root: `github.com` → `https://api.github.com`; other host → `https://<host>/api/v3`. Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`. `redirect: "error"`. Timeout 30 000 ms.
- Rate limit: wait ≤ 10 000 ms → sleep and retry once. Otherwise `rate-limited`. Without headers the wait is 60 000 ms.
- Pagination: `per_page=100`, same-origin `rel="next"` only (a foreign origin → `unavailable`), max 10 pages. Repositories and open issues truncate at the cap. Comments and check runs fail with `unavailable` past the cap. Search: `per_page=50`, one request. Combined status: one request `per_page=100`, and its `state` field is ignored.
- Per request: at most one token re-read and one rate-limit repeat, so at most three sends.
- Tokens, request headers and bodies never appear in logs, spans, failure messages or fixtures.
- Follow `coding-standards` and `ddd-standards` (adapter layer: no business rules beyond the port semantics). TDD: failing test first.

## Review Focus

- Labels and branch names with `/`, `:` or spaces in a path segment (`livespec:x`) → every path segment is `encodeURIComponent`-encoded. Pinned in Task 3 (`removeLabel` encodes `livespec:x`).
- Search text with quotes or GitHub qualifiers (`is:pr`) → the text is sent as given inside `q`, and `repo:` and `is:issue` are always appended, so results stay limited to the repo's issues. Pinned in Task 3.
- An empty answer body (204 on `DELETE`/`PUT`) → treated as success with no JSON parse. Pinned in Task 1.
- A comment list longer than one page on `getIssue` → every page is read, so the last comment is the newest. Pinned in Task 3.
- A `Link` header pointing to another origin (GitHub Enterprise misconfiguration) → not followed, and the call fails with `unavailable`. Pinned in Task 1.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `FetchFn` | new | `(input: string \| URL \| Request, init?: RequestInit) => Promise<Response>` (avoids bun's `typeof fetch` extras such as `preconnect`) | yes |
| `GithubForgeOptions` | new | `{ readonly connection: Connection; readonly marker: string; readonly tokens: TokenSource; readonly knownTokens: KnownTokens; readonly clock: Clock; readonly logger: Logger; readonly tracer: Tracer; readonly fetch?: FetchFn; readonly apiBase?: (host: string) => string; readonly sleep?: (ms: number) => Promise<void>; readonly timeoutMs?: number }`. `fetch` defaults to `globalThis.fetch` **looked up at call time**. `timeoutMs` defaults to 30 000 | yes (`@livespec/forge`) |
| `createGithubForge` | new | `(opts: GithubForgeOptions) => ForgePort` | yes |
| `GithubForgeFactory` | new | `interface { forConnection(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>> }` (non-GitHub → `invalid`) | yes |
| `createGithubForgeFactory` | new | `(deps: Omit<GithubForgeOptions, "connection" \| "marker">) => GithubForgeFactory`, marker = `markerLine(c)` | yes |
| `githubApiBase` | new | `(host: string) => string` (Global Constraints rule) | yes |
| `GithubRequest` | new | `{ readonly op: string; readonly method: "GET" \| "POST" \| "PATCH" \| "PUT" \| "DELETE"; readonly path: string; readonly query?: Readonly<Record<string, string>>; readonly body?: unknown; readonly expect?: readonly number[] }`. `path` is already encoded. A status in `expect` is returned as an answer instead of a failure | internal |
| `GithubAnswer<T>` | new | `{ readonly status: number; readonly headers: Headers; readonly body: T }` (`body` is `undefined` for an empty body) | internal |
| `GithubHttp` | new | `interface { request<T>(r: GithubRequest): Async<GithubAnswer<T>, ForgeErrorCode>; all<T>(r: GithubRequest, opts: { readonly atCap: "truncate" \| "fail"; readonly items?: (body: unknown) => readonly T[] }): Async<readonly T[], ForgeErrorCode> }`. `items` defaults to the body as an array (for example `(b) => b.check_runs` for check runs). A body that `items` cannot read → `unavailable`. A `next` link on another origin → `unavailable`. At 10 pages: `truncate` returns the items read so far, `fail` → `unavailable` | internal |
| `createGithubHttp` | new | `(opts: Omit<GithubForgeOptions, "marker" \| "tracer">) => GithubHttp` | internal |
| `statusCode` | new | `(status: number, headers: Headers) => ForgeErrorCode` (D5 table, non-2xx only) | internal |
| `isRateLimited` / `rateLimitWaitMs` | new | `(status: number, headers: Headers) => boolean` / `(headers: Headers, now: Date) => number` | internal |
| GitHub mappers | new | `toRepository(host, json)`, `toIssueSummary(json)`, `toIssue(json, comments)`, `toComment(json)`, `toPullRequest(json, comments)`, `isPullRequestItem(json)`, `toCheckRuns(runs, statuses)`, `summarise(checks: readonly CheckRun[]): CheckSummary` | internal |
| `GithubForgeFactoryToken` | new | `token<GithubForgeFactory>("GithubForgeFactory")` in `apps/web/.../tokens.ts` | internal to app |
| Cassette file | new | `{ "version": 1, "meta": { "repo": "<owner>/<name>", "host": "github.com", "user": "<user>", "runId": "<string>", "baseBranch": "main" }, "exchanges": [{ "request": { "method", "path", "body"? }, "response": { "status", "headers": { "link"?, "retry-after"?, "x-ratelimit-remaining"?, "x-ratelimit-reset"?, "content-type"? }, "body"? } }] }`. `path` includes the query string | test-only |
| Record mode env | new | `LIVESPEC_GITHUB_RECORD=1`, `LIVESPEC_GITHUB_SANDBOX=<owner>/<repo>`, `LIVESPEC_GITHUB_USER=<user>` (test-only, not `AppConfig`) | test-only |

---

## Task 1: GitHub HTTP transport — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/forge/src/github/errors.ts`, `packages/forge/src/github/errors.test.ts`
- Create: `packages/forge/src/github/http.ts`, `packages/forge/src/github/http.test.ts`
- Create: `packages/forge/src/github/test-support.ts` (scripted `fetch`: a queue of `{ status, headers?, body? }` answers or `"hang"` (resolves only on `signal` abort, rejecting with the abort reason), recording each request's URL, method, headers, `redirect` option and body)

**Interfaces:**
- Consumes: `TokenSource`, `KnownTokens`, `redactTokens`, `Connection` (`@livespec/forge`); `Clock`, `Logger` (`@livespec/contracts`).
- Produces: `FetchFn`, `statusCode`, `isRateLimited`, `rateLimitWaitMs`, `githubApiBase`, `GithubRequest`, `GithubAnswer`, `GithubHttp`, `createGithubHttp`, and `scriptedFetch(answers)` → `{ fetch, requests }` for Task 3.

- [ ] **Step 1: Failing tests in `errors.test.ts`**: `statusCode` gives 401 → `unauthorized`, 403 (remaining `5`, no `retry-after`) → `unauthorized`, 404/410 → `not-found`, 405/409 → `conflict`, 422/418 → `invalid`, 500/502 → `unavailable`. `isRateLimited` is true for 429, for 403 + `x-ratelimit-remaining: 0`, and for 403 + `retry-after: 1`. `rateLimitWaitMs` gives `retry-after: 3` → 3000, `x-ratelimit-reset` = now+900 s → 900 000, neither → 60 000, a reset in the past → 0, and `retry-after: Wed, 21 Oct 2026 07:28:00 GMT` (not a number) falls back to the reset, or to 60 000 without one.
- [ ] **Step 2:** Run `bun test packages/forge/src/github/errors.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `errors.ts` per the Contracts table.
- [ ] **Step 4:** Run the test → PASS.
- [ ] **Step 5: Failing tests in `http.test.ts`** (scripted fetch, `FakeTokenSource` built inline as `{ token, fresh, clear }` counting calls, `ManualClock`, recorded `sleep`):
  - `github.com` request goes to `https://api.github.com/repos/acme/app/issues`. Host `ghe.example` goes to `https://ghe.example/api/v3/...`. Headers carry `Authorization: Bearer t1`, `Accept`, `X-GitHub-Api-Version: 2022-11-28`, and the request uses `redirect: "error"`.
  - 204 with an empty body → ok, `body` `undefined`.
  - A status in `expect` (404) → ok answer with status 404.
  - Every request is sent with `redirect: "error"`, and a `fetch` that throws (how `redirect: "error"` surfaces a 301, or a network error) → `unavailable`. A scripted `fetch` cannot perform a real redirect, so the test asserts the option and the thrown error.
  - `"hang"` with `timeoutMs: 20` → `unavailable`.
  - 502 → `unavailable`.
  - Non-JSON body on 200 → `unavailable`.
  - 403 `x-ratelimit-remaining: 0` with a reset before the clock's time, then 200 → ok, `sleep` called with 0.
  - 401, then 429 `retry-after: 1`, then 200 → ok after three sends. 401, 429, 429 → `rate-limited` after three sends.
  - 401 then 200 → ok. `fresh` called once, second request carries the fresh token. 401 twice → `unauthorized`, two requests. A token read failure `unauthorized` → `unauthorized`, zero requests.
  - 429 `retry-after: 3` then 200 → ok, `sleep` called with 3000. 403 remaining `0` reset now+900 s → `rate-limited`, one request, `sleep` not called. 429 twice with `retry-after: 1` → `rate-limited`, two requests.
  - 422 whose `message` contains the token `t1` (in `knownTokens`) → failure message contains `***` and not `t1`.
  - `all`: two pages linked by `Link: <https://api.github.com/...&page=2>; rel="next"` → items of both pages. A `next` on `https://evil.example` → `unavailable` after one request. Eleven linked pages with `truncate` → ten requests and the items of ten pages. With `fail` → `unavailable`. `items: (b) => b.check_runs` over two pages of `{ total_count, check_runs }` → the runs of both pages.
  - Recording logger: after a 401-twice call no record's fields contain `t1`. Records carry `op`, `method`, `status`, `attempt` and no body or headers.
- [ ] **Step 6:** Run `bun test packages/forge/src/github/http.test.ts` → FAIL.
- [ ] **Step 7:** Implement `createGithubHttp` in `http.ts`: `FetchFn`, `githubApiBase`, URL building (`apiBase + path + ?query`), one `send(token)` attempt with `AbortSignal.timeout`, then a small loop that allows one token refresh and one rate-limit retry. Keep the attempt, the retry policy and the pagination in separate functions (no god function). Messages are `GitHub <op> answered <status>: <message>`, redacted.
- [ ] **Step 8:** Run both test files → PASS. Run `bun run lint` → clean.
- [ ] **Step 9:** Commit `feat(forge): GitHub HTTP transport with token refresh, rate limits and pagination`.

---

## Task 2: GitHub response mapping — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/forge/src/github/mapping.ts`, `packages/forge/src/github/mapping.test.ts`

**Interfaces:**
- Consumes: port types from `@livespec/contracts` (`ForgeRepository`, `ForgeIssue`, `ForgeIssueSummary`, `ForgeComment`, `PullRequest`, `CheckRun`, `CheckSummary`).
- Produces: the mappers in the Contracts table. Raw JSON types are local `type`s with only the fields read (`GhIssue`, `GhComment`, `GhPull`, `GhRepo`, `GhCheckRun`, `GhStatus`).

- [ ] **Step 1: Failing tests**:
  - `toRepository("github.com", {owner:{login:"acme"}, name:"app", default_branch:"main", private:true})` → `{ repo: { host:"github.com", owner:"acme", name:"app" }, defaultBranch:"main", private:true }`.
  - `toIssue` maps `number`, `title`, `body` (`null` → `""`), `state`, label names (string or `{name}` items), `html_url` and comments. `toComment` maps `id` (to string), `user.login`, `body`, `created_at` → `Date`.
  - `isPullRequestItem({pull_request:{}})` true, `{}` false.
  - `toPullRequest` → `head.ref`, `base.ref`, `head.sha`, and `state` `merged` when `merged_at` is set, `closed` when closed without it, `open` otherwise.
  - Checks: runs `completed/success`, `completed/neutral`, `completed/skipped` → `success`. `in_progress` and `queued` → `pending`. `completed/failure`, `timed_out`, `cancelled`, `action_required`, `startup_failure`, `stale` → `failure`. Statuses `pending`/`success`/`failure`/`error` → `pending`/`success`/`failure`/`failure`. `name` comes from `name` / `context`, `url` from `html_url` / `target_url`.
  - `summarise([])` → `{state:"none", checks:[]}`. Success + in_progress → `pending`. Success + status error → `failure`. Only skipped → `success`.
- [ ] **Step 2:** Run `bun test packages/forge/src/github/mapping.test.ts` → FAIL.
- [ ] **Step 3:** Implement `mapping.ts`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(forge): map GitHub issues, pull requests and checks to ForgePort types`.

---

## Task 3: GitHub ForgePort adapter — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/forge/src/github/issues.ts` (repository list, issue reads and writes, labels, comments), `packages/forge/src/github/pulls.ts` (pull request create/update/get/close, squash merge), `packages/forge/src/github/checks.ts` (check summary)
- Create: `packages/forge/src/github/forge.ts` (assembles the port, wraps each operation in `traced`), `packages/forge/src/github/forge.test.ts`
- Create: `packages/forge/src/github/factory.ts`, `packages/forge/src/github/factory.test.ts`
- Create: `packages/forge/src/github/index.ts` (exports `createGithubForge`, `GithubForgeOptions`, `createGithubForgeFactory`, `GithubForgeFactory`, `githubApiBase`)
- Modify: `packages/forge/src/index.ts` (add `export * from "./github/index.ts";`)

**Interfaces:**
- Consumes: Task 1 `createGithubHttp`, `scriptedFetch`; Task 2 mappers; `traced` (`@livespec/contracts/app`); `withMarker`, `domainError`, `err`, `ok`.
- Produces: `createGithubForge`, `createGithubForgeFactory` (Contracts).

- [ ] **Step 1: Failing tests in `forge.test.ts`, issue reads** (scripted fetch, repo `github.com/acme/app`):
  - `listRepositories` → `GET /user/repos?per_page=100&sort=full_name`, two linked pages merged, mapped with host `github.com`, default branch and `private`. Eleven pages → ten requests (truncate).
  - `listOpenIssues` → `GET /repos/acme/app/issues?state=open&per_page=100`. An item with `pull_request` is dropped. Two linked pages are merged.
  - `searchIssues(repo, 'login "x"')` → exactly one request, `GET /search/issues` with `q` = `login "x" repo:acme/app is:issue` and `per_page=50`. Items with `pull_request` are dropped.
  - `getIssue(repo, 7)` → issue + every comment page (two linked pages merged; eleven pages → `unavailable`). A `pull_request` item → `not-found`. A 404 → `not-found`.
  - A recording tracer (local helper, as in `packages/contracts/src/app/traced.test.ts`) shows span `forge.github.getIssue` with `forge.host` `github.com`, `forge.repo` `acme/app` and `error.code` `not-found`.
- [ ] **Step 2:** Run `bun test packages/forge/src/github/forge.test.ts` → FAIL.
- [ ] **Step 3:** Implement the four reads in `issues.ts` (as functions of `(http, …)`), and `createGithubForge` in `forge.ts` wrapping each in `traced(tracer, "forge.github.<op>", attrs, () => …)`. A shared `repoPath(repo)` encodes `owner` and `name`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Failing tests, issue writes**:
  - `createIssue` → `POST /repos/acme/app/issues` with body `{title, body: "M\n\nB", labels}`, mapped from the answer.
  - `ensureLabel` 201 → ok. 422 with `errors:[{code:"already_exists"}]` → ok and no further request. 422 other → `invalid`.
  - `addLabels` → `POST .../issues/7/labels` `{labels:[...]}`.
  - `removeLabel(repo, 7, "livespec:x")` → `DELETE .../issues/7/labels/livespec%3Ax`. A 404 followed by issue `GET` 200 → ok. A 404 followed by issue `GET` 404 → `not-found`.
  - `comment` → `POST .../issues/7/comments` body `"M\n\nC"`, mapped comment. `comment(repo, 9, "C")` on a pull request number posts to `.../issues/9/comments` with the marker.
  - `closeIssue` → `GET` issue, then `PATCH` `{state:"closed", state_reason:"completed"}`. A `pull_request` item → `not-found` and no `PATCH` sent.
- [ ] **Step 6:** Run → FAIL. Implement in `issues.ts`. Run → PASS.
- [ ] **Step 7: Failing tests, pull requests**:
  - `createPullRequest` → `POST .../pulls` `{title, body:"M\n\nP", head, base}`, mapped with comments `[]`. A 422 with message containing `A pull request already exists` → `conflict`.
  - `updatePullRequest` with only `title` → `PATCH` body has no `body` key. With `body: "Q"` → `"M\n\nQ"`. Returns the mapped PR (comments read).
  - `getPullRequest` → `GET .../pulls/9` + issue comments of 9. `merged_at` set → `merged`. Eleven comment pages → `unavailable`.
  - `closePullRequest` → `PATCH .../pulls/9` `{state:"closed"}`.
  - `getChecks` → `GET .../pulls/9`, then `GET .../commits/<sha>/check-runs?per_page=100` (all pages, `fail` at cap), then `GET .../commits/<sha>/status?per_page=100`. The summary comes from `summarise`. No runs and a status answer `{state:"pending", statuses:[]}` → `none`. Eleven check-run pages → `unavailable`.
  - `squashMerge(repo, 9, {expectedHeadSha:"abc", title:"T", message:"M"})` → `GET .../pulls/9` (open, head `abc`), then `PUT .../pulls/9/merge` `{merge_method:"squash", sha:"abc", commit_title:"T", commit_message:"M"}` → `{sha:"def"}` from an answer `{sha:"def", merged:true}`. 405 → `conflict`. 409 → `conflict`. A read answering `closed` + `merged_at` → `conflict` with no `PUT`. A read with head `abc` and expected `not-the-head` → `conflict` with no `PUT`. (Revised after recording: GitHub answers a repeated merge with 200 and a malformed sha with 422.)
- [ ] **Step 8:** Run → FAIL. Implement in `pulls.ts` and `checks.ts` (`getChecks` uses `http.all(…, { atCap: "fail", items: (b) => b.check_runs })`). Run → PASS.
- [ ] **Step 9: Failing tests in `factory.test.ts`**: `forConnection` of `github:github.com:bob` builds a forge whose `createIssue` sends body `🤖 Written by the livespec agent on behalf of @bob.\n\nB`. `forConnection` of a Gitea connection → `invalid`.
- [ ] **Step 10:** Implement `factory.ts` and `index.ts`, and export from `packages/forge/src/index.ts`. Run `bun test packages/forge` and `bun run typecheck` → PASS.
- [ ] **Step 11:** Commit `feat(forge): GitHub adapter of ForgePort`.

---

## Task 4: Recorded exchanges harness — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/forge/test/github/cassette.ts`, `packages/forge/test/github/cassette.test.ts`
- Create: `packages/forge/test/github/sandbox.ts`

**Interfaces:**
- Consumes: `redactTokens` (`packages/forge/src/domain/redact.ts`), `GithubHttp` and `FetchFn` (Task 1), the global `fetch`.
- Produces: `type Cassette` (Contracts file format); `replayFetch(c: Cassette): FetchFn` (FIFO per key; an exhausted or unknown key throws naming method and path; a request without `Authorization` throws); `recordingFetch(inner: FetchFn, meta: Cassette["meta"], tokens: () => readonly string[], options?: { settleWritesMs?: number; sleep?: (ms: number) => Promise<void> }): { fetch: FetchFn; cassette(): Cassette }` (after the answer to any non-GET request it waits `settleWritesMs`, default 0; record mode uses 3000) (`cassette()` scrubs tokens, keeps only `meta.repo` in `/user/repos` bodies, and replaces `email` values with `redacted@example.invalid`); `loadCassette(path)`, `saveCassette(path, c)`; `fixtureMode(env): { kind: "replay" } | { kind: "record"; host; owner; name; user }`; `createSandbox({ http: GithubHttp, repo, baseBranch, runId }): { nextHeadBranch(): Promise<string> }` (each call: `GET /repos/{o}/{r}/git/ref/heads/<base>`, `POST /repos/{o}/{r}/git/refs` `{ref:"refs/heads/livespec-fixture/<runId>-<n>", sha}`, `PUT /repos/{o}/{r}/contents/fixtures/<runId>-<n>.txt` `{message, content: base64("<n>"), branch}`, all through the authenticated `http`).

- [ ] **Step 1: Failing tests in `cassette.test.ts`**:
  - Replay serves two exchanges with the same key in recorded order (FIFO). A third request with that key throws.
  - `cassette()` keeps only the sandbox repository in a `/user/repos` body and replaces `email` values.
  - Matching ignores JSON key order in the request body.
  - An unmatched request throws `Error` naming `POST /repos/acme/app/issues`.
  - The recorder stores no request headers, keeps only the five allowed response headers, and replaces a token found in a response body with `***`.
  - A request without `Authorization` makes replay throw.
- [ ] **Step 2:** Run `bun test packages/forge/test/github/cassette.test.ts` → FAIL.
- [ ] **Step 3:** Implement `cassette.ts`, then `sandbox.ts` (`fixtureMode` reads the three env vars and throws a clear error when `LIVESPEC_GITHUB_RECORD=1` is set without the other two).
- [ ] **Step 4:** Run → PASS. Run `bun run typecheck` (`packages/*/test` is included) → PASS.
- [ ] **Step 5:** Commit `test(forge): cassette replay and record fetch for GitHub exchanges`.

---

## Task 5: Contract run on recorded fixtures — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Very Hard
**Blocked by:** Task 3, Task 4

**Files:**
- Create: `packages/forge/src/github/contract.test.ts`
- Create: `packages/forge/test/fixtures/github/contract.json` (recorded)
- Create: `packages/forge/test/github/fixture-scan.test.ts`
- Modify: `.oxfmtrc.json` (add `packages/forge/test/fixtures/**` to `ignorePatterns`)
- Modify: `.gitignore` (add `packages/forge/test/fixtures/github/*.tmp`)

**Interfaces:**
- Consumes: `describeForgeContract` (`@livespec/contracts/testing`), `systemClock` and `noopLogger`, `noopTracer` (`@livespec/contracts/system`), `FakeTeaLogins` (`@livespec/forge/testing`), `createGithubForge`, `createGithubHttp`, `replayFetch`, `recordingFetch`, `createSandbox`, `fixtureMode`, `createGhCli`, `createTokenSource`, `createKnownTokens`, `markerLine`.
- Produces: the committed cassette.

- [ ] **Step 1:** Write `contract.test.ts`. In replay mode, load the cassette, take `meta` for repo, user and runId, use a static `TokenSource` returning `"replay-token"` and `sleep` resolving at once. In record mode: one `knownTokens = createKnownTokens()`; `tokens = createTokenSource({ gh: createGhCli({ knownTokens }), tea: new FakeTeaLogins(), clock: systemClock, logger: noopLogger, knownTokens })`; `fetch = recordingFetch(globalThis.fetch, meta, () => knownTokens.list(), { settleWritesMs: 3000 })`; `runId = Date.now().toString(36)`. The connection is `{ ref: "github:<host>:<user>", forge: "github", host, user, connectedAt: new Date(0) }`. `bun:test` hooks cannot see test results, so `afterAll` writes `packages/forge/test/fixtures/github/contract.json.tmp`, and the record command promotes it only after a green run. The sandbox `http` and the forge share the same `fetch` and token source. `setup()` returns `{ forge, repo, marker: markerLine({user}), headBranch: await sandbox.nextHeadBranch(), baseBranch: meta.baseBranch, settleMs: 60_000 }` in both modes (equal `settleMs` keeps the search poll count the same). Call `describeForgeContract("GitHub", setup, { searchTimeoutMs: 90_000 })`. One shared forge per file, so FIFO order follows test order.
- [ ] **Step 2:** Write `fixture-scan.test.ts`: every file under `packages/forge/test/fixtures/github/` contains no `authorization` key, no match for `/\b(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]+/`, and no e-mail address other than `redacted@example.invalid` or GitHub `noreply` addresses. Add the fixtures path to `.oxfmtrc.json`.
- [ ] **Step 3: Manual record step (needs the user).** Escalate to the parent/user for: a sandbox repository `<owner>/<repo>` on `github.com` with default branch `main`, **no CI workflows or required checks**, and issues enabled; and the `gh` user to record with. Then run `LIVESPEC_GITHUB_RECORD=1 LIVESPEC_GITHUB_SANDBOX=<owner>/<repo> LIVESPEC_GITHUB_USER=<user> bun test --timeout 120000 packages/forge/src/github/contract.test.ts && mv packages/forge/test/fixtures/github/contract.json.tmp packages/forge/test/fixtures/github/contract.json`. Expected: all contract tests PASS and the cassette is promoted. On failure, delete the `.tmp` file. Add `*.tmp` under the fixtures path to `.gitignore`. Known flakes: a squash merge right after PR creation may get 405 while GitHub computes mergeability, rapid writes may hit a secondary rate limit longer than 10 s, and `GET /issues?state=open` may not yet list an issue created just before it. On either, re-run the record. Do not add retries to the adapter for them.
- [ ] **Step 4:** Inspect `contract.json` for personal data the filters missed (names, private repository names). If there is any, ask the user before committing.
- [ ] **Step 5:** Run `bun test packages/forge` with no record env vars set (replay mode; `replayFetch` is injected, so no request reaches the network) → every contract test and the fixture scan PASS.
- [ ] **Step 6:** Commit `test(forge): GitHub adapter passes the ForgePort contract on recorded exchanges`.

---

## Task 6: Composition root — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts` (add `GithubForgeFactoryToken`)
- Modify: `apps/web/src/lib/server/composition/wire.ts` (bind after `TokenSourceToken`)
- Create: `tests/web/composition/github-forge.test.ts`

**Interfaces:**
- Consumes: `createGithubForgeFactory`, `GithubForgeFactory`; `TokenSourceToken`, `TracerToken`; `a.clock`, `a.logger`, `a.forge.knownTokens`.
- Produces: `GithubForgeFactoryToken`.

- [ ] **Step 1: Failing test** modelled on `tests/web/composition/forge-tokens.test.ts`: `wireApp` with `fakeForgeAdapters()`, gh account `bob` with token `ghp_test`, connect `github:github.com:bob`. Resolve `GithubForgeFactoryToken`. The first test asserts that `forConnection` of the bob connection is ok and that `forConnection` of a connected Gitea account is `invalid`. The wired factory uses the global `fetch`, so the second test calls `createIssue` through the wired factory on a scripted global `fetch` (`spyOn(globalThis, "fetch")`, restored after) and checks the body starts with `🤖 Written by the livespec agent on behalf of @bob.` and the `Authorization` header is `Bearer ghp_test`.
- [ ] **Step 2:** Run `bun test tests/web/composition/github-forge.test.ts` → FAIL.
- [ ] **Step 3:** Add the token and the binding: `singleton((r) => createGithubForgeFactory({ tokens: r.resolve(TokenSourceToken), knownTokens: a.forge.knownTokens, clock: a.clock, logger: a.logger, tracer: r.resolve(TracerToken) }))`.
- [ ] **Step 4:** Run the test and `tests/web/composition/` → PASS.
- [ ] **Step 5:** Commit `feat(web): wire the GitHub forge factory`.

---

## Task 7: Gate — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** Task 5, Task 6

**Files:**
- Modify: `packages/forge/README.md`

- [ ] **Step 1:** Add to the README the GitHub adapter (`createGithubForge`, `createGithubForgeFactory`) and the record command from Task 5 Step 3, including the sandbox prerequisites.
- [ ] **Step 2:** Run `bun run check`. Fix every failure (format with `bun run format`).
- [ ] **Step 3:** Commit `docs(forge): GitHub adapter and fixture recording`.

---

## Scenario → test

- GitHub forge per connection › github.com uses the public API → `packages/forge/src/github/http.test.ts` "github.com request goes to api.github.com"
- GitHub forge per connection › Enterprise host uses its API root → `http.test.ts` "enterprise host uses /api/v3"
- GitHub forge factory › Factory builds the adapter with the marker → `packages/forge/src/github/factory.test.ts`; `tests/web/composition/github-forge.test.ts`
- GitHub forge factory › Factory refuses a Gitea connection → `factory.test.ts`; `github-forge.test.ts`
- GitHub forge contract › Contract suite passes on recorded exchanges → `packages/forge/src/github/contract.test.ts`
- GitHub forge contract › Unrecorded request fails the replay → `packages/forge/test/github/cassette.test.ts` "unmatched request"
- Recorded exchanges hold no token › Fixtures contain no token → `packages/forge/test/github/fixture-scan.test.ts`
- Recorded exchanges hold no token › Recorder scrubs a token echoed in a body → `cassette.test.ts` "recorder scrubs tokens"
- Token per request › Rejected token is re-read once → `http.test.ts` "401 then 200"
- Token per request › Token still rejected → `http.test.ts` "401 twice"
- Token per request › Token read fails → `http.test.ts` "token read failure"
- Bounded repeats › Token re-read and rate limit in one request → `http.test.ts` "401 then 429 then 200"
- Same-origin pagination › Next page on another origin is not followed → `http.test.ts` "next on another origin"
- GitHub failure mapping › Server error is unavailable → `errors.test.ts`; `http.test.ts`
- GitHub failure mapping › Timeout is unavailable → `http.test.ts` "timeout"
- GitHub failure mapping › Answer that is not JSON is unavailable → `http.test.ts` "non-JSON body"
- GitHub failure mapping › Missing permission is unauthorized → `errors.test.ts`
- GitHub failure mapping › Redirect is not followed → `http.test.ts` "fetch throws → unavailable" (with `redirect: "error"` asserted)
- GitHub failure mapping › Message carries no token → `http.test.ts` "422 message redacted"
- GitHub rate limits › Short limit is waited out → `http.test.ts` "429 retry-after 3"
- GitHub rate limits › Long limit fails at once → `http.test.ts` "403 remaining 0"
- GitHub rate limits › Reset already passed → `errors.test.ts` "reset in the past"; `http.test.ts` "reset passed retries"
- GitHub rate limits › Repeat still limited → `http.test.ts` "429 twice"
- GitHub repository list › Repositories span pages → `forge.test.ts` "listRepositories pages"
- GitHub repository list › Repository list is capped → `forge.test.ts` "listRepositories cap"
- GitHub issue reads › Open issues span pages → `forge.test.ts` "listOpenIssues pages"
- GitHub issue reads › Pull requests are dropped from the list → `forge.test.ts` "listOpenIssues drops pull requests"
- GitHub issue reads › Search is one request → `forge.test.ts` "searchIssues one request"
- GitHub issue reads › Pull request read as issue → `forge.test.ts` "getIssue of a pull request"
- GitHub issue writes › Existing label is ensured → `forge.test.ts` "ensureLabel already_exists"
- GitHub issue writes › Removing an absent label → `forge.test.ts` "removeLabel 404 issue exists"
- GitHub issue writes › Removing a label from an unknown issue → `forge.test.ts` "removeLabel 404 issue missing"
- GitHub issue writes › Close refuses a pull request → `forge.test.ts` "closeIssue of a pull request"
- GitHub pull requests › Pull request comment and close → `forge.test.ts` "comment on a pull request" and "closePullRequest"
- GitHub pull requests › Update without body keeps the body untouched → `forge.test.ts` "updatePullRequest title only"
- GitHub pull requests › Merged state → `mapping.test.ts`; `forge.test.ts` "getPullRequest merged"
- GitHub pull requests › Duplicate pull request → `forge.test.ts` "createPullRequest exists"
- GitHub check summary › Head without checks or statuses → `forge.test.ts` "getChecks none"
- GitHub check states › Running check is pending → `mapping.test.ts`
- GitHub check states › Failed status fails the summary → `mapping.test.ts`
- GitHub check states › Skipped run counts as success → `mapping.test.ts`
- GitHub squash merge › Merge request is a guarded squash → `forge.test.ts` "squashMerge request"
- GitHub squash merge › Already merged pull request → `forge-pulls.test.ts` "squashMerge already merged"
- GitHub squash merge › Expected head differs before merging → `forge-pulls.test.ts` "squashMerge head differs"
- GitHub squash merge › Not mergeable → `forge.test.ts` "squashMerge 405"
- GitHub squash merge › Head moved → `forge.test.ts` "squashMerge 409"
- GitHub squash merge › Merge returns the commit → `forge.test.ts` "squashMerge request"
- GitHub forge telemetry › Refused call is recorded on its span → `forge.test.ts` "span records error.code"
- GitHub forge telemetry › Logs carry no token → `http.test.ts` "logs carry no token"
