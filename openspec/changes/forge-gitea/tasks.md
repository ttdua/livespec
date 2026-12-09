## 1. Shared REST helpers

Blocked by: none

- [x] 1.1 Move `statusCode`, `isRateLimited`, `rateLimitWaitMs` and `SHORT_WAIT_MS` from `packages/forge/src/github/errors.ts` to `packages/forge/src/rest/failures.ts` with their tests; repoint `github/http.ts` (design D1)
- [x] 1.2 Extract `parseJson`, `messageOf` (`rest/json.ts`) and `nextLink` (`rest/links.ts`) from `github/http.ts`, and `summarise` from `github/mapping.ts` to `rest/summary.ts`, with unit tests; repoint `github/`
- [x] 1.3 Move the scripted `fetch` from `github/test-support.ts` to `rest/test-support.ts` and repoint the GitHub tests; `bun test packages/forge` stays green, including the GitHub contract replay

## 2. Gitea HTTP transport

Blocked by: 1

- [x] 2.1 Add `packages/forge/src/gitea/http.ts` `GiteaHttp.request`: API root `<baseUrl>/api/v1`, `Authorization: token`, `Accept: application/json`, 30 s timeout, `redirect: "error"`, JSON parsing, failure mapping via `rest/failures.ts`, redacted messages, debug logs without headers, query or bodies (design D3, D8), with unit tests over the scripted `fetch`
- [x] 2.2 Add the 401 → `tokens.fresh` single retry and the rate-limit wait-and-retry-once, at most three sends (design D3), with unit tests using a manual clock and recorded `sleep`
- [x] 2.3 Add `GiteaHttp.all`: `page`/`limit=50` on the base URL, continue only on a `rel="next"` link, never request the link URL, 10-page cap with `truncate` or `fail` (design D4), with unit tests

## 3. Gitea response mapping

Blocked by: 1

- [x] 3.1 Add `packages/forge/src/gitea/mapping.ts`: repository, issue, issue summary, comment and pull request mappers (`merged` flag → `merged`), the `pull_request` filter predicate, and the commit-status → `CheckRun` mapping including `warning` and `skipped` (design D7), with unit tests on sample payloads

## 4. Gitea ForgePort adapter

Blocked by: 2, 3

- [ ] 4.1 Add `gitea/forge.ts` `createGiteaForge` (spans `forge.gitea.<op>`, mapper throws → `unavailable`) and issue reads in `gitea/issues.ts` (`listRepositories`, `listOpenIssues`, `searchIssues`, `getIssue`) per design D5, with unit tests
- [ ] 4.2 Add `gitea/labels.ts` label resolution (read all labels, create missing with `#ededed`, lowest id wins, color normalised to `#rrggbb`) and the issue writes (`createIssue`, `ensureLabel`, `addLabels`, `removeLabel`, `comment`, `closeIssue`) with the marker (design D5, D6), with unit tests
- [ ] 4.3 Add `gitea/pulls.ts` and `gitea/checks.ts` (`createPullRequest` 409 → `conflict`, `updatePullRequest`, `getPullRequest`, `closePullRequest`, `getChecks` from paginated statuses, `squashMerge` with guard read, `POST …/merge`, 405/409 → `conflict` and sha read-back), with unit tests
- [ ] 4.4 Add `gitea/factory.ts` `createGiteaForgeFactory` (non-Gitea or no base URL → `invalid`), `gitea/index.ts`, and export from `packages/forge/src/index.ts`, with unit tests

## 5. Shared cassette harness

Blocked by: 1, 2

- [ ] 5.1 Move `test/github/cassette.ts` to `test/support/cassette.ts` as a forge-neutral harness (`Cassette<M>`, kept headers including `x-total-count`, per-forge `hygiene` hook, optional pause after writes) and keep the GitHub hygiene (`/user/repos` filter, e-mail scrub) in `test/github/`; the GitHub cassette file format and fixture stay unchanged and replay green
- [ ] 5.2 Add `test/gitea/sandbox.ts`: record/replay mode from `LIVESPEC_GITEA_RECORD`, `LIVESPEC_GITEA_BASE_URL`, `LIVESPEC_GITEA_USER`, `LIVESPEC_GITEA_REPO`, `LIVESPEC_GITEA_TOKEN`, the per-setup head branch through one `POST …/contents` with `new_branch`, and Gitea hygiene (sandbox repo only in `/api/v1/user/repos`, e-mail scrub), with unit tests

## 6. Gitea contract run on recorded fixtures

Blocked by: 4, 5

- [ ] 6.1 Add `packages/forge/src/gitea/contract.test.ts` running `describeForgeContract` against the Gitea adapter in replay mode, and the Gitea fixture scan test (no `authorization`, no recording token, no e-mail but `redacted@example.invalid`)
- [ ] 6.2 Add `packages/forge/scripts/record-gitea.ts`: start `gitea/gitea:1.27.3` on Docker (Kiri) on a free port, create user, token and `livespec/sandbox` repo, run the contract test in record mode, promote `contract.json.tmp` only on a green run, always remove the container (design D9)
- [ ] 6.3 Record `packages/forge/test/fixtures/gitea/contract.json` with the script, review it for secrets, and confirm the replay passes offline

## 7. Composition root

Blocked by: 4

- [ ] 7.1 Add `GiteaForgeFactoryToken` to `apps/web/src/lib/server/composition/tokens.ts` and bind it in `wire.ts` from the token source, clock, logger, tracer and known tokens
- [ ] 7.2 Add `tests/web/composition/gitea-forge.test.ts`: the wired factory builds a forge for a connected Gitea account whose writes carry that account's marker and go to its base URL, and refuses a GitHub connection

## 8. Gate

Blocked by: 6, 7

- [ ] 8.1 Update `packages/forge/README.md` with the Gitea adapter and its record script
- [ ] 8.2 Run `bun run check` and fix every failure
