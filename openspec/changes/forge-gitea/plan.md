# forge-gitea Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/forge-gitea/spec.md` and `design.md`.

**Goal:** A Gitea REST adapter of `ForgePort` in `@livespec/forge`, passing the shared contract suite on recorded exchanges and wired into the composition root.

**Architecture:** Forge-neutral pure helpers move from `packages/forge/src/github/` to `packages/forge/src/rest/` and serve both adapters. `packages/forge/src/gitea/` mirrors `github/`: a transport (`http.ts`), pure mappers (`mapping.ts`), label resolution (`labels.ts`), port operations (`issues.ts`, `pulls.ts`, `checks.ts`) assembled with spans in `forge.ts`, and a per-connection factory. A forge-neutral cassette harness (`packages/forge/test/support/`) replays recorded Gitea exchanges, recorded once against a disposable local Gitea container.

**Tech Stack:** TypeScript on Bun (`bun test`), global `fetch`, `@livespec/contracts` (`ForgePort`, `traced`, `describeForgeContract`, fakes), `@livespec/forge` (`TokenSource`, `KnownTokens`, `markerLine`, `redactTokens`). Recording only: Docker on Kiri, image `gitea/gitea:1.27.3`. No new dependency.

## Global Constraints

- Bun only; exact versions; no new dependency. Code, comments and commits in English. TDD: failing test first. Follow `coding-standards` and `ddd-standards` (adapter layer, no business rules beyond port semantics).
- API root: `${connection.baseUrl}/api/v1`. Headers: `Authorization: token <t>`, `Accept: application/json`, `Content-Type: application/json` with a body. `redirect: "error"`. Timeout 30 000 ms.
- Every body written (issue, comment, PR create, PR update with a body) is `withMarker(marker, body)`.
- Failure codes only: `not-found`, `unauthorized`, `conflict`, `invalid`, `rate-limited`, `unavailable`; status table = `rest/failures.ts` `statusCode`.
- Per request: at most one token re-read (401 → `tokens.fresh`) and one rate-limit repeat (wait ≤ 10 000 ms), so at most three sends.
- Pagination: `page=N&limit=50` on the API root; continue only while `Link` has `rel="next"`; never fetch the link URL; cap 10 pages; repositories and open issues truncate, labels and statuses fail `unavailable`. Comments: one request. Search: one request with `limit=50`.
- Label default color `#ededed`; colors sent as `#rrggbb` (lower case, `#` added when missing).
- Spans `forge.gitea.<op>` with `forge.host` and `forge.repo`; logs at `debug` with `op`, `method`, `path` (no query), `status`, `attempt`. Tokens, headers and bodies never in logs, spans, messages or fixtures.
- `github/` behaviour and its recorded fixture stay unchanged; `bun test packages/forge` stays green after every task.

## Review Focus

