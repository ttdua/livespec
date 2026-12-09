# @livespec/forge

Forge accounts for the livespec workbench: domain types, ports and in-memory fakes (`@livespec/forge/testing`). Tokens are never stored, logged or put in errors.

## GitHub adapter

- `createGithubForge(options)` returns a `ForgePort` bound to one GitHub connection (`github.com` or an Enterprise host, which uses `https://<host>/api/v3`).
- `createGithubForgeFactory(deps)` builds one adapter per connection through `forConnection(c)`; a non-GitHub connection returns `invalid`.
- Every body the adapter writes starts with the livespec marker line, which attributes the write to the connected user.
- Rate limits: a limit that resets within 10 s is waited out once; a longer one fails at once as `rate-limited` with the reset time.
- Tokens: read per request; a 401 triggers one token re-read and one retry, then `unauthorized`.

## Re-recording the contract fixture

The contract test replays `test/fixtures/github/contract.json` by default. Re-record it against a sandbox repo:

Prerequisites:

- A sandbox repo on github.com with default branch `main`, no CI workflows or required checks, and issues enabled.
- `gh` logged in as a user with push access to the sandbox.

```sh
LIVESPEC_GITHUB_RECORD=1 LIVESPEC_GITHUB_SANDBOX=<owner>/<repo> LIVESPEC_GITHUB_USER=<user> \
  bun test --timeout 180000 packages/forge/src/github/contract.test.ts \
  && mv packages/forge/test/fixtures/github/contract.json.tmp packages/forge/test/fixtures/github/contract.json
```

- The run writes to the sandbox: issues, pull requests, branches and squash merges. It waits 8 s after each write because GitHub listings lag.
- On a red run, delete `contract.json.tmp` and keep the committed cassette.
- Review the cassette for personal data (emails, logins, IDs you do not want public) before committing. Tokens are scrubbed by the recorder.
