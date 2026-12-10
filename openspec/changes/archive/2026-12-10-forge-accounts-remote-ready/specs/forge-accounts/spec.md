## MODIFIED Requirements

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

## ADDED Requirements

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
