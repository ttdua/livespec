## 1. GitHub HTTP transport

Blocked by: none

- [x] 1.1 Add `packages/forge/src/github/errors.ts`: pure status → `ForgeErrorCode` mapping and the rate-limit wait computation (design D5, D6), with unit tests
- [x] 1.2 Add `packages/forge/src/github/http.ts`: `GithubHttp` request function with API root per host, auth and version headers, 30 s timeout, `redirect: "error"`, JSON parsing, redacted failure messages and debug logs without headers or bodies (design D5, D8), with unit tests over a scripted `fetch`
- [x] 1.3 Add the 401 → `tokens.fresh` single retry and the rate-limit wait-and-retry-once to `GithubHttp` (design D2, D6), with unit tests using a manual clock and recorded `sleep`
- [x] 1.4 Add same-origin `Link: rel="next"` pagination with a 10-page cap (design D7), with unit tests

## 2. GitHub response mapping

Blocked by: none

- [x] 2.1 Add `packages/forge/src/github/mapping.ts`: repository, issue, issue summary, comment and pull request mappers, including `merged` from `merged_at` and the `pull_request` filter predicate, with unit tests on sample payloads
- [x] 2.2 Add the check-run and commit-status mapping and the `CheckSummary` rule (design D4), with unit tests

## 3. GitHub ForgePort adapter

Blocked by: 1, 2

- [x] 3.1 Add `packages/forge/src/github/forge.ts` `createGithubForge` (assembling `issues.ts`, `pulls.ts`, `checks.ts`) with issue reads (`listRepositories`, `listOpenIssues`, `searchIssues`, `getIssue`) per design D3, each in a `forge.github.<op>` span, with unit tests over a scripted `fetch`
- [x] 3.2 Add issue writes (`createIssue`, `ensureLabel`, `addLabels`, `removeLabel`, `comment`, `closeIssue`) with the marker and the per-operation 404/422 rules, with unit tests
- [x] 3.3 Add pull request operations (`createPullRequest`, `updatePullRequest`, `getPullRequest`, `closePullRequest`, `getChecks`, `squashMerge`) with the marker and the conflict rules, with unit tests
- [x] 3.4 Add `packages/forge/src/github/factory.ts` `createGithubForgeFactory` (refuses non-GitHub connections with `invalid`) and export the module from `packages/forge/src/index.ts`, with unit tests

## 4. Recorded exchanges harness

Blocked by: 1

- [x] 4.1 Add `packages/forge/test/github/cassette.ts`: cassette format, replaying `fetch` (per-key FIFO, unmatched request fails with method and path) and recording `fetch` (no request headers, kept response headers only, tokens scrubbed), with unit tests
- [x] 4.2 Add `packages/forge/test/github/sandbox.ts`: per-test head branch with one commit through an authenticated `GithubHttp` on the same `fetch`, and the record/replay mode selection from `LIVESPEC_GITHUB_RECORD`, `LIVESPEC_GITHUB_SANDBOX` and `LIVESPEC_GITHUB_USER`

## 5. Contract run on recorded fixtures

Blocked by: 3, 4

- [ ] 5.1 Add `packages/forge/src/github/contract.test.ts` running `describeForgeContract` against the GitHub adapter in replay mode, plus the fixture token and e-mail scan test, and exclude the fixtures from `oxfmt`
- [ ] 5.2 Record `packages/forge/test/fixtures/github/contract.json` against a sandbox repository the user provides (manual, needs network and a `gh` login), review it for private data, and confirm the replay passes offline

## 6. Composition root

Blocked by: 3

- [ ] 6.1 Add `GithubForgeFactoryToken` to `apps/web/src/lib/server/composition/tokens.ts` and bind it in `wire.ts` from the token source, clock, logger, tracer and known tokens
- [ ] 6.2 Add `tests/web/composition/github-forge.test.ts`: the wired factory builds a forge for a connected GitHub account whose writes carry that account's marker, and refuses a Gitea connection

## 7. Gate

Blocked by: 5, 6

- [ ] 7.1 Update `packages/forge/README.md` with the GitHub adapter and the record mode
- [ ] 7.2 Run `bun run check` and fix every failure
