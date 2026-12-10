# forge-accounts Specification

## Purpose

Defines `@livespec/forge` account handling for the livespec workbench: GitHub accounts and Gitea logins discovered from `gh` and the `tea` config file, connections that record only which account to use, tokens read on demand and cached in memory for a few minutes but never stored, scope checks that return the exact fix, the marker line for forge writes, and the guarantee that tokens never reach disk, the database or logs.

## Requirements

### Requirement: GitHub account discovery
The `@livespec/forge` package SHALL list as GitHub accounts every login under every host in the output of `gh auth status --json hosts`, deduplicated per host and in output order, each as forge `github`, host and user. Discovery MUST NOT read or return any token. When `gh` cannot be started or exits non-zero, GitHub discovery SHALL fail with `unavailable`; when its output is not the expected shape, it SHALL fail with `invalid` naming `gh auth status`.

#### Scenario: Every account of every host is listed
- **WHEN** `gh auth status --json hosts` lists `github.com` with logins `alice` (active) and `bob`, and `ghe.example` with login `carol`
- **THEN** discovery lists `github:github.com:alice`, `github:github.com:bob` and `github:ghe.example:carol`, and no token

#### Scenario: gh is not installed
- **WHEN** `gh` cannot be started
- **THEN** GitHub discovery fails with `unavailable`

#### Scenario: Unexpected gh output
- **WHEN** `gh auth status --json hosts` prints text that is not the expected JSON shape
- **THEN** GitHub discovery fails with `invalid` and a message naming `gh auth status`

### Requirement: Gitea login discovery
The package SHALL list as Gitea accounts every login of the `tea` config file that has a non-empty `name`, `url`, `user` and `token`, each as forge `gitea`, host (the URL authority, port included), user, tea login name and base URL. It MUST read the first readable file of `AppConfig.forge.teaConfigPaths` and MUST NOT run `tea`. No readable file, or a file that is not valid YAML, SHALL give no Gitea accounts. Discovery MUST NOT return any token.

#### Scenario: Usable logins are listed
- **WHEN** the tea config holds login `work` (url `https://git.example:3000`, user `dana`, token set) and login `broken` without a token
- **THEN** discovery lists `gitea:git.example:3000:work` with user `dana` and base URL `https://git.example:3000`, does not list `broken`, and returns no token

#### Scenario: First readable path wins
- **WHEN** the first configured tea path does not exist and the second holds login `home`
- **THEN** discovery lists `home`

#### Scenario: Malformed tea config
- **WHEN** the tea config file is not valid YAML
- **THEN** discovery lists no Gitea account and does not fail

#### Scenario: tea is never run
- **WHEN** Gitea accounts are discovered
- **THEN** no `tea` process is started

### Requirement: Discovery across forges
Listing accounts SHALL return the GitHub accounts followed by the Gitea accounts. A failure of one source MUST NOT hide the accounts of the other: the result SHALL carry the accounts found and the failure of each failed source.

#### Scenario: gh missing, tea logins still offered
- **WHEN** `gh` cannot be started and the tea config holds login `work`
- **THEN** the list contains `work` and reports GitHub as failed with `unavailable`

### Requirement: Connections
Connecting SHALL take an account reference and record a connection holding only forge, host, user, the tea login name and base URL for Gitea, and the instant it was made, under the reference `github:<host>:<user>` or `gitea:<host>:<tea login name>`. Connecting an already connected account MUST leave a single connection that keeps its first instant. Connections SHALL persist in the app database, be listed, and be fetched by reference; fetching an unknown reference SHALL fail with `not-found`. A connection that was newly recorded SHALL be published as the app event `forge.connection-changed` with its reference as `connectionKey`, after the connection is stored; connecting an already connected account MUST publish nothing.

#### Scenario: Connect a discovered account
- **WHEN** `github:github.com:bob` is discovered and is connected
- **THEN** fetching `github:github.com:bob` returns forge `github`, host `github.com` and user `bob`

#### Scenario: Connect twice
- **WHEN** `gitea:git.example:3000:work` is connected twice
- **THEN** listing connections returns it once, and one `forge.connection-changed` event was published for it

#### Scenario: Unknown reference
- **WHEN** fetching a reference that was never connected
- **THEN** it fails with `not-found`

#### Scenario: Connection survives a restart
- **WHEN** `github:github.com:bob` is connected, the app container is disposed and a new one is built on the same database
- **THEN** fetching `github:github.com:bob` through the new container returns it

#### Scenario: Connect publishes
- **WHEN** `github:github.com:bob` is connected for the first time
- **THEN** one `forge.connection-changed` event with `connectionKey` `github:github.com:bob` is published, and a handler that reads the connection then finds it stored