- A base URL with a path prefix (`https://example.org/gitea`) or a trailing slash → requests go to `https://example.org/gitea/api/v1/...` with exactly one `/` between parts. Pinned in Task 2.
- A label name with `:`, `/` or spaces (`livespec:x`) → names only travel in JSON bodies; label ids and owner/name segments in paths are `encodeURIComponent`-encoded. Pinned in Task 4 (`removeLabel` path uses the id, `addLabels` body carries ids).
- Two repository labels with the same name (Gitea allows it) → the lowest id is used, no third is created. Pinned in Task 4.
- An empty 200 body (Gitea's merge answer) and 204 (label delete) → success without JSON parse. Pinned in Task 2.
- A `Link` header whose `next` URL uses Gitea's `ROOT_URL` (another origin or scheme) → the next page is still requested on the base URL and the token never leaves it. Pinned in Task 2.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `rest/failures.ts` exports | modified (moved from `github/errors.ts`) | `SHORT_WAIT_MS = 10_000`; `isRateLimited(status: number, headers: Headers): boolean`; `rateLimitWaitMs(headers: Headers, now: Date): number`; `statusCode(status: number, headers: Headers): ForgeErrorCode` — bodies unchanged | internal |
| `rest/json.ts` exports | new (extracted) | `parseJson(text: string): { ok: true; value: unknown } \| { ok: false }` (`""` → `{ ok: true, value: undefined }`); `messageOf(text: string): string` (`message` field or `"no message"`) | internal |
| `rest/fetch.ts` `FetchFn` | modified (moved from `github/http.ts`, which re-exports it so `@livespec/forge` keeps exporting it) | `(input: string \| URL \| Request, init?: RequestInit) => Promise<Response>` | yes |
| `rest/retry.ts` exports | new (apply deviation: Task 2 review found the retry policy copied verbatim from `github/http.ts`; extracted so both transports share it) | types `Failure`, `Raw`, `SendOutcome`, `Verdict`, `RetryState`, `RestRequest { op; method; path; expect? }`, `RestAnswer<T>`; `decide(raw, expect, state, now): Verdict`; `createExchange<R extends RestRequest>({ label, logName, connection, tokens, knownTokens, clock, logger, sleep, send })` → `{ fail, exchange, answer, itemsOf }` | internal |
| `rest/links.ts` exports | new (extracted) | `nextLink(headers: Headers): string \| undefined` | internal |
| `rest/summary.ts` exports | modified (moved from `github/mapping.ts`) | `summarise(checks: readonly CheckRun[]): CheckSummary` | internal |
| `rest/test-support.ts` | modified (moved from `github/test-support.ts`) | `ScriptedAnswer`, `RecordedRequest`, `scriptedFetch(answers)` → `{ fetch, requests }` unchanged | test-only |
| `GiteaForgeOptions` | new | `{ readonly connection: Connection; readonly marker: string; readonly tokens: TokenSource; readonly knownTokens: KnownTokens; readonly clock: Clock; readonly logger: Logger; readonly tracer: Tracer; readonly fetch?: FetchFn; readonly sleep?: (ms: number) => Promise<void>; readonly timeoutMs?: number }`; `fetch` defaults to `globalThis.fetch` looked up at call time; `sleep` to `Bun.sleep` | yes (`@livespec/forge`) |
| `createGiteaForge` | new | `(opts: GiteaForgeOptions) => ForgePort`; requires `connection.baseUrl`: `createGiteaHttp` throws `Error("Gitea connection <ref> has no base URL")` at construction (a programmer error; the factory returns `invalid` before calling it) | yes |
| `GiteaForgeFactory` | new | `interface { forConnection(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>> }` | yes |
| `createGiteaForgeFactory` | new | `(deps: Omit<GiteaForgeOptions, "connection" \| "marker">) => GiteaForgeFactory`; `c.forge !== "gitea"` or no `c.baseUrl` → `invalid`; marker = `markerLine(c)` | yes |
| `giteaApiBase` | new | `(baseUrl: string) => string` = `baseUrl` without trailing `/` + `/api/v1` | yes |
| `GiteaRequest` | new | query keys are sent in insertion order, `all` appends `limit` then `page`; tests assert parsed `URLSearchParams`, not raw strings. `{ readonly op: string; readonly method: "GET" \| "POST" \| "PATCH" \| "DELETE"; readonly path: string; readonly query?: Readonly<Record<string, string>>; readonly body?: unknown; readonly expect?: readonly number[] }`; `path` already encoded; a status in `expect` is returned as an answer | internal |
| `GiteaAnswer<T>` | new | `{ readonly status: number; readonly headers: Headers; readonly body: T }` (`undefined` body for empty text) | internal |
| `GiteaHttp` | new | `interface { request<T>(r: GiteaRequest): Async<GiteaAnswer<T>, ForgeErrorCode>; all<T>(r: GiteaRequest, opts: { readonly atCap: "truncate" \| "fail"; readonly items?: (body: unknown) => readonly T[] }): Async<readonly T[], ForgeErrorCode> }` | internal |
| `createGiteaHttp` | new | `(opts: Omit<GiteaForgeOptions, "marker" \| "tracer">) => GiteaHttp` | internal |
| Gitea mappers | new | `type GtRepo, GtIssue, GtComment, GtPull, GtStatus, GtLabel`; `toRepository(host, json)`, `toIssueSummary(json)`, `toIssue(json, comments)`, `toComment(json)`, `toPullRequest(json, comments)`, `isPullRequestItem(json)` (non-null `pull_request`), `toCheckRun(status: GtStatus): CheckRun`; `GtStatus.status` holds the state (Gitea's JSON field name) | internal |
| `resolveLabels` | new | `(http: GiteaHttp, op: string, repo: RepoRef, names: readonly string[]) => Async<readonly number[], ForgeErrorCode>`; `labelColor(color: string): string` → `#rrggbb` | internal |
| `GiteaForgeFactoryToken` | new | `token<GiteaForgeFactory>("GiteaForgeFactory")` in `apps/web/src/lib/server/composition/tokens.ts` | internal to app |
| `test/support/cassette.ts` | modified (moved from `test/github/cassette.ts`) | apply addition: exported `CassetteMeta` (GitHub meta shape), `RecordingOptions`, and the default `Cassette<M extends CassetteMeta = CassetteMeta>` so GitHub usage is unchanged; GitHub hygiene exported as `githubHygiene(repo)` from `test/github/hygiene.ts`. `Cassette<M> = { version: 1; meta: M; exchanges: readonly Exchange[] }`; `replayFetch(c)`; `recordingFetch(inner, { meta, tokens, hygiene: (ex: Exchange) => Exchange, settleWritesMs?, sleep? })` → `{ fetch, cassette(): Cassette<M> }`; kept headers `link`, `retry-after`, `x-ratelimit-remaining`, `x-ratelimit-reset`, `x-total-count`, `content-type`; `loadCassette`, `saveCassette`; `scrubEmails(value)` exported | test-only |
| Gitea cassette file | new | `test/fixtures/gitea/contract.json`: `{ "version": 1, "meta": { "baseUrl", "host", "repo": "<owner>/<name>", "user", "runId", "baseBranch": "main" }, "exchanges": [...] }` same exchange shape as GitHub | test-only |
| Record mode env | new | `LIVESPEC_GITEA_RECORD=1`, `LIVESPEC_GITEA_BASE_URL`, `LIVESPEC_GITEA_USER`, `LIVESPEC_GITEA_REPO=<owner>/<name>`, `LIVESPEC_GITEA_TOKEN` (test-only, set by the record script, not `AppConfig`) | test-only |
| Record script | new | `bun packages/forge/scripts/record-gitea.ts` (no arguments) | test-only |

---

## Task 1: Shared REST helpers — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/forge/src/rest/failures.ts`, `rest/failures.test.ts` (moved from `github/errors.ts`, `github/errors.test.ts`; delete the old files)
- Create: `packages/forge/src/rest/fetch.ts`, `rest/json.ts`, `rest/links.ts`, `rest/summary.ts`, `rest/rest.test.ts`
- Create: `packages/forge/src/rest/test-support.ts` (moved from `github/test-support.ts`; delete the old file)
- Modify: `packages/forge/src/github/http.ts`, `github/mapping.ts`, `github/mapping.test.ts`, `github/checks.ts`, `github/http.test.ts`, `github/forge-test-kit.ts`, other `github/*.test.ts` importing the moved modules

**Interfaces:**
- Produces: `rest/failures.ts`, `rest/json.ts`, `rest/links.ts`, `rest/summary.ts`, `rest/test-support.ts` (Contracts).

- [ ] **Step 1:** `git mv` `github/errors.ts` → `rest/failures.ts` and `github/errors.test.ts` → `rest/failures.test.ts`; fix imports in `github/http.ts` and the test.
- [ ] **Step 2: Failing tests in `rest/rest.test.ts`**: `parseJson("")` → `{ ok: true, value: undefined }`; `parseJson("{")` → `{ ok: false }`; `messageOf('{"message":"m"}')` → `"m"`; `messageOf("x")` → `"no message"`; `nextLink(new Headers({ link: '<https://a/x?page=2>; rel="next", <https://a/x?page=5>; rel="last"' }))` → `"https://a/x?page=2"`; no header → `undefined`; `summarise([])` → `{ state: "none", checks: [] }`, failure beats pending beats success.
- [ ] **Step 3:** Run `bun test packages/forge/src/rest` → FAIL (modules missing).
- [ ] **Step 4:** Move `FetchFn` to `rest/fetch.ts` (re-exported from `github/http.ts`) and the functions out of `github/http.ts` (`parseJson`, `messageOf`, `nextLink`) and `github/mapping.ts` (`summarise`) into the new files unchanged; import them in `github/`. Move the `summarise` cases out of `github/mapping.test.ts` (keep the `toCheckRuns` assertions there).
- [ ] **Step 5:** `git mv` `github/test-support.ts` → `rest/test-support.ts`; fix imports.
- [ ] **Step 6:** Run `bun test packages/forge && bunx tsc --noEmit -p .` → PASS, GitHub contract replay included.
- [ ] **Step 7:** Commit `refactor(forge): share pure REST helpers between forge adapters`.

---

## Task 2: Gitea HTTP transport — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/forge/src/gitea/http.ts`, `packages/forge/src/gitea/http.test.ts`

**Interfaces:**
- Consumes: `rest/failures.ts`, `rest/json.ts`, `rest/links.ts`, `rest/fetch.ts` (`FetchFn`), `rest/test-support.ts`; `TokenSource`, `KnownTokens`, `redactTokens`, `Connection`.
- Produces: `GiteaForgeOptions`, `giteaApiBase`, `GiteaRequest`, `GiteaAnswer`, `GiteaHttp`, `createGiteaHttp`.

- [ ] **Step 1: Failing tests in `http.test.ts`** (scripted fetch; inline token source counting `token`/`fresh` calls; `ManualClock`; recorded `sleep`; connection `gitea:git.example:3000:work`, base URL `https://git.example:3000`, user `dana`):
  - `request({ op, method: "GET", path: "/repos/acme/app/issues" })` goes to `https://git.example:3000/api/v1/repos/acme/app/issues` with `authorization: token t1`, `accept: application/json`, `redirect: "error"`.
  - `giteaApiBase("https://example.org/gitea/")` → `https://example.org/gitea/api/v1`.
  - 204 empty → ok, body `undefined`; 200 empty → ok, body `undefined`; 200 `"<html>"` → `unavailable`.
  - `expect: [404]` → ok answer with status 404.
  - 502 → `unavailable`; 403 without rate headers → `unauthorized`; 404 → `not-found`; 409 → `conflict`; 422 → `invalid`; a throwing fetch → `unavailable`; `"hang"` with `timeoutMs: 50` → `unavailable`.
  - 422 with `{"message":"bad t1"}` → message contains `***`, not `t1`.
  - 401 then 200 → ok, `fresh` called once, second request carries the fresh token; 401, 401 → `unauthorized` after two sends; token source failing `not-found` → `not-found`, zero requests.
  - 429 `retry-after: 3` then 200 → ok, `sleep` called with 3000; 429 without headers → `rate-limited`, one send, no sleep; 403 `x-ratelimit-remaining: 0` + reset before now, then 200 → slept 0; 429 `retry-after: 1` twice → `rate-limited`, two sends; 401, 429 `retry-after: 1`, 200 → ok, three sends.
  - Logs (recording logger): after 401, 401 no record contains `t1`, records carry `path` without query.
  - `all` with two pages (first with `link: <https://other.example/api/v1/x?page=2>; rel="next"`) → requests `…/api/v1/x?limit=50&page=1` then `…?limit=50&page=2` on `https://git.example:3000`, none to `other.example`; items concatenated.
  - `all` with eleven linked pages: `truncate` → ten requests and their items; `fail` → `unavailable`.
  - `all` with `items: (b) => b.statuses` reads nested arrays; a body without them → `unavailable`.
- [ ] **Step 2:** Run `bun test packages/forge/src/gitea/http.test.ts` → FAIL.
- [ ] **Step 3:** Implement `createGiteaHttp` following the structure of `github/http.ts` (`send`, `exchange` with the same `decide` policy, `answer`, `all`); `all` builds each page URL from the API root plus `r.path` and `{ ...r.query, limit: "50", page: String(n) }` and uses `nextLink` only as a boolean.
- [ ] **Step 4:** Run the test → PASS.
- [ ] **Step 5:** Commit `feat(forge-gitea): Gitea REST transport with retries and base-URL pagination`.

---

## Task 3: Gitea response mapping — implements 3

**Covers:** 3.1
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `packages/forge/src/gitea/mapping.ts`, `packages/forge/src/gitea/mapping.test.ts`

**Interfaces:**
- Consumes: port types from `@livespec/contracts`.
- Produces: Gitea mappers (Contracts).

- [ ] **Step 1: Failing tests**: `toRepository("git.example:3000", { owner: { login: "acme" }, name: "app", default_branch: "main", private: true })` → `{ repo: { host: "git.example:3000", owner: "acme", name: "app" }, defaultBranch: "main", private: true }`; `toIssue` maps `number`, `title`, `body` (`null` → `""`), `state`, label names, `html_url`, comments (`id` 12 → `"12"`, `user.login`, `created_at` → `Date`); `isPullRequestItem({ pull_request: null })` → false, `{ pull_request: {} }` → true; `toPullRequest` gives `merged` when `merged: true` and `state: "closed"`, `head.ref`, `base.ref`, `head.sha`; `toCheckRun` maps `pending` → pending, `success`/`skipped` → success, `error`/`failure`/`warning` → failure, `context` → name, empty `target_url` → no `url`.
- [ ] **Step 2:** Run `bun test packages/forge/src/gitea/mapping.test.ts` → FAIL.
- [ ] **Step 3:** Implement `mapping.ts` with the Gitea JSON types holding only the fields read.
- [ ] **Step 4:** Run → PASS. Commit `feat(forge-gitea): map Gitea JSON to ForgePort types`.

---

## Task 4: Gitea ForgePort adapter — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/forge/src/gitea/paths.ts` (`repoPath(repo)` like `github/paths.ts`), `gitea/issues.ts`, `gitea/labels.ts`, `gitea/pulls.ts`, `gitea/checks.ts`, `gitea/forge.ts`, `gitea/factory.ts`, `gitea/index.ts` (exports `createGiteaForge`, `createGiteaForgeFactory`, `GiteaForgeFactory`, `giteaApiBase`, `GiteaForgeOptions`; never `FetchFn`, which stays exported once through `github/index.ts`)
- Create: `gitea/forge-test-kit.ts` (like `github/forge-test-kit.ts`: Gitea connection, `setup(answers)`, `pages(n, body)`), `gitea/forge-issues.test.ts`, `gitea/forge-labels.test.ts`, `gitea/forge-pulls.test.ts`, `gitea/factory.test.ts`
- Modify: `packages/forge/src/index.ts` (`export * from "./gitea/index.ts"`)

**Interfaces:**
- Consumes: `GiteaHttp`, mappers, `summarise`, `traced`, `markerLine`, `withMarker`.
- Produces: `createGiteaForge`, `createGiteaForgeFactory`, `GiteaForgeFactory`, `giteaApiBase`, `GiteaForgeOptions` exported from `@livespec/forge`.

- [ ] **Step 1: Failing read tests** (`forge-issues.test.ts`, connection host `git.example:3000`, base URL `https://git.example:3000`): `listOpenIssues` goes to `https://git.example:3000/api/v1/repos/acme/app/issues` (scenario "Base URL with a port") and requests `/repos/acme/app/issues?state=open&type=issues&limit=50&page=1` and drops an item with `pull_request: {}`; `listRepositories` over two pages → both pages' repos with host `git.example:3000`; eleven pages → ten requests; `searchIssues("login")` → exactly one request with `q=login`, `state=all`, `type=issues`, `limit=50`; `getIssue` → issue plus one comments request; a `pull_request` item → `not-found`; 404 → `not-found` and span `forge.gitea.getIssue` carries `error.code` `not-found`.
- [ ] **Step 2:** Run → FAIL. Implement `paths.ts`, `issues.ts` reads and `forge.ts` (`run(op, repo, fn)` like `github/forge.ts` with `forge.gitea.` prefix and `"Gitea"` in messages). Run → PASS.
- [ ] **Step 3: Failing label/write tests** (`forge-labels.test.ts`):
  - `addLabels(4, ["livespec:x"])` with no such label → `GET …/labels?limit=50&page=1`, `POST …/labels` `{ name: "livespec:x", color: "#ededed" }` (answer id 9), `POST …/issues/4/labels` `{ labels: [9] }`.
  - Labels list `[{id: 7, name: "bug"}, {id: 3, name: "bug"}]` → id 3 is used, no create.
  - Eleven linked label pages → `unavailable`, no `POST …/issues/4/labels`.
  - `createIssue({ labels: ["bug"] })` with `bug` id 7 → create body `{ title, body: withMarker(marker, "B"), labels: [7] }`; without labels → no label read.
  - `ensureLabel({ name: "livespec:x", color: "C0FFEE", description: "D" })` absent → one create `{ name, color: "#c0ffee", description: "D" }`; present → no create.
  - `removeLabel(4, "livespec:x")`: issue carries label id 9 → `DELETE …/issues/4/labels/9`; issue without it → ok, no delete; issue 404 → `not-found`.
  - `comment(9, "C")` → `POST …/issues/9/comments` `{ body: withMarker(marker, "C") }`, returns the mapped comment.
  - `closeIssue` on an issue → `PATCH …/issues/n` `{ state: "closed" }`; on a PR item → `not-found`, no PATCH.
- [ ] **Step 4:** Run → FAIL. Implement `labels.ts` (`resolveLabels`, `labelColor`) and the writes in `issues.ts`. Run → PASS.
- [ ] **Step 5: Failing pull tests** (`forge-pulls.test.ts`):
  - `createPullRequest` body `{ head, base, title, body: withMarker(marker, "P") }`; 409 → `conflict`.
  - `updatePullRequest(n, { title: "T" })` PATCH body has no `body` key; `{ body: "Q" }` → `withMarker(marker, "Q")`; result carries comments.
  - `getPullRequest` with `merged: true` → `merged`; `closePullRequest(9)` → `PATCH …/pulls/9` `{ state: "closed" }`.
  - `getChecks`: PR read, then `…/commits/abc/status?limit=50&page=1`; `{ state: "pending", statuses: [] }` → `none`; `success` + `warning` → `failure` with two checks; `success` + `pending` → `pending`; eleven linked pages → `unavailable`.
  - `squashMerge` open at `abc`, expected `abc`, `T`, `M` → `POST …/pulls/n/merge` `{ do: "squash", head_commit_id: "abc", merge_title_field: "T", merge_message_field: "M" }` (empty 200), then PR read with `merge_commit_sha: "def"` → `{ sha: "def" }`; read without it → `unavailable`; expected `not-the-head` → `conflict`, no POST; PR `merged: true` → `conflict`, no POST; merge 405 → `conflict`; 409 → `conflict`.
- [ ] **Step 6:** Run → FAIL. Implement `pulls.ts`, `checks.ts`. Run → PASS.
- [ ] **Step 7: Failing factory tests**: a Gitea connection with base URL → ok, `createIssue` body starts with `🤖 Written by the livespec agent on behalf of @dana.`; base URL `https://example.org/gitea` → request URL `https://example.org/gitea/api/v1/repos/acme/app/issues/5`; `github:github.com:bob` → `invalid`; Gitea connection without `baseUrl` → `invalid`.
- [ ] **Step 8:** Implement `factory.ts`, `index.ts`, export from `src/index.ts`. Run `bun test packages/forge && bunx tsc --noEmit -p .` → PASS.
- [ ] **Step 9:** Commit `feat(forge-gitea): Gitea adapter of ForgePort`.

---

## Task 5: Shared cassette harness — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/forge/test/support/cassette.ts` (moved from `test/github/cassette.ts`), `test/support/cassette.test.ts` (forge-neutral tests split out of `test/github/cassette.test.ts`: replay order, key order, `Request` input, missing Authorization, settle pause, token scrub, kept headers incl. `x-total-count`)
- Create: `packages/forge/test/github/hygiene.ts` (GitHub `/user/repos` filter + e-mail scrub), `test/github/hygiene.test.ts` (the `/user/repos` filter and e-mail tests), `test/github/sandbox.test.ts` (the `fixtureMode` and `createSandbox` tests); delete `test/github/cassette.test.ts`
- Create: `packages/forge/test/gitea/sandbox.ts`, `test/gitea/sandbox.test.ts`
- Modify: `packages/forge/src/github/contract.test.ts`, `test/github/sandbox.ts` (imports only)

**Interfaces:**
- Consumes: `GiteaHttp` (Task 2) and `rest/test-support.ts`.
- Produces: `test/support/cassette.ts` (Contracts); `giteaFixtureMode(env)` → `{ kind: "replay" } | { kind: "record"; baseUrl; host; owner; name; user; token }` (missing variable → throws naming all five); `createGiteaSandbox({ http, repo, baseBranch, runId })` → `{ nextHeadBranch(): Promise<string> }`; `giteaHygiene(repo: string): (ex: Exchange) => Exchange`.

- [ ] **Step 1:** `git mv test/github/cassette.ts test/support/cassette.ts`; import `FetchFn` from `src/rest/fetch.ts`; make `recordingFetch` take `{ meta, tokens, hygiene, settleWritesMs?, sleep? }`; add `x-total-count` to the kept headers; move GitHub's `keepOnlyRepo`/`hygiene` to `test/github/hygiene.ts`; split `test/github/cassette.test.ts` into the three test files above; update `github/contract.test.ts`. Run `bun test packages/forge/test packages/forge/src/github` → PASS (the GitHub fixture replays unchanged; scoped so a parallel Task 4 does not interfere).
- [ ] **Step 2: Failing tests in `test/gitea/sandbox.test.ts`**: `giteaFixtureMode({})` → replay; record with all five variables → record with `host` from the base URL authority; record missing `LIVESPEC_GITEA_TOKEN` → throws naming the variables. `nextHeadBranch()` sends `POST /repos/livespec/sandbox/contents/fixtures/r1-1.txt` with `{ branch: "main", new_branch: "livespec-fixture/r1-1", message: "fixture r1-1", content: <base64 "1"> }` and returns `livespec-fixture/r1-1`; the second call uses `-2`. `giteaHygiene("livespec/sandbox")` keeps only `full_name === "livespec/sandbox"` in `/api/v1/user/repos` answers (path with query) and replaces every `email` value with `redacted@example.invalid`.
- [ ] **Step 3:** Run → FAIL. Implement `test/gitea/sandbox.ts`. Run → PASS.
- [ ] **Step 4:** Commit `test(forge): forge-neutral cassette harness and Gitea sandbox`.

---

## Task 6: Gitea contract run on recorded fixtures — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Very Hard
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `packages/forge/src/gitea/contract.test.ts`
- Create: `packages/forge/test/gitea/fixture-scan.test.ts`
- Create: `packages/forge/scripts/record-gitea.ts`
- Modify: root `tsconfig.json` `include` gains `"packages/*/scripts"` (today it lists only `packages/*/src`, `packages/*/test`, `tests`), so the record script is type-checked
- Create: `packages/forge/test/fixtures/gitea/contract.json` (recorded)

**Interfaces:**
- Consumes: `createGiteaForge`, `createGiteaHttp`, `test/support/cassette.ts`, `giteaFixtureMode`, `createGiteaSandbox`, `giteaHygiene`, `describeForgeContract`.

- [ ] **Step 1:** Write `gitea/contract.test.ts` on the model of `github/contract.test.ts`: replay harness (token `replay-token`, no-op sleep) by default; record harness when `giteaFixtureMode` is `record` (token source returning `LIVESPEC_GITEA_TOKEN`, added to a `KnownTokens`; `recordingFetch` with `giteaHygiene`, `settleWritesMs: 2000`; `afterAll` saves `contract.json.tmp`). One shared forge; connection `gitea:<host>:livespec` with `teaLogin: "livespec"`, `baseUrl` from meta; `settleMs: 30_000`, `searchTimeoutMs: 60_000` in both modes.
- [ ] **Step 2:** Write `test/gitea/fixture-scan.test.ts` (like `test/github/fixture-scan.test.ts`): `contract.json` exists; no `"authorization"` key; no e-mail other than `redacted@example.invalid` and the no-reply addresses Gitea generates for commits (add them to the allow-list only after recording shows them; keep it minimal). The recorder already replaced the run's token with `***` (Task 5).
- [ ] **Step 3:** Write `scripts/record-gitea.ts` (Bun script, `Bun.spawn` for `docker`):
  0. fail fast when `docker info` fails; `docker pull gitea/gitea:1.27.3` and stop if the tag is missing; install `SIGINT`/`SIGTERM` handlers running the same cleanup as `finally`; abort the whole run after 15 minutes;
  1. pick a free port (`Bun.listen` on port 0, read, close); `docker run -d --rm --name livespec-gitea-rec-<runId> -p 127.0.0.1:<port>:3000 -e GITEA__security__INSTALL_LOCK=true -e GITEA__database__DB_TYPE=sqlite3 -e GITEA__server__ROOT_URL=http://127.0.0.1:<port>/ -e GITEA__service__DISABLE_REGISTRATION=true gitea/gitea:1.27.3`;
  2. poll `GET http://127.0.0.1:<port>/api/v1/version` until 200 (60 s limit);
  3. `docker exec -u git <c> gitea admin user create --username livespec --password <random> --email livespec@example.invalid --admin --must-change-password=false`; `docker exec -u git <c> gitea admin user generate-access-token --username livespec --token-name rec --scopes all --raw` → token;
  4. `POST /api/v1/user/repos` `{ name: "sandbox", auto_init: true, default_branch: "main" }` with the token;
  5. run `bun test --timeout 180000 packages/forge/src/gitea/contract.test.ts` with the five `LIVESPEC_GITEA_*` variables; on exit 0 rename `contract.json.tmp` → `contract.json`, else delete the `.tmp` and exit non-zero;
  6. in `finally`, `docker rm -f <c>`. The token is never printed.
- [ ] **Step 4:** Run `docker context show` (expect `kiri`) and `bun packages/forge/scripts/record-gitea.ts` → green run, `test/fixtures/gitea/contract.json` written. A failure of the search or merge test from indexer or conflict-check lag (merge answered 405 in record mode) means a re-record with a higher `settleWritesMs`, never a code or contract change; after two failed re-records stop and report.
- [ ] **Step 5:** Review the cassette: grep for the run's token (must be absent), `authorization`, e-mails, and private data; tighten the fixture-scan allow-list. Check the recorded `POST …/pulls/<n>/merge` request body carries `merge_title_field` `T` and `merge_message_field` `M`, and, before the container is removed, that the squash commit on `main` has title `T` (add this read to the script after the test run, logging a failure).
- [ ] **Step 6:** Run `bun test packages/forge` offline (no Docker needed) → every `ForgePort contract: Gitea` test passes, none skipped.
- [ ] **Step 7:** Commit `test(forge-gitea): contract suite on recorded Gitea exchanges`.

---

## Task 7: Composition root — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`
- Create: `tests/web/composition/gitea-forge.test.ts`

**Interfaces:**
- Consumes: `createGiteaForgeFactory`, `GiteaForgeFactory`.
- Produces: `GiteaForgeFactoryToken`.

- [ ] **Step 1: Failing test** (model `tests/web/composition/github-forge.test.ts`, tea login `work` at `https://git.example` user `dana` token `gt_test`): the wired factory's forge for `gitea:git.example:work` sends `createIssue` (via a `spyOn(globalThis, "fetch")` answering 201 with an issue JSON) to `https://git.example/api/v1/repos/acme/app/issues` with `authorization: token gt_test` and a body starting with `🤖 Written by the livespec agent on behalf of @dana.`; `forConnection` of the GitHub connection → `invalid`.
- [ ] **Step 2:** Run `bun test tests/web/composition/gitea-forge.test.ts` → FAIL.
- [ ] **Step 3:** Add `GiteaForgeFactoryToken` beside `GithubForgeFactoryToken` and bind it as a singleton with the same dependencies.
- [ ] **Step 4:** Run → PASS. Commit `feat(composition): bind the Gitea forge factory`.

---

## Task 8: Gate — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Easy
**Blocked by:** Task 6, Task 7

**Files:**
- Modify: `packages/forge/README.md`

- [ ] **Step 1:** Add a "Gitea adapter" section (base URL API root, token header, labels created when missing, merge sha read back, policies shared with GitHub) and "Re-recording the Gitea fixture" (`bun packages/forge/scripts/record-gitea.ts`, needs Docker/Kiri and pulls `gitea/gitea:1.27.3`; writes only to the throwaway container; review the cassette before commit).
- [ ] **Step 2:** Run `bun run check` → every step passes; fix failures at their root.
- [ ] **Step 3:** Commit `docs(forge): Gitea adapter and fixture recording`.

---

## Scenario → test

- Base URL with a port → `gitea/forge-issues.test.ts` "listOpenIssues on a base URL with a port"
- Base URL with a path prefix → `gitea/factory.test.ts` "base URL with a path prefix"
- Factory builds the adapter with the marker → `gitea/factory.test.ts` "marker on create"; `tests/web/composition/gitea-forge.test.ts`
- Factory refuses a GitHub connection → `gitea/factory.test.ts`; `tests/web/composition/gitea-forge.test.ts`
- Factory refuses a connection without base URL → `gitea/factory.test.ts`
- Contract suite passes on recorded exchanges → `gitea/contract.test.ts`
- Unrecorded request fails the replay → `test/support/cassette.test.ts` "serves the same key in recorded order, then throws"
- Fixtures contain no secret → `test/gitea/fixture-scan.test.ts`
- Recorder scrubs a token echoed in a body → `test/support/cassette.test.ts` recorder token-scrub test (moved from `test/github/cassette.test.ts`)
- Rejected token is re-read once → `gitea/http.test.ts` "401 then 200"
- Token still rejected → `gitea/http.test.ts` "401 twice"
- tea login removed → `gitea/http.test.ts` "token source not-found sends nothing"
- Token re-read and rate limit in one request → `gitea/http.test.ts` "401, 429, 200"
- Short limit is waited out → `gitea/http.test.ts` "429 retry-after 3"
- Long limit fails at once → `gitea/http.test.ts` "429 without headers"
- Exhausted quota with a passed reset → `gitea/http.test.ts` "reset before now"
- Repeat still limited → `gitea/http.test.ts` "429 twice"
- Next page stays on the base URL → `gitea/http.test.ts` "next link on another origin"
- Open issues are capped → `gitea/http.test.ts` "truncate at ten pages"
- Labels beyond the cap → `gitea/forge-labels.test.ts` "eleven label pages"
- Statuses beyond the cap → `gitea/forge-pulls.test.ts` "eleven status pages"
- Server error is unavailable → `gitea/http.test.ts` "502"
- Timeout is unavailable → `gitea/http.test.ts` "hang"
- Answer that is not JSON is unavailable → `gitea/http.test.ts` "200 html"
- Missing permission is unauthorized → `gitea/http.test.ts` "403"
- Redirect is not followed → `gitea/http.test.ts` "redirect error option and throwing fetch" (proved through `redirect: "error"` and the throw it causes; a scripted 301 answer cannot reproduce a refused redirect)
- Message carries no token → `gitea/http.test.ts` "422 message redacted"
- Repositories span pages → `gitea/forge-issues.test.ts` "repositories over two pages"
- Repository list is capped → `gitea/forge-issues.test.ts` "repositories eleven pages"
- Pull requests are dropped from the list → `gitea/forge-issues.test.ts`
- Search is one request → `gitea/forge-issues.test.ts`
- Pull request read as issue → `gitea/forge-issues.test.ts`
- Missing label is created on add → `gitea/forge-labels.test.ts`
- Absent label is ensured → `gitea/forge-labels.test.ts`
- Existing label is ensured → `gitea/forge-labels.test.ts`
- Labels sent as ids on create → `gitea/forge-labels.test.ts`
- Removing an absent label → `gitea/forge-labels.test.ts`
- Removing a label from an unknown issue → `gitea/forge-labels.test.ts`
- Comment carries the marker → `gitea/forge-labels.test.ts` "comment"
- Pull request comment and close → `gitea/forge-pulls.test.ts`
- Close refuses a pull request → `gitea/forge-labels.test.ts` "closeIssue on a PR"
- Pull request body carries the marker → `gitea/forge-pulls.test.ts`
- Update without body keeps the body untouched → `gitea/forge-pulls.test.ts`
- Merged state → `gitea/forge-pulls.test.ts`
- Duplicate pull request → `gitea/forge-pulls.test.ts`
- Head without statuses → `gitea/forge-pulls.test.ts`
- Warning fails the summary → `gitea/forge-pulls.test.ts`
- Pending status → `gitea/forge-pulls.test.ts`
- Merge request is a guarded squash → `gitea/forge-pulls.test.ts`
- Merge returns the commit read back → `gitea/forge-pulls.test.ts`
- Merge commit missing after merging → `gitea/forge-pulls.test.ts`
- Expected head differs before merging → `gitea/forge-pulls.test.ts`
- Already merged pull request → `gitea/forge-pulls.test.ts`
- Not mergeable → `gitea/forge-pulls.test.ts`
- Head moved → `gitea/forge-pulls.test.ts`
- Refused call is recorded on its span → `gitea/forge-issues.test.ts` "span error.code"
- Logs carry no token → `gitea/http.test.ts` "logs without token"

Note: paginated commit statuses are unit-tested only (`gitea/forge-pulls.test.ts`); the recorded contract run has no statuses.
