# @livespec/forge

Forge accounts for the livespec workbench: domain types, ports and in-memory fakes (`@livespec/forge/testing`). Tokens are never stored, logged or put in errors.

## GitHub adapter

- `createGithubForge(options)` returns a `ForgePort` bound to one GitHub connection (`github.com` or an Enterprise host, which uses `https://<host>/api/v3`).
- `createGithubForgeFactory(deps)` builds one adapter per connection through `forConnection(c)`; a non-GitHub connection returns `invalid`.
- Every body the adapter writes starts with the livespec marker line, which attributes the write to the connected user.
- Rate limits: a limit that resets within 10 s is waited out once; a longer one fails at once as `rate-limited` with the reset time.
- Tokens: read per request; a 401 triggers one token re-read and one retry, then `unauthorized`.
- Required checks: `getChecks` marks the names listed in the base branch's protection and in the `required_status_checks` rules that apply to it (exact match); a required name without a report is listed as `pending`. A source the connection is not shown (403 or 404) marks nothing; a rate limit or any other failure fails the call.
- `deleteBranch` deletes `refs/heads/<branch>`; a branch that does not exist succeeds.

## Reading items by number

`getItems(repo, numbers)` returns the title, body and state of the issues and pull requests with those numbers, without comments; a number the repository does not have is left out. GitHub uses one GraphQL request per 50 numbers, Gitea one REST request per number, 5 at a time.

## Re-recording the contract fixture

The contract test replays `tests/fixtures/github/contract.json` by default. Re-record it against a sandbox repo:

Prerequisites:

- A sandbox repo on github.com with default branch `main`, no CI workflows or required checks, and issues enabled.
- `gh` logged in as a user with push access to the sandbox.

```sh
LIVESPEC_GITHUB_RECORD=1 LIVESPEC_GITHUB_SANDBOX=<owner>/<repo> LIVESPEC_GITHUB_USER=<user> \
  bun test --timeout 180000 packages/forge/tests/github/contract.test.ts \
  && mv packages/forge/tests/fixtures/github/contract.json.tmp packages/forge/tests/fixtures/github/contract.json
```

- The run writes to the sandbox: issues, pull requests, branches and squash merges. It waits 8 s after each write because GitHub listings lag.
- On a red run, delete `contract.json.tmp` and keep the committed cassette.
- "Branch moved after the merge" is skipped for GitHub until its exchange is recorded: pass `pushToHeadBranch` to `describeForgeContract` first.
- Review the cassette for personal data (emails, logins, IDs you do not want public) before committing. Tokens are scrubbed by the recorder.

## Gitea adapter

- `createGiteaForge(options)` returns a `ForgePort` bound to one Gitea connection; the API root is `<baseUrl>/api/v1` (a port or path prefix in the base URL is kept). `createGiteaForgeFactory(deps)` builds one adapter per connection; a connection that is not Gitea or has no base URL returns `invalid`.
- Requests send `Authorization: token <token>`; every written body starts with the livespec marker line.
- Labels are resolved to ids by name and created with colour `#ededed` when missing.
- After merging, the merge commit sha is read back from the pull request.
- Gitea answers the current head of the branch as `head.sha`, also for a merged pull request, and `refs/pull/<n>/head` as `head.ref` once the branch is deleted. A merged pull request therefore reads its head sha from the ref `refs/pull/<n>/head` (one more call) and its branch name from `head.label`. When Gitea does not show that ref, the call fails with `unavailable`, and its details name the branch (`head`) and a fork (`fromFork: true`).
- `getChecks` is built from commit statuses; `warning` counts as a failure.
- Required checks: the base branch's `status_check_contexts`, when `enable_status_check` is true, are globs over the whole status name (`*` also crosses `/`); a pattern that cannot be read matches only itself, and one without a report is listed as `pending`. A branch the connection is not shown (403 or 404) marks nothing; a rate limit or any other failure fails the call.
- `deleteBranch` deletes the branch; a branch that does not exist succeeds.
- Pagination uses `page` and `limit=50` on the base URL; the `Link` header URL is never followed.
- Policies are shared with the GitHub adapter: one token re-read on a 401, one short rate-limit wait (up to 10 s), a 10-page cap, no redirects and a 30 s timeout.

## Re-recording the Gitea contract fixture

`gitea/contract.test.ts` replays `tests/fixtures/gitea/contract.json` by default. Re-record it against a throwaway Gitea:

```sh
bun packages/forge/scripts/record-gitea.ts
```

- Needs Docker (the Kiri context works) and pulls `gitea/gitea:1.27.3`.
- It writes only to a throwaway container bound to `127.0.0.1`, which is always removed, also on a signal or after 15 minutes.
- The cassette is promoted only after a green run and the merge-title check (the squash commit on `main` carries the recorded title).
- On a red run the temporary cassette is deleted and the committed one stays.
- Review the cassette before committing. Tokens are scrubbed by the recorder.