### Requirement: Connection references
A connection reference MUST be treated as an opaque key matched exactly; host, user and tea login MUST be taken from the stored record, never parsed out of the reference. Only the forge prefix before the first `:` MAY be read.

#### Scenario: Reference with a port
- **WHEN** `gitea:git.example:3000:work` is connected and fetched
- **THEN** the fetched connection has host `git.example:3000` and tea login `work`, taken from the stored record

### Requirement: Connect only a discovered account
Connecting MUST require the account to be among the accounts discovered at the time of connecting; otherwise it SHALL fail with `not-found` and record nothing. When discovery of the account's forge failed, connecting SHALL fail with that failure's code and record nothing.

#### Scenario: Account no longer logged in
- **WHEN** connecting `github:github.com:zoe` while `gh` lists no account `zoe`
- **THEN** connecting fails with `not-found` and no connection is recorded

#### Scenario: Source unavailable while connecting
- **WHEN** connecting `github:github.com:bob` while `gh` cannot be started
- **THEN** connecting fails with `unavailable` and no connection is recorded

### Requirement: Token read on demand for the connected user
The token of a connection SHALL be read only when requested: for GitHub by running `gh auth token -h <host> -u <user>` with the connection's host and user, for Gitea from the token of the tea login with the connection's login name, host and user in the tea config file.

#### Scenario: Active gh account does not matter
- **WHEN** a project's connection is `github:github.com:bob` and the active `gh` account for `github.com` is `alice`
- **THEN** the token is read with `gh auth token -h github.com -u bob` and is bob's token

#### Scenario: Switching the active account keeps the token
- **WHEN** the active `gh` account switches from `bob` to `alice` and the token of `github:github.com:bob` is read again after the cache expired
- **THEN** the token returned is still bob's token

#### Scenario: Gitea token from the tea login
- **WHEN** the token of `gitea:git.example:3000:work` is requested
- **THEN** it is the `token` of login `work` in the tea config, and `tea` is not run

### Requirement: Token read failures
A GitHub token read that exits non-zero or prints nothing SHALL fail with `unauthorized`. A Gitea token read MUST fail with `not-found` when the login is no longer in the tea config or is now for another host or user, and with `unauthorized` when its token is empty.

#### Scenario: gh has no token for the user
- **WHEN** `gh auth token -h github.com -u bob` exits non-zero
- **THEN** the request fails with `unauthorized`

#### Scenario: tea login removed
- **WHEN** the token of `gitea:git.example:3000:work` is requested and the tea config no longer holds login `work`
- **THEN** the request fails with `not-found`

#### Scenario: tea login re-added for another account
- **WHEN** the token of `gitea:git.example:3000:work` (user `dana`) is requested and login `work` now has url `https://other.example` or user `erin`
- **THEN** the request fails with `not-found` and no token is returned

#### Scenario: tea login without a token
- **WHEN** the token of `gitea:git.example:3000:work` is requested and login `work` has an empty token
- **THEN** the request fails with `unauthorized`

### Requirement: Token cache
A read token SHALL be kept in memory and returned for further requests made less than 5 minutes after it was read, measured by the `Clock` port; at or after 5 minutes it MUST be read again. Concurrent requests for one connection while a read is pending MUST share that read.

#### Scenario: Cached within five minutes
- **WHEN** a token is requested, the clock advances 4 minutes 59 seconds and it is requested again
- **THEN** `gh auth token` ran once

#### Scenario: Re-read after five minutes
- **WHEN** a token is requested, the clock advances 5 minutes and it is requested again
- **THEN** `gh auth token` ran twice and the second request returns the token now stored by `gh`

#### Scenario: Concurrent requests share one read
- **WHEN** two requests for the same connection's token start before the first read finishes
- **THEN** `gh auth token` ran once and both receive the same token

### Requirement: Tokens never at rest
A token MUST NOT be written to the database, any file, a log entry, a span attribute or an error message, and MUST NOT be passed as a command-line argument. Text taken from a command's error output or a forge answer SHALL have every known token replaced by `***` before it is reported.

#### Scenario: Database holds no token
- **WHEN** an account is connected, its token is read and its scopes are checked
- **THEN** no column of any row in the database contains the token

#### Scenario: Logs hold no token
- **WHEN** a token is read and a scope check runs with a logger that records every entry
- **THEN** no recorded entry contains the token

#### Scenario: Error output is redacted
- **WHEN** a `gh` command fails with error output that contains the cached token
- **THEN** the reported failure message contains `***` and not the token

### Requirement: GitHub scope check
Checking a GitHub connection SHALL call the GitHub API `user` endpoint of the connection's host with the token and compare the `X-OAuth-Scopes` header with the required scopes `repo` and `read:org`, plus `workflow` when the check is asked to include workflows. `read:org` MUST also count as granted when `write:org` or `admin:org` is granted. A 200 response without `X-OAuth-Scopes` SHALL give `unknown`.

#### Scenario: All scopes granted
- **WHEN** the API answers with `X-OAuth-Scopes: repo, read:org, gist`
- **THEN** the result is `ok`

#### Scenario: Broader org scope satisfies read:org
- **WHEN** the API answers with `X-OAuth-Scopes: repo, admin:org`
- **THEN** the result is `ok`

#### Scenario: Enterprise host API
- **WHEN** `github:ghe.example:carol` is checked
- **THEN** the request goes to `https://ghe.example/api/v3/user`

#### Scenario: Fine-grained token
- **WHEN** the API answers 200 without an `X-OAuth-Scopes` header
- **THEN** the result is `unknown`

### Requirement: GitHub missing scope command
A GitHub check with no missing scope SHALL give `ok`. Otherwise it MUST give `missing` with the missing scopes in required order and the fix command `gh auth refresh -h <host> -u <user> -s <missing scopes joined by ",">`.

#### Scenario: Missing scope yields the exact command
- **WHEN** `github:github.com:bob` is checked and the API answers with `X-OAuth-Scopes: repo`
- **THEN** the result is `missing` with `read:org` and the fix command `gh auth refresh -h github.com -u bob -s read:org`

#### Scenario: Workflow scope only when asked
- **WHEN** the API answers with `X-OAuth-Scopes: repo, read:org` and the check includes workflows
- **THEN** the result is `missing` with `workflow` and the fix command `gh auth refresh -h github.com -u bob -s workflow`; without workflows the result is `ok`

#### Scenario: Several missing scopes in one command
- **WHEN** the API answers with an empty `X-OAuth-Scopes` and the check includes workflows
- **THEN** the fix command is `gh auth refresh -h github.com -u bob -s repo,read:org,workflow`

### Requirement: Scope check reads a fresh token
A scope check MUST read the connection's token afresh, bypassing the token cache, and MUST replace the cached token with the one it read.

#### Scenario: Check reads a fresh token
- **WHEN** a token was read 1 minute ago and the scopes are checked
- **THEN** `gh auth token` runs again and later token requests return the new token

### Requirement: Gitea scope probes
Checking a Gitea connection SHALL run four probe calls against the connection's base URL that change nothing, one per required scope (`read:user`, `read:organization`, `write:repository`, `write:issue`). A probe answered 403 with a message starting with `token does not have at least one of required scope(s)` SHALL mark its scope missing; any other answer below 500 except 401 SHALL count it as granted.

#### Scenario: Probe routes
- **WHEN** `gitea:git.example:3000:work` is checked
- **THEN** it calls `GET /api/v1/user`, `GET /api/v1/user/orgs`, `POST /api/v1/user/repos` and `POST /api/v1/repos/livespec-scope-probe/livespec-scope-probe/issues` under `https://git.example:3000`, the posts with body `{}`

#### Scenario: All probes pass
- **WHEN** the probes are answered 200, 200, 422 and 404
- **THEN** the result is `ok`

#### Scenario: Other 403 is not a missing scope
- **WHEN** the repository probe is answered 403 with another message
- **THEN** `write:repository` is not reported missing

### Requirement: Gitea missing scope instructions
A Gitea check with no missing scope SHALL give `ok`. Otherwise it MUST give `missing` with the missing scopes in the order `write:repository`, `write:issue`, `read:user`, `read:organization`, and instructions to create a new token at `<base url>/user/settings/applications` with all four scopes and then run `tea login delete <name>` and `tea login add --name <name> --url <base url> --token <new token>`, because Gitea cannot add scopes to an existing token.

#### Scenario: Missing write:issue yields new-token instructions
- **WHEN** `gitea:git.example:3000:work` is checked and only the issue probe is answered 403 `token does not have at least one of required scope(s), required=[write:issue]`
- **THEN** the result is `missing` with `write:issue`, the settings URL `https://git.example:3000/user/settings/applications`, the scopes `write:repository`, `write:issue`, `read:user`, `read:organization`, and the commands `tea login delete work` and `tea login add --name work --url https://git.example:3000 --token <new token>`

### Requirement: Scope check failures
A scope check that cannot reach a verdict SHALL fail with a forge failure code: a 401 answer with `unauthorized`; for GitHub, a 429 answer or a 403 with `X-RateLimit-Remaining: 0` with `rate-limited` and any other non-200 answer below 500 with `invalid`; a 5xx answer or a network failure with `unavailable`.

#### Scenario: GitHub failed answers
- **WHEN** the API answers 401, then 429, then 502
- **THEN** the checks fail with `unauthorized`, `rate-limited` and `unavailable`

#### Scenario: Revoked token
- **WHEN** the user probe is answered 401
- **THEN** the check fails with `unauthorized`

#### Scenario: Server error
- **WHEN** the organization probe is answered 500
- **THEN** the check fails with `unavailable`

### Requirement: Marker line
The package SHALL build the marker line of a connection as `🤖 Written by the livespec agent on behalf of @<user>.`, the value a forge adapter is constructed with for that connection.

#### Scenario: Marker line names the user
- **WHEN** the marker line of `github:github.com:bob` is built
- **THEN** it is `🤖 Written by the livespec agent on behalf of @bob.`

### Requirement: Stored scope report
Every scope check that returns a report SHALL store that report and the instant of the check (from the `Clock` port) on the connection, replacing the previous one. A check that fails MUST store nothing and leave the previous report in place. A stored report MUST hold only the verdict, the missing scopes, the fix and the reason, never a token; the `reason` and fix text are built by the check itself and MUST NOT repeat text of a forge answer or command output.

#### Scenario: Check stores the report
- **WHEN** `github:github.com:bob` is checked and the API answers with `X-OAuth-Scopes: repo`
- **THEN** the connection holds a `missing` report with `read:org` and the check instant

#### Scenario: Newer report replaces the older
- **WHEN** a connection is checked, its token gains `read:org` and it is checked again
- **THEN** the connection holds the second report (`ok`) and its later instant

#### Scenario: Failed check keeps the last report
- **WHEN** a connection holds an `ok` report and a later check fails with `unavailable`
- **THEN** the check fails with `unavailable` and the connection still holds the `ok` report with its first instant

#### Scenario: Report survives a restart
- **WHEN** a connection is checked, the app container is disposed and a new one is built on the same database
- **THEN** listing connections through the new container returns the report

#### Scenario: Unknown connection
- **WHEN** a report is stored for a reference that is not connected
- **THEN** nothing is stored and no event is published

#### Scenario: Stored report holds no token
- **WHEN** a connection is checked and every column of its row is read
- **THEN** no column contains the token

### Requirement: Listing connections with scope state
Listing connections SHALL return each connection, ordered by connection instant then reference (the order of the stored connections), with its stored scope report and check time, or without them when it was never checked. The listing MUST run no `gh`, `tea` or forge call and no token read, and MUST read the store with one query whatever the number of connections.

#### Scenario: List returns the last reports
- **WHEN** `github:github.com:bob` was checked `missing` and `gitea:git.example:3000:work` was checked `ok`, and connections are listed
- **THEN** each connection is returned with its report and check instant

#### Scenario: Never checked
- **WHEN** a connection was connected and never checked
- **THEN** its listing entry has no report and no check time

#### Scenario: Listing calls no forge
- **WHEN** five connections are listed
- **THEN** no `gh` command ran, no `tea` read happened, no scope or probe request was made and no token was read

### Requirement: Check all connections
The scope check SHALL offer a check of a list of connections that runs the checks concurrently, never more than 4 checks at a time (each check may itself make several forge calls), stores each report as for a single check and returns one outcome per connection in the order given, each the report or the failure code. A connection whose check fails MUST NOT stop or change the others. Checking an empty list SHALL return an empty result and make no call.

#### Scenario: Bounded concurrency
- **WHEN** 5 connections are checked together and every forge call is held open
- **THEN** at most 4 checks are in flight at once, all 5 complete after release and 5 reports are stored

#### Scenario: One failure does not stop the others
- **WHEN** 3 connections are checked and the second fails with `unauthorized`
- **THEN** the outcomes are the first report, `unauthorized` and the third report, in that order, and the two reports are stored

#### Scenario: Empty list
- **WHEN** an empty list is checked
- **THEN** the result is empty and no `gh`, `tea` or forge call is made

### Requirement: Connection change event
Every report stored by a scope check SHALL be published as the app event `forge.connection-changed` with the connection reference as `connectionKey`, after the report is stored, once per stored report. A check that fails MUST publish nothing. A handler failure MUST be logged and MUST NOT fail the check.

#### Scenario: Stored report publishes
- **WHEN** a connection is checked and the report is stored
- **THEN** one `forge.connection-changed` event with that connection's reference is published, and a handler that lists connections then sees the new report

#### Scenario: Check all publishes per report
- **WHEN** 3 connections are checked together and one fails
- **THEN** two events are published, one for each stored report, and none for the failed connection

#### Scenario: Failed check publishes nothing
- **WHEN** a check fails with `unavailable`
- **THEN** no event is published

#### Scenario: Failing handler
- **WHEN** a handler of `forge.connection-changed` throws while a check runs
- **THEN** the check still returns its report and the failure is logged
